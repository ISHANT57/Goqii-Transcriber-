/**
 * Attaches a correlation ID to every request: reuses an incoming
 * `x-correlation-id` header if the caller (or a future upstream gateway)
 * already set one, otherwise mints a new one — and echoes it back on the
 * response so a client-side error report can be cross-referenced against
 * server logs for the exact request that produced it.
 */
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { runWithCorrelationId } from "../lib/logger.js";

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers["x-correlation-id"];
  const correlationId =
    typeof incoming === "string" && incoming.trim() !== "" ? incoming : randomUUID();
  res.setHeader("x-correlation-id", correlationId);
  req.correlationId = correlationId;
  runWithCorrelationId(correlationId, next);
}
