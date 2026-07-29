/**
 * Structured logging + correlation IDs.
 *
 * PROBLEM IT SOLVES: apps/api previously had 25+ raw `console.log`/
 * `console.error` calls with ad-hoc `[tag]` prefixes and no way to
 * correlate them — a single request's log lines (auth, route handler,
 * enqueue, and later the background job that request kicked off) had no
 * shared identifier tying them together. Diagnosing "what happened for this
 * one doctor's request" meant reading everything and guessing by timestamp.
 *
 * FAILURE SCENARIO PREVENTED: a doctor reports "my note generation failed."
 * Without a correlation ID, finding the right log lines among every other
 * concurrent request means grepping by approximate time and session ID
 * (if the developer remembered to include it) in every message by hand.
 * With this, every line touched by one request (or one background job
 * processing that request's session) carries the same `correlationId`,
 * findable with one grep.
 *
 * WHY JSON-LINES-TO-STDOUT IS THE RIGHT IMPLEMENTATION LOCALLY: Render's
 * free tier gives you stdout log capture and nothing else (no APM, no log
 * aggregator) — structured JSON lines are queryable by any log aggregator
 * you'd point at that stdout later (Datadog, Better Stack, even `jq` over a
 * downloaded log file) without changing a single call site. It stops being
 * enough only once you need search/alerting/retention beyond what grepping a
 * log file gives you — see docs/PRODUCTION_ENGINEERING.md for the swap to a
 * real log pipeline + APM (e.g. pino + an OpenTelemetry exporter).
 */
import { AsyncLocalStorage } from "node:async_hooks";

interface RequestContext {
  correlationId: string;
}

const als = new AsyncLocalStorage<RequestContext>();

/** Run `fn` with `correlationId` attached to every log call made within it (including nested async work). */
export function runWithCorrelationId<T>(correlationId: string, fn: () => T): T {
  return als.run({ correlationId }, fn);
}

export function getCorrelationId(): string | undefined {
  return als.getStore()?.correlationId;
}

type Level = "debug" | "info" | "warn" | "error";

function write(level: Level, message: string, meta?: Record<string, unknown>): void {
  const line = {
    timestamp: new Date().toISOString(),
    level,
    message,
    correlationId: getCorrelationId(),
    ...meta,
  };
  const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  sink(JSON.stringify(line));
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => write("debug", message, meta),
  info: (message: string, meta?: Record<string, unknown>) => write("info", message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => write("warn", message, meta),
  error: (message: string, meta?: Record<string, unknown>) => write("error", message, meta),
};
