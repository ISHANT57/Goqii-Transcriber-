/**
 * Async handler wrapper + central error middleware.
 *
 * Sentry is wired here (rather than a separate instrument.ts) since this is
 * the one place every uncaught exception already flows through. Sentry.init
 * with no/empty SENTRY_DSN is a documented no-op — captureException calls
 * become harmless — so this needs no extra guard beyond not crashing when the
 * env var is unset, which is the SDK's own default behaviour.
 */
import type { NextFunction, Request, Response, RequestHandler } from "express";
import { MulterError } from "multer";
import * as Sentry from "@sentry/node";
import { getCorrelationId } from "../lib/logger.js";

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV ?? "development",
    // Perf tracing (HTTP/Express spans) — 10% sampling keeps this free-tier
    // friendly (Sentry's free plan has a monthly transaction cap).
    tracesSampleRate: 0.1,
  });
}

/** A typed HTTP error carrying a status code and optional extra payload. */
export class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Wrap an async route so rejected promises reach the error middleware. */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/** Central error middleware. Returns `{ error: string, ...extra }`. */
export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...(err.extra ?? {}) });
    return;
  }
  if (err instanceof MulterError) {
    console.error("[error] upload rejected:", err.code, err.message);
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    res.status(status).json({ error: `Upload rejected: ${err.message}` });
    return;
  }
  // Any other error (DB failure, unexpected exception, ...) is logged in full
  // server-side, but the client only ever sees a generic message — the raw
  // error can otherwise leak internal details (table/column names, library
  // internals) to any authenticated caller, which matters for a PHI-handling API.
  const correlationId = req.correlationId ?? getCorrelationId();
  Sentry.captureException(err, { tags: { correlationId } });
  console.error("[error]", err, { correlationId });
  res.status(500).json({ error: "Internal server error" });
}
