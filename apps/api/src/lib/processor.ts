/**
 * In-process asynchronous task processor.
 * Replaces the separate background worker to run within Render's Free tier API process.
 */
import {
  createASRProvider,
  ASRPermanentError,
  type TranscribeOptions,
  type Turn,
  SOAPNoteZod,
  PrescriptionListZod,
  VitalsExtractionZod,
  VisitSummaryZod,
  type SOAPNote,
  type PrescriptionList,
  type VitalsExtraction,
  type VisitSummary,
  SOAP_TOOL,
  PRESCRIPTION_TOOL,
  VITALS_TOOL,
  VISIT_SUMMARY_TOOL,
  type LLMToolDef,
  SOAP_SYSTEM_PROMPT,
  PRESCRIPTION_SYSTEM_PROMPT,
  VITALS_SYSTEM_PROMPT,
  VISIT_SUMMARY_SYSTEM_PROMPT,
  buildRetryPrompt,
  buildTranscriptUserMessage,
  LLMPermanentError,
  assertSessionTransition,
  type SessionStatus,
} from "@gooqi/shared";
import type { ZodTypeAny } from "zod";
import { supabase } from "./supabase.js";
import { geminiProvider } from "./geminiProvider.js";
import { audioStorage } from "./storageProvider.js";
import { logger } from "./logger.js";
import { NoteFailedError } from "./toolCall.js";

const SIGNED_URL_TTL_SECONDS = 900; // 15 minutes

// ─── Logging ──────────────────────────────────────────────────────────────────
// Structured (JSON-lines) + correlation-ID-aware — see lib/logger.ts. Every
// call site in this file gets that upgrade for free by going through these
// two helpers rather than console.log/error directly.
function log(sessionId: string, msg: string): void {
  logger.info(msg, { sessionId });
}
function logError(sessionId: string, msg: string, err?: unknown): void {
  logger.error(msg, { sessionId, err: err instanceof Error ? err.message : err });
}

// ─── Session helpers ──────────────────────────────────────────────────────────

/** Current status, or throws if the session row is missing. */
async function currentStatus(sessionId: string): Promise<SessionStatus> {
  const { data, error } = await supabase
    .from("sessions")
    .select("status")
    .eq("id", sessionId)
    .single();
  if (error || !data) {
    throw new Error(`failed to read session status: ${error?.message ?? "not found"}`);
  }
  return data.status as SessionStatus;
}

/**
 * Move a session to `to`, validated against the shared state machine
 * (packages/shared/src/sessionStateMachine.ts) and guarded against a
 * concurrent writer: the update is conditioned on the status still being
 * `from` (the value we just read), so a race with another process changing
 * it in between shows up as an explicit error instead of silently
 * clobbering whatever that other writer did.
 *
 * Already being in `to` is treated as a no-op, not an error: a retried job
 * resuming mid-pipeline (see the idempotency guard in processTranscribe)
 * legitimately re-asserts a status it may have already reached on a prior,
 * partially-completed attempt.
 */
async function setStatus(sessionId: string, to: SessionStatus): Promise<void> {
  const from = await currentStatus(sessionId);
  if (from === to) return;
  assertSessionTransition(from, to);

  const { error, count } = await supabase
    .from("sessions")
    .update({ status: to }, { count: "exact" })
    .eq("id", sessionId)
    .eq("status", from);
  if (error) throw new Error(`failed to set status ${to}: ${error.message}`);
  if (!count) {
    throw new Error(
      `status transition race on session ${sessionId}: expected "${from}" but it changed concurrently`,
    );
  }
}

/**
 * Called by the job queue (jobs.ts) only once a job has exhausted every retry
 * attempt — never on an attempt that's about to be retried. Derives the
 * user-facing terminal status from wherever the session actually got stuck,
 * rather than from the job's type: a "transcribe" job's own step 7 runs note
 * generation inline, so it can just as easily exhaust while stuck at
 * "generating_note" as at "transcribing" — the CURRENT status, not the job
 * type, is the only reliable signal for which terminal state applies.
 * A session already past this range (draft/final/already-failed) is left
 * alone — nothing sensible to do, and most likely already resolved.
 */
export async function forceSessionFailureFromCurrentStatus(
  sessionId: string,
  reason: string,
): Promise<void> {
  const from = await currentStatus(sessionId);
  const target: Partial<Record<SessionStatus, SessionStatus>> = {
    audio_uploaded: "transcription_failed",
    transcribing: "transcription_failed",
    generating_note: "note_failed",
  };
  const to = target[from];
  if (!to) return;
  await setFailure(sessionId, to, reason);
}

/** Same guard as setStatus, plus records the failure reason for the doctor-visible error banner. */
async function setFailure(
  sessionId: string,
  status: SessionStatus,
  reason: string,
): Promise<void> {
  try {
    const from = await currentStatus(sessionId);
    if (from === status) return;
    assertSessionTransition(from, status);
    const { error, count } = await supabase
      .from("sessions")
      .update({ status, failure_reason: reason }, { count: "exact" })
      .eq("id", sessionId)
      .eq("status", from);
    if (error || !count) {
      logError(
        sessionId,
        `failed to record failure (${status})`,
        error?.message ?? "status changed concurrently",
      );
    }
  } catch (err) {
    // A failure report must never itself throw and mask the original error —
    // log and move on so the caller's real error is what surfaces.
    logError(sessionId, `failed to record failure (${status})`, err);
  }
}

function durationSecondsFromTurns(
  turns: Turn[],
  audioDurationMs: number | null,
): number {
  if (typeof audioDurationMs === "number" && audioDurationMs > 0) {
    return Math.round(audioDurationMs / 1000);
  }
  const lastEnd = turns.reduce((max, t) => Math.max(max, t.endMs), 0);
  return Math.round(lastEnd / 1000);
}

// ─── Text rendering for clinical_notes columns ────────────────────────────────
function renderSection(
  fields: Array<[label: string, value: string | string[] | null | undefined]>,
): string {
  const lines: string[] = [];
  for (const [label, value] of fields) {
    if (value === null || value === undefined) continue;
    const text = Array.isArray(value) ? value.join("; ") : value;
    if (text.trim() === "") continue;
    lines.push(`${label}: ${text}`);
  }
  return lines.join("\n");
}

function renderSubjective(s: SOAPNote["subjective"]): string {
  return renderSection([
    ["History of Present Illness", s.history_of_present_illness],
    ["Past Medical History", s.past_medical_history],
    ["Medications Reported by Patient", s.medications_reported_by_patient],
    ["Allergies", s.allergies],
    ["Review of Systems", s.review_of_systems],
  ]);
}

function renderObjective(o: SOAPNote["objective"]): string {
  return renderSection([
    ["Vital Signs", o.vital_signs],
    ["Physical Examination", o.physical_examination],
    ["Investigations Ordered", o.investigations_ordered],
    ["Investigations Reported", o.investigations_reported],
  ]);
}

function renderAssessment(a: SOAPNote["assessment"]): string {
  return renderSection([
    ["Primary Diagnosis", a.primary_diagnosis],
    ["Differential Diagnoses", a.differential_diagnoses],
    ["Clinical Impression", a.clinical_impression],
  ]);
}

function renderPlan(p: SOAPNote["plan"]): string {
  return renderSection([
    ["Treatment Plan", p.treatment_plan],
    ["Prescriptions", p.prescriptions_raw],
    ["Referrals", p.referrals],
    ["Patient Education", p.patient_education],
    ["Follow-up", p.follow_up],
  ]);
}

// ─── Generic validated tool-call loop (one retry on failure) ──────────────────
async function generateValidated<T>(
  schema: ZodTypeAny,
  system: string,
  tool: LLMToolDef,
  userMessage: string,
  label: string,
): Promise<T> {
  let prompt = userMessage;

  for (let attempt = 0; attempt < 2; attempt++) {
    let result;
    try {
      // geminiProvider already retried transient failures (timeout/5xx/rate
      // limit) internally with backoff, through its own circuit breaker. A
      // permanent failure (auth, oversized input) becomes a terminal
      // NoteFailedError here; anything else that still escapes (a transient
      // failure that exhausted its retries, or an open circuit) is
      // deliberately NOT caught — it propagates up so the durable job queue's
      // own retry/backoff takes over, instead of silently becoming a
      // dead-end the doctor has to notice and manually retry.
      result = await geminiProvider.generateStructured({ system, tool, prompt });
    } catch (err) {
      if (err instanceof LLMPermanentError) {
        throw new NoteFailedError(`${label}_${err.code.toLowerCase()}`);
      }
      throw err;
    }

    if (result.truncated) throw new NoteFailedError(`${label}_max_tokens`);

    if (result.args == null) {
      if (attempt === 0) {
        prompt =
          `${userMessage}\n\nYou did not call the ${tool.name} function. ` +
          "You MUST respond by calling it with all required fields. Do not return free text.";
        continue;
      }
      throw new NoteFailedError(`${label}_no_tool_use`);
    }

    const parsed = schema.safeParse(result.args);
    if (parsed.success) return parsed.data as T;

    if (attempt === 0) {
      const formatted = JSON.stringify(parsed.error.format(), null, 2);
      prompt = `${userMessage}\n\n${buildRetryPrompt(formatted)}`;
      continue;
    }

    throw new NoteFailedError(
      `${label}_validation_failed: ${JSON.stringify(parsed.error.format())}`,
    );
  }

  throw new NoteFailedError(`${label}_exhausted`);
}

// ─── PROCESSOR 1: transcribe-audio ───────────────────────────────────────────────
export async function processTranscribe(sessionId: string): Promise<void> {
  log(sessionId, "transcribe-audio: start");

  try {
    // Idempotency guard FIRST, before any status transition. This job is
    // retried on transient failure (and can be retried manually), so
    // re-running must not insert a DUPLICATE transcript — and critically,
    // must not try to re-enter "transcribing" from whatever further-along
    // status a previous partial attempt already reached (e.g. it got as far
    // as "generating_note" and failed there; retrying must resume at note
    // generation, not illegally jump back to "transcribing").
    const { data: existingTranscript } = await supabase
      .from("transcripts")
      .select("id")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let transcriptId: string;
    if (existingTranscript) {
      log(sessionId, "transcribe-audio: transcript already exists, resuming at note generation");
      transcriptId = existingTranscript.id as string;
    } else {
      // 1. status → transcribing
      await setStatus(sessionId, "transcribing");

      // 2. load session + signed URL for the audio
      const { data: session, error: sErr } = await supabase
        .from("sessions")
        .select("*")
        .eq("id", sessionId)
        .single();
      if (sErr || !session) {
        throw new Error(`session not found: ${sErr?.message ?? "no row"}`);
      }

      const audioPath = `sessions/${sessionId}/audio.webm`;
      const audioUrl = await audioStorage.getSignedUrl(audioPath, SIGNED_URL_TTL_SECONDS);

      // 3. transcription options
      const options: TranscribeOptions = {
        language: "auto",
        speakerCount: 2,
        maxSpeakers: 3,
        audioFormat: "webm",
        scriptOutput: "roman",
        noiseReduction: true,
      };

      // 4. transcribe using ASR provider configured in env
      const providerName = process.env.ASR_PROVIDER ?? "mock";
      const provider = createASRProvider(providerName);
      const result = await provider.transcribe(audioUrl, options);
      log(
        sessionId,
        `transcribed via ${result.providerName}: ${result.turns.length} turns, ${result.durationMs}ms`,
      );

      // 5. persist transcript row
      const { data: transcript, error: tErr } = await supabase
        .from("transcripts")
        .insert({
          session_id: sessionId,
          version: "ai_generated",
          edit_number: 1,
          turns: result.turns,
          raw_provider_response: result.rawProviderResponse,
          language_detected: result.languageDetected,
          overall_confidence: result.overallConfidence,
        })
        .select("id")
        .single();
      if (tErr || !transcript) {
        throw new Error(`failed to insert transcript: ${tErr?.message}`);
      }

      const { error: updErr } = await supabase
        .from("sessions")
        .update({
          asr_provider: result.providerName,
          audio_duration_ms: result.durationMs,
        })
        .eq("id", sessionId);
      if (updErr) {
        throw new Error(`failed to update session asr meta: ${updErr.message}`);
      }
      transcriptId = transcript.id as string;
    }

    // 6. status → generating_note (a no-op if a prior attempt already got this far)
    await setStatus(sessionId, "generating_note");

    // 7. run note generation directly in-process
    await processGenerateNote(sessionId, transcriptId);

    log(sessionId, "transcribe-audio: done, note job completed successfully");
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logError(sessionId, "transcribe-audio: failed", reason);
    if (err instanceof ASRPermanentError) {
      // Genuinely non-retryable (bad audio, auth failure) — mark it now and
      // stop; retrying would waste 3 job attempts on something that can't
      // succeed.
      await setFailure(sessionId, "transcription_failed", reason);
      return;
    }
    // Everything else (a transient ASR failure that exhausted its own
    // retries, or an error propagating from note generation) is NOT marked
    // as a terminal failure here — that would stamp "transcription_failed"
    // on every attempt, including ones the job queue is about to retry
    // automatically. The session is only forced into a terminal status once
    // the queue actually exhausts retries — see forceSessionFailureFromCurrentStatus,
    // called from jobs.ts's settle().
    throw err;
  }
}

/**
 * Extract structured prescription items from raw plan text and persist them.
 * Shared between the main generate-note pipeline (call 2) and
 * processRetryExtraction — factored out so the two paths can't drift apart
 * the way the retry endpoint's absence let this exact failure go unfixable
 * before. Throws on failure; returns the count persisted (0 if none found).
 */
async function extractAndPersistPrescriptions(sessionId: string, noteId: string, rawRx: string): Promise<number> {
  const list = await generateValidated<PrescriptionList>(
    PrescriptionListZod,
    PRESCRIPTION_SYSTEM_PROMPT,
    PRESCRIPTION_TOOL,
    `Extract all prescriptions from the following plan text. Drug names and dosage units must appear verbatim.\n\n<prescriptions>\n${rawRx}\n</prescriptions>`,
    "prescriptions",
  );
  if (list.prescriptions.length === 0) return 0;
  const rows = list.prescriptions.map((item, index) => ({
    session_id: sessionId,
    note_id: noteId,
    drug_name: item.drug_name,
    dose: item.dosage,
    frequency: item.frequency,
    duration: item.duration,
    route: item.route,
    notes: item.instructions,
    sort_order: index,
  }));
  const { error: rxErr } = await supabase.from("prescriptions").insert(rows);
  if (rxErr) throw new Error(`failed to insert prescriptions: ${rxErr.message}`);
  return rows.length;
}

/**
 * Extract structured vitals from raw vital-signs text and persist them.
 * Shared with processRetryExtraction — see extractAndPersistPrescriptions.
 * Throws on failure; returns whether any reading was found.
 */
async function extractAndPersistVitals(
  sessionId: string,
  patientId: string,
  doctorId: string,
  rawVitals: string,
): Promise<boolean> {
  const vitals = await generateValidated<VitalsExtraction>(
    VitalsExtractionZod,
    VITALS_SYSTEM_PROMPT,
    VITALS_TOOL,
    `Extract structured vital signs from the following text.\n\n<vital_signs>\n${rawVitals}\n</vital_signs>`,
    "vitals",
  );
  const hasAnyReading =
    vitals.blood_pressure ||
    vitals.heart_rate_bpm != null ||
    vitals.body_temp_f != null ||
    vitals.spo2_percent != null ||
    vitals.weight_kg != null;
  if (!hasAnyReading) return false;
  const { error: vErr } = await supabase.from("vitals").insert({
    patient_id: patientId,
    doctor_id: doctorId,
    session_id: sessionId,
    blood_pressure: vitals.blood_pressure,
    heart_rate_bpm: vitals.heart_rate_bpm,
    body_temp_f: vitals.body_temp_f,
    spo2_percent: vitals.spo2_percent,
    weight_kg: vitals.weight_kg,
    source: "ai_extracted",
  });
  if (vErr) throw new Error(`failed to insert vitals: ${vErr.message}`);
  return true;
}

// ─── PROCESSOR 2: generate-note ─────────────────────────────────────────────────
export async function processGenerateNote(
  sessionId: string,
  transcriptId: string,
): Promise<void> {
  log(sessionId, "generate-note: start");

  try {
    // Load transcript + session (for duration).
    const { data: transcript, error: tErr } = await supabase
      .from("transcripts")
      .select("*")
      .eq("id", transcriptId)
      .single();
    if (tErr || !transcript) {
      throw new Error(`transcript not found: ${tErr?.message ?? "no row"}`);
    }
    const { data: session } = await supabase
      .from("sessions")
      .select("audio_duration_ms, patient_id, doctor_id")
      .eq("id", sessionId)
      .single();

    const turns = (transcript.turns ?? []) as Turn[];
    const durationSeconds = durationSecondsFromTurns(
      turns,
      session?.audio_duration_ms ?? null,
    );

    // ── CALL 1: SOAP ──────────────────────────────────────────────────────────
    const userMsg = buildTranscriptUserMessage(turns, durationSeconds);
    let soap: SOAPNote;
    try {
      soap = await generateValidated<SOAPNote>(
        SOAPNoteZod,
        SOAP_SYSTEM_PROMPT,
        SOAP_TOOL,
        userMsg,
        "soap",
      );
    } catch (err) {
      if (err instanceof NoteFailedError) {
        logError(sessionId, "generate-note: SOAP failed", err.reason);
        await setFailure(sessionId, "note_failed", err.reason);
        return;
      }
      throw err;
    }

    // Persist clinical_notes row.
    const { data: note, error: nErr } = await supabase
      .from("clinical_notes")
      .insert({
        session_id: sessionId,
        version: "ai_generated",
        edit_number: 1,
        chief_complaint: soap.chief_complaint,
        primary_diagnosis: soap.assessment.primary_diagnosis,
        differentials: soap.assessment.differential_diagnoses,
        follow_up: soap.plan.follow_up,
        no_medication: false,
        subjective: renderSubjective(soap.subjective),
        objective: renderObjective(soap.objective),
        assessment: renderAssessment(soap.assessment),
        plan: renderPlan(soap.plan),
      })
      .select("id")
      .single();
    if (nErr || !note) {
      throw new Error(`failed to insert clinical_note: ${nErr?.message}`);
    }
    const noteId = note.id as string;
    log(sessionId, `generate-note: SOAP persisted (note ${noteId})`);

    // ── Demographics backfill (from CALL 1's patient_info) ──────────────────────
    // Only fills a field that's currently null/empty — never overwrites a value
    // the doctor already entered at patient registration. Best-effort: a failure
    // here shouldn't fail note generation, which is why it's not inside the outer
    // try/catch's failure path.
    const patientId = session?.patient_id as string | null | undefined;
    if (patientId && (soap.patient_info.gender || soap.patient_info.phone)) {
      try {
        const { data: patientRow } = await supabase
          .from("patients")
          .select("gender, phone")
          .eq("id", patientId)
          .single();
        const patch: Record<string, string> = {};
        if (soap.patient_info.gender && !patientRow?.gender) {
          patch.gender = soap.patient_info.gender;
        }
        if (soap.patient_info.phone && !patientRow?.phone) {
          patch.phone = soap.patient_info.phone;
        }
        if (Object.keys(patch).length > 0) {
          await supabase.from("patients").update(patch).eq("id", patientId);
          log(sessionId, `generate-note: backfilled patient demographics (${Object.keys(patch).join(", ")})`);
        }
      } catch (err) {
        logError(sessionId, "generate-note: demographics backfill failed (non-fatal)", err);
      }
    }

    // ── CALL 2: prescriptions ──────────────────────────────────────────────────
    // partialFailures accumulates across calls 2 and 3 and is written to the
    // session ONCE at the end — writing it separately per call would let a
    // later failure (e.g. vitals) silently overwrite an earlier one
    // (prescriptions), since failure_reason is a single text column.
    const partialFailures: string[] = [];
    const rawRx = soap.plan.prescriptions_raw;
    if (rawRx && rawRx.trim() !== "") {
      try {
        const count = await extractAndPersistPrescriptions(sessionId, noteId, rawRx);
        log(sessionId, count > 0 ? `generate-note: ${count} prescriptions persisted` : "generate-note: no prescriptions extracted");
      } catch (err) {
        // Keep the SOAP note; flag the extraction failure but still advance.
        const reason =
          err instanceof NoteFailedError ? err.reason : err instanceof Error ? err.message : String(err);
        logError(sessionId, "generate-note: prescription extraction failed (advancing to draft)", reason);
        partialFailures.push(`prescriptions_extraction_failed: ${reason}`);
      }
    } else {
      log(sessionId, "generate-note: prescriptions_raw empty, skipping call 2");
    }

    // ── CALL 3: vitals ────────────────────────────────────────────────────────
    const rawVitals = soap.objective.vital_signs;
    if (patientId && rawVitals && rawVitals.trim() !== "") {
      try {
        const found = await extractAndPersistVitals(sessionId, patientId, session?.doctor_id as string, rawVitals);
        log(sessionId, found ? "generate-note: vitals persisted" : "generate-note: no vitals extracted");
      } catch (err) {
        // Same non-fatal pattern as prescription extraction: keep the note,
        // flag the failure, still advance to draft.
        const reason =
          err instanceof NoteFailedError ? err.reason : err instanceof Error ? err.message : String(err);
        logError(sessionId, "generate-note: vitals extraction failed (advancing to draft)", reason);
        partialFailures.push(`vitals_extraction_failed: ${reason}`);
      }
    } else {
      log(sessionId, "generate-note: vital_signs empty, skipping call 3");
    }

    if (partialFailures.length > 0) {
      await supabase
        .from("sessions")
        .update({ failure_reason: partialFailures.join("; ") })
        .eq("id", sessionId);
    }

    // ── Overall success: status → draft ────────────────────────────────────────
    await setStatus(sessionId, "draft");
    log(sessionId, "generate-note: done (draft)");
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logError(sessionId, "generate-note: failed", reason);
    // Deliberately NOT setFailure(note_failed) here: everything that reaches
    // this outer catch (a transcript/session load failure, a clinical_notes
    // insert failure, or an LLMTransientError that escaped the SOAP call
    // after exhausting its own retries) is something a retry can plausibly
    // fix. Marking note_failed on every attempt would stamp a scary terminal
    // status on a session the queue is about to quietly retry. The session
    // is only forced into note_failed once the queue truly exhausts its
    // attempts — see forceSessionFailureFromCurrentStatus in jobs.ts.
    throw err;
  }
}

/** Pull `"<Label>: <text>"` back out of a rendered note field (see renderSection). */
function extractLabelledLine(text: string | null | undefined, label: string): string | null {
  if (!text) return null;
  const match = text.match(new RegExp(`^${label}: (.+)$`, "m"));
  return match?.[1]?.trim() || null;
}

/**
 * Re-attempt a prescriptions and/or vitals extraction that failed inside a
 * completed note generation (session status stays "draft"/"final" — only the
 * sub-step failed, most commonly a transient LLM-provider error like a rate
 * limit). Doesn't re-run the SOAP call: it re-derives the raw text from the
 * already-rendered note fields via extractLabelledLine, since the original
 * structured SOAP object isn't persisted separately from its rendered text.
 *
 * Retries only what session.failure_reason actually names, so calling this
 * on a session with no matching failure is a no-op error, not silently
 * retrying something that already succeeded.
 */
export async function processRetryExtraction(sessionId: string): Promise<void> {
  const { data: session, error: sErr } = await supabase
    .from("sessions")
    .select("patient_id, doctor_id, failure_reason")
    .eq("id", sessionId)
    .single();
  if (sErr || !session) throw new Error(`session not found: ${sErr?.message ?? "no row"}`);

  const reason = (session.failure_reason as string | null) ?? "";
  const needsPrescriptions = reason.includes("prescriptions_extraction_failed");
  const needsVitals = reason.includes("vitals_extraction_failed");
  if (!needsPrescriptions && !needsVitals) {
    throw new Error("nothing retryable for this session — failure_reason doesn't name a known partial failure");
  }

  const { data: note, error: nErr } = await supabase
    .from("clinical_notes")
    .select("id, plan, objective")
    .eq("session_id", sessionId)
    .order("edit_number", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (nErr || !note) throw new Error(`no clinical note to retry against: ${nErr?.message ?? "no row"}`);

  const remaining: string[] = [];

  if (needsPrescriptions) {
    const rawRx = extractLabelledLine(note.plan as string, "Prescriptions");
    if (!rawRx) {
      remaining.push("prescriptions_extraction_failed: no prescriptions text preserved on the note to retry from");
    } else {
      try {
        const count = await extractAndPersistPrescriptions(sessionId, note.id as string, rawRx);
        log(sessionId, `retry-extraction: ${count} prescriptions persisted`);
      } catch (err) {
        const msg = err instanceof NoteFailedError ? err.reason : err instanceof Error ? err.message : String(err);
        remaining.push(`prescriptions_extraction_failed: ${msg}`);
      }
    }
  }

  if (needsVitals) {
    if (!session.patient_id) {
      remaining.push("vitals_extraction_failed: session has no patient to attach vitals to");
    } else {
      const rawVitals = extractLabelledLine(note.objective as string, "Vital Signs");
      if (!rawVitals) {
        remaining.push("vitals_extraction_failed: no vital signs text preserved on the note to retry from");
      } else {
        try {
          const found = await extractAndPersistVitals(
            sessionId,
            session.patient_id as string,
            session.doctor_id as string,
            rawVitals,
          );
          log(sessionId, `retry-extraction: vitals ${found ? "persisted" : "not found"}`);
        } catch (err) {
          const msg = err instanceof NoteFailedError ? err.reason : err instanceof Error ? err.message : String(err);
          remaining.push(`vitals_extraction_failed: ${msg}`);
        }
      }
    }
  }

  await supabase
    .from("sessions")
    .update({ failure_reason: remaining.length > 0 ? remaining.join("; ") : null })
    .eq("id", sessionId);

  if (remaining.length > 0) {
    throw new Error(remaining.join("; "));
  }
}

// ─── PROCESSOR 3: generate-summary ──────────────────────────────────────────────
function renderVisitSummary(summary: VisitSummary): string {
  const parts: string[] = [];
  parts.push(`Reason for visit: ${summary.chief_complaint_plain}`);
  parts.push(`Diagnosis: ${summary.diagnosis_plain}`);

  if (summary.medications.length > 0) {
    const meds = summary.medications
      .map((m) => `- ${m.name}${m.how_to_take ? ` — ${m.how_to_take}` : ""}`)
      .join("\n");
    parts.push(`Medicines:\n${meds}`);
  }
  if (summary.lifestyle_advice && summary.lifestyle_advice.trim() !== "") {
    parts.push(`Lifestyle advice: ${summary.lifestyle_advice}`);
  }
  if (summary.follow_up && summary.follow_up.trim() !== "") {
    parts.push(`Follow-up: ${summary.follow_up}`);
  }
  return parts.join("\n\n");
}

export async function processGenerateSummary(sessionId: string): Promise<void> {
  log(sessionId, "generate-summary: start");

  try {
    // Load the FINAL note (latest) + its prescriptions.
    const { data: note, error: nErr } = await supabase
      .from("clinical_notes")
      .select("*")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (nErr) throw new Error(`failed to load note: ${nErr.message}`);
    if (!note) {
      log(sessionId, "generate-summary: no clinical note found, skipping");
      return;
    }

    const { data: prescriptions } = await supabase
      .from("prescriptions")
      .select("*")
      .eq("note_id", note.id)
      .order("sort_order", { ascending: true });

    const rxText =
      prescriptions && prescriptions.length > 0
        ? prescriptions
            .map((p) => {
              const bits = [
                p.drug_name,
                p.dose,
                p.frequency,
                p.route,
                p.duration,
                p.notes,
              ]
                .filter((x): x is string => !!x && String(x).trim() !== "")
                .join(", ");
              return `- ${bits}`;
            })
            .join("\n")
        : "None";

    const userMessage = [
      "Generate a plain-language visit summary for the patient from this finalised clinical note.",
      "",
      `Chief complaint: ${note.chief_complaint ?? "N/A"}`,
      `Primary diagnosis: ${note.primary_diagnosis ?? "N/A"}`,
      "",
      "Assessment:",
      note.assessment ?? "N/A",
      "",
      "Plan:",
      note.plan ?? "N/A",
      "",
      `Follow-up: ${note.follow_up ?? "N/A"}`,
      "",
      "Prescriptions:",
      rxText,
    ].join("\n");

    let summary: VisitSummary;
    try {
      summary = await generateValidated<VisitSummary>(
        VisitSummaryZod,
        VISIT_SUMMARY_SYSTEM_PROMPT,
        VISIT_SUMMARY_TOOL,
        userMessage,
        "visit_summary",
      );
    } catch (err) {
      const reason =
        err instanceof NoteFailedError
          ? err.reason
          : err instanceof Error
            ? err.message
            : String(err);
      logError(sessionId, "generate-summary: failed (non-fatal)", reason);
      return;
    }

    const content = renderVisitSummary(summary);

    const { error: upErr } = await supabase
      .from("visit_summaries")
      .upsert(
        {
          session_id: sessionId,
          content,
          edited_by_doctor: false,
        },
        { onConflict: "session_id" },
      );
    if (upErr) {
      logError(sessionId, "generate-summary: upsert failed (non-fatal)", upErr.message);
      return;
    }

    log(sessionId, "generate-summary: done");
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logError(sessionId, "generate-summary: unexpected error (non-fatal)", reason);
  }
}
