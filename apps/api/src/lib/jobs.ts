/**
 * Durable, Postgres-backed background-job runner.
 *
 * Replaces fire-and-forget `setTimeout` execution with jobs persisted in the
 * `processing_jobs` table (migration 0015). Benefits:
 *   - survives process restart / crash / free-tier spin-down (no silent loss);
 *   - retries transient failures with exponential backoff;
 *   - reclaims jobs orphaned by a crash on the next boot.
 *
 * No Redis: this stays entirely on Supabase Postgres and the free tier. The
 * runner processes jobs one-at-a-time to bound memory (a single audio buffer /
 * Gemini call in flight) on a small instance — CONCURRENCY is the tuning knob.
 *
 * Public surface is intentionally tiny: enqueueJob(), startJobRunner().
 */
import { ConsoleNotificationProvider, type QueueProvider } from "@gooqi/shared";
import { supabase } from "./supabase.js";
import { logger } from "./logger.js";
import { Sentry } from "./sentry.js";
import {
  processTranscribe,
  processGenerateNote,
  processGenerateSummary,
  processRetryExtraction,
  forceSessionFailureFromCurrentStatus,
} from "./processor.js";

export type JobType = "transcribe" | "generate_note" | "generate_summary" | "retry_extraction";

interface JobRow {
  id: string;
  session_id: string;
  type: JobType;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}

/** Thrown by enqueueJob when the jobs table hasn't been migrated yet. */
export class JobsTableMissingError extends Error {
  constructor() {
    super("processing_jobs table is missing — apply migration 0015");
    this.name = "JobsTableMissingError";
  }
}

const CONCURRENCY = 1;
const POLL_INTERVAL_MS = 10_000;
const MAX_BACKOFF_SECONDS = 60;
// A job holding "running" longer than this is presumed hung (a network call
// that never resolved nor timed out) rather than crashed — recoverOrphaned()
// only catches the crash case, at process boot. 5 minutes is generous
// headroom over the slowest real call in this pipeline (FasterWhisper's own
// 300s timeout) while still recovering a genuinely stuck job within a
// single free-tier process's uptime, not just across a restart.
const JOB_LEASE_MS = 5 * 60 * 1000;

// Extension point for a real notification channel (SMS/email/WhatsApp) — see
// NotificationProvider's doc comment. Console-only today; wired into the one
// event that genuinely warrants alerting a doctor: a job permanently failing.
const notifications = new ConsoleNotificationProvider();

/** True if a PostgREST error means the table/relation does not exist. */
function isMissingTable(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" || // undefined_table
    err.code === "PGRST205" || // schema cache: table not found
    /processing_jobs/.test(err.message ?? "") &&
      /does not exist|not find the table/i.test(err.message ?? "")
  );
}

/**
 * Persist a job. Returns once the row is committed (so a failed insert surfaces
 * to the caller as an "un-queueable" error). Kicks the runner for immediacy.
 * Throws JobsTableMissingError if the table hasn't been migrated yet, so the
 * caller can fall back to direct execution.
 */
export async function enqueueJob(
  type: JobType,
  sessionId: string,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await supabase
    .from("processing_jobs")
    .insert({ type, session_id: sessionId, payload, status: "pending" });

  if (error) {
    if (isMissingTable(error)) throw new JobsTableMissingError();
    throw new Error(`failed to enqueue ${type} job: ${error.message}`);
  }
  kickRunner();
}

/**
 * This queue's implementation of the provider-neutral QueueProvider
 * (packages/shared) — the surface a caller (queue.ts) actually depends on.
 * Swapping to SQS/BullMQ later means writing one new object satisfying this
 * same interface, not touching queue.ts or any route.
 */
export const postgresQueueProvider: QueueProvider = {
  enqueue: (type, sessionId, payload) => enqueueJob(type as JobType, sessionId, payload),
};

// ─── Runner ─────────────────────────────────────────────────────────────────

let draining = false;

/** Dispatch a claimed job to its processor. */
async function runJob(job: JobRow): Promise<void> {
  switch (job.type) {
    case "transcribe":
      await processTranscribe(job.session_id);
      return;
    case "generate_note": {
      const transcriptId = job.payload.transcriptId;
      if (typeof transcriptId !== "string") {
        throw new Error("generate_note job missing payload.transcriptId");
      }
      await processGenerateNote(job.session_id, transcriptId);
      return;
    }
    case "generate_summary":
      await processGenerateSummary(job.session_id);
      return;
    case "retry_extraction":
      await processRetryExtraction(job.session_id);
      return;
    default:
      throw new Error(`unknown job type: ${(job as JobRow).type}`);
  }
}

/** Atomically claim the next due pending job, or null if none. */
async function claimNext(): Promise<JobRow | null> {
  const nowIso = new Date().toISOString();
  const { data: candidate, error } = await supabase
    .from("processing_jobs")
    .select("id, session_id, type, payload, attempts, max_attempts")
    .eq("status", "pending")
    .lte("run_after", nowIso)
    .order("run_after", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (!isMissingTable(error)) {
      logger.error("claim query failed", { err: error.message });
    }
    return null;
  }
  if (!candidate) return null;

  // Claim it: succeed only if still pending (guards against a double-claim).
  const { data: claimed } = await supabase
    .from("processing_jobs")
    .update({
      status: "running",
      locked_at: nowIso,
      attempts: (candidate.attempts as number) + 1,
      updated_at: nowIso,
    })
    .eq("id", candidate.id as string)
    .eq("status", "pending")
    .select("id, session_id, type, payload, attempts, max_attempts")
    .maybeSingle();

  return (claimed as JobRow | null) ?? null;
}

/** Mark a job done, or reschedule with backoff / fail after max attempts. */
async function settle(job: JobRow, err: unknown): Promise<void> {
  const nowIso = new Date().toISOString();
  if (!err) {
    await supabase
      .from("processing_jobs")
      .update({ status: "done", updated_at: nowIso, last_error: null })
      .eq("id", job.id);
    return;
  }

  const message = err instanceof Error ? err.message : String(err);
  if (job.attempts < job.max_attempts) {
    const backoff = Math.min(MAX_BACKOFF_SECONDS, 5 * 2 ** (job.attempts - 1));
    const runAfter = new Date(Date.now() + backoff * 1000).toISOString();
    logger.warn("job failed, will retry", {
      sessionId: job.session_id,
      jobId: job.id,
      jobType: job.type,
      attempt: job.attempts,
      maxAttempts: job.max_attempts,
      backoffSeconds: backoff,
      err: message,
    });
    await supabase
      .from("processing_jobs")
      .update({
        status: "pending",
        run_after: runAfter,
        locked_at: null,
        last_error: message,
        updated_at: nowIso,
      })
      .eq("id", job.id);
  } else {
    logger.error("job failed permanently", {
      sessionId: job.session_id,
      jobId: job.id,
      jobType: job.type,
      err: message,
    });
    // Only the terminal (retries-exhausted) case is captured — a job that
    // fails once and succeeds on retry is the queue working as designed, not
    // an incident, and capturing every transient failure would burn through
    // Sentry's free-tier event cap on noise.
    Sentry.captureException(err, { tags: { sessionId: job.session_id, jobId: job.id, jobType: job.type } });
    await supabase
      .from("processing_jobs")
      .update({ status: "failed", last_error: message, updated_at: nowIso })
      .eq("id", job.id);
    // The job queue has given up — this is the ONE place a session should be
    // forced into a terminal, doctor-visible failure status for this job.
    // (Every attempt before this one deliberately left the session's status
    // alone, precisely so it wouldn't flash a scary terminal state on a
    // retry that was about to succeed.)
    await forceSessionFailureFromCurrentStatus(job.session_id, message).catch((e) =>
      logger.error("failed to mark session as failed", { sessionId: job.session_id, err: String(e) }),
    );
    await notifications
      .notify({
        type: "job_permanently_failed",
        sessionId: job.session_id,
        message: `${job.type} failed after ${job.max_attempts} attempts: ${message}`,
      })
      .catch((e) => logger.error("notification failed", { sessionId: job.session_id, err: String(e) }));
  }
}

/** Drain due jobs until none remain. Re-entrant-safe via the `draining` flag. */
async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    for (;;) {
      const batch: JobRow[] = [];
      for (let i = 0; i < CONCURRENCY; i++) {
        const job = await claimNext();
        if (!job) break;
        batch.push(job);
      }
      if (batch.length === 0) break;

      await Promise.all(
        batch.map(async (job) => {
          try {
            await runJob(job);
            await settle(job, null);
          } catch (err) {
            await settle(job, err);
          }
        }),
      );
    }
  } finally {
    draining = false;
  }
}

/** Fire the drain loop without awaiting (safe to call from request handlers). */
export function kickRunner(): void {
  void drain().catch((err) => logger.error("drain crashed", { err: String(err) }));
}

/**
 * Reclaim jobs left "running" by a crashed/restarted process. On a single
 * instance every "running" row at boot is orphaned, so reset them all to
 * pending for immediate re-pickup.
 */
async function recoverOrphaned(): Promise<void> {
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from("processing_jobs")
    .update({ status: "pending", locked_at: null, run_after: nowIso, updated_at: nowIso })
    .eq("status", "running");
  if (error && !isMissingTable(error)) {
    logger.error("orphan recovery failed", { err: error.message });
  }
}

/**
 * Reclaim jobs stuck "running" past JOB_LEASE_MS WITHOUT a crash/restart —
 * e.g. a hung network call inside a still-alive process (recoverOrphaned()
 * only fires once, at boot, so it can't catch this). Runs on every poll tick
 * alongside kickRunner(), so a hung job is recovered within one poll
 * interval of its lease expiring, not just on the next deploy.
 */
async function reapStuckJobs(): Promise<void> {
  const nowIso = new Date().toISOString();
  const staleBefore = new Date(Date.now() - JOB_LEASE_MS).toISOString();
  const { data, error } = await supabase
    .from("processing_jobs")
    .update({ status: "pending", locked_at: null, run_after: nowIso, updated_at: nowIso })
    .eq("status", "running")
    .lt("locked_at", staleBefore)
    .select("id, type");
  if (error) {
    if (!isMissingTable(error)) logger.error("stuck-job reaper failed", { err: error.message });
    return;
  }
  if (data && data.length > 0) {
    logger.warn("reaped stuck jobs", {
      count: data.length,
      leaseMs: JOB_LEASE_MS,
      jobs: data.map((j) => `${j.type}:${j.id}`),
    });
  }
}

/**
 * Start the background runner: recover orphaned jobs, drain the backlog, and
 * poll periodically so backoff-scheduled retries eventually run. Idempotent-ish
 * — call once at boot.
 */
export async function startJobRunner(): Promise<void> {
  await recoverOrphaned();
  kickRunner();
  const timer = setInterval(() => {
    void reapStuckJobs().then(kickRunner);
  }, POLL_INTERVAL_MS);
  // Don't keep the event loop alive solely for the poller.
  timer.unref?.();
}
