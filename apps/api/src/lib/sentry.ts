/**
 * Shared Sentry init — used by both entrypoints (index.ts, via error.ts's
 * import, and worker.ts directly) so exceptions are captured regardless of
 * which process they happen in. Job processing (the actual ASR/LLM calls)
 * runs in the worker, not the HTTP process, so it needed its own init call —
 * error.ts alone only covered the API's request/response path.
 *
 * No-op without SENTRY_DSN (the SDK's own documented behaviour) and
 * idempotent, so it's safe to call from more than one entrypoint-adjacent
 * module without double-initializing.
 */
import * as Sentry from "@sentry/node";

let initialized = false;

export function initSentry(): void {
  if (initialized || !process.env.SENTRY_DSN) return;
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV ?? "development",
    // Perf tracing (HTTP/Express spans) — 10% sampling keeps this free-tier
    // friendly (Sentry's free plan has a monthly transaction/span cap).
    tracesSampleRate: 0.1,
  });
  initialized = true;
}

export { Sentry };
