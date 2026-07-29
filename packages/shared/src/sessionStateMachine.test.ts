import { describe, expect, it } from "vitest";
import { assertSessionTransition, canTransitionSession, InvalidSessionTransitionError } from "./sessionStateMachine.js";

describe("session state machine", () => {
  it("allows the real pipeline's happy path", () => {
    expect(canTransitionSession("recording", "audio_uploaded")).toBe(true);
    expect(canTransitionSession("audio_uploaded", "transcribing")).toBe(true);
    expect(canTransitionSession("transcribing", "generating_note")).toBe(true);
    expect(canTransitionSession("generating_note", "draft")).toBe(true);
    expect(canTransitionSession("draft", "final")).toBe(true);
  });

  it("allows manual retry re-entry from a failure state", () => {
    expect(canTransitionSession("transcription_failed", "audio_uploaded")).toBe(true);
    expect(canTransitionSession("note_failed", "generating_note")).toBe(true);
  });

  it("treats `final` as terminal — the bug this module was built to catch", () => {
    // Before this state machine existed, PATCH /sessions/:id had no check at
    // all on the CURRENT status, so a signed-off session could be abandoned.
    expect(canTransitionSession("final", "abandoned")).toBe(false);
    expect(canTransitionSession("final", "draft")).toBe(false);
  });

  it("treats `abandoned` as terminal too", () => {
    expect(canTransitionSession("abandoned", "recording")).toBe(false);
  });

  it("rejects a same-state transition as a caller bug, not a no-op", () => {
    expect(canTransitionSession("draft", "draft")).toBe(false);
  });

  it("rejects skipping steps in the pipeline", () => {
    expect(canTransitionSession("recording", "final")).toBe(false);
    expect(canTransitionSession("audio_uploaded", "draft")).toBe(false);
  });

  it("assertSessionTransition throws a typed error on an illegal transition", () => {
    expect(() => assertSessionTransition("final", "abandoned")).toThrow(InvalidSessionTransitionError);
  });

  it("assertSessionTransition does not throw on a legal transition", () => {
    expect(() => assertSessionTransition("draft", "final")).not.toThrow();
  });
});
