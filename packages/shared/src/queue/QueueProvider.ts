/**
 * Queue abstraction — the surface callers (apps/api/src/lib/queue.ts) actually
 * need: fire off a durable background job. Claim/settle/retry/backoff are
 * runner-internal concerns, not part of what a caller depends on, so they're
 * deliberately NOT in this interface — keeping it to the one method that
 * would need to change if the runner ever moved off Postgres (e.g. to SQS or
 * BullMQ+Redis) is what makes the swap a new implementation of this
 * interface, not a rewrite of every call site.
 *
 * WHY POSTGRES-BACKED IS THE RIGHT CHOICE HERE, NOT A LESSER SUBSTITUTE FOR
 * SQS/BullMQ: this app already has a Postgres database it pays nothing extra
 * for; a `processing_jobs` table with row-level claim/settle gives durability
 * (survives restart), retry with backoff, and orphan recovery — the actual
 * properties that matter — without a second piece of infrastructure to run,
 * monitor, and pay for. It stops being sufficient only if throughput needs
 * genuinely exceed what a single Postgres table can claim-and-settle per
 * second, which is a real, measurable threshold to notice before switching,
 * not a default assumption.
 */
export interface QueueProvider {
  enqueue(type: string, sessionId: string, payload: Record<string, unknown>): Promise<void>;
}
