/**
 * Explicit session lifecycle state machine (the "PRD §7.3 state machine" the
 * db/types.ts comment references, which previously existed only as a comment
 * — every status change was a bare string literal `.update({ status: "..." })`
 * scattered across processor.ts and sessions.ts, with no shared source of
 * truth for which transitions are actually legal).
 *
 * PROBLEM IT SOLVES: without a single allow-list, nothing stops two
 * concurrent code paths (e.g. a manual retry racing an in-flight job) from
 * pushing a session through an impossible transition, and nothing stops a
 * genuine bug from silently corrupting session state.
 *
 * FAILURE SCENARIO PREVENTED (this one is real, not hypothetical — found
 * while building this): the `PATCH /sessions/:id` abandon endpoint had no
 * precondition on the CURRENT status at all, so a doctor (or a buggy client
 * retry) could call it on a `final` session — one that has already been
 * digitally signed with a re-authentication attestation (IT Act 2000 §5) and
 * whose UI explicitly promises "finalised notes are locked from further
 * editing". `final` is meant to be a terminal state; this machine makes that
 * an enforced invariant instead of a promise made only in a UI string.
 *
 * WHY IN-PROCESS IS THE RIGHT IMPLEMENTATION HERE: this is pure, synchronous
 * validation logic with no I/O — a real distributed state machine engine
 * (e.g. AWS Step Functions, Temporal) would be solving a different problem
 * (orchestrating long-running steps across services); here there's one
 * process and one table column, so a pure function checked before every
 * write is the right-sized tool. It would evolve into a real workflow engine
 * only if steps started spanning multiple independently-deployed services.
 */
import type { SessionStatus } from "./db/types.js";

/** Allowed next statuses for each current status. `final` and `abandoned` are terminal. */
const ALLOWED_TRANSITIONS: Record<SessionStatus, readonly SessionStatus[]> = {
  recording: ["audio_uploaded", "abandoned"],
  audio_uploaded: ["transcribing", "transcription_failed", "abandoned"],
  transcribing: ["generating_note", "transcription_failed", "abandoned"],
  transcription_failed: ["audio_uploaded", "abandoned"], // manual retry re-enters the pipeline
  generating_note: ["draft", "note_failed", "abandoned"],
  note_failed: ["generating_note", "abandoned"], // manual retry
  draft: ["final", "abandoned"],
  final: [], // terminal — a signed note is immutable
  abandoned: [], // terminal
};

export class InvalidSessionTransitionError extends Error {
  constructor(
    public readonly from: SessionStatus,
    public readonly to: SessionStatus,
  ) {
    super(`Illegal session status transition: "${from}" -> "${to}"`);
    this.name = "InvalidSessionTransitionError";
  }
}

export function canTransitionSession(from: SessionStatus, to: SessionStatus): boolean {
  if (from === to) return false; // no-op writes are a caller bug, not a transition
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/** Throws InvalidSessionTransitionError if the transition isn't allowed. */
export function assertSessionTransition(from: SessionStatus, to: SessionStatus): void {
  if (!canTransitionSession(from, to)) {
    throw new InvalidSessionTransitionError(from, to);
  }
}
