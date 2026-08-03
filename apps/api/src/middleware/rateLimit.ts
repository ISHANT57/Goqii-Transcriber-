/**
 * Rate limiting, keyed by doctor when possible rather than IP alone.
 *
 * PROBLEM IT SOLVES: the original single limiter keyed purely by `req.ip`
 * (express-rate-limit's default) — its own comment acknowledged "multiple
 * doctors can share one clinic NAT IP", meaning that single limiter's 600
 * req/min budget was actually shared across every doctor at a clinic, not
 * per-doctor. It also applied the exact same budget to a 4s status-poll and
 * to an endpoint that triggers a billed Gemini/ASR call.
 *
 * FAILURE SCENARIO PREVENTED: (1) five doctors behind one clinic router
 * throttling each other on a per-IP limit meant for one user; (2) a
 * misbehaving client (or a deliberate abuse attempt) hammering
 * finalise-audio/retry/signoff — each of which enqueues a paid ASR/LLM call
 * — at the same 600/min budget as a cheap read, running up real API-provider
 * cost with no separate ceiling.
 *
 * keyGenerator decodes the JWT's `sub` claim WITHOUT verifying its
 * signature — that's fine here: the goal is only to bucket requests by
 * likely identity for fairness, not to authenticate (requireAuth, which
 * verifies the signature, still gates every route regardless of what the
 * rate limiter's bucketing decided). This lets per-doctor keying work even
 * though the limiter middleware runs before requireAuth in the chain.
 *
 * DISTRIBUTED STORE: express-rate-limit's default store is in-memory, scoped
 * to one process — fine for a single Render instance, but each instance in a
 * multi-instance deploy would enforce its own separate budget instead of one
 * shared across all of them. When UPSTASH_REDIS_REST_URL is set (Upstash's
 * free tier), limits are enforced via @upstash/ratelimit against shared
 * Redis instead; unset, it falls back to the in-memory store below so local
 * dev and single-instance deploys need no extra setup.
 */
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import type { NextFunction, Request, RequestHandler, Response } from "express";

/** Exported for testing. */
export function doctorOrIpKey(req: Request): string {
  const header = req.headers.authorization ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1];
  if (token) {
    const parts = token.split(".");
    if (parts.length === 3 && parts[1]) {
      try {
        const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
          sub?: unknown;
        };
        if (typeof payload.sub === "string" && payload.sub) {
          return `doctor:${payload.sub}`;
        }
      } catch {
        // Malformed token — fall through to IP keying; requireAuth will
        // reject the request on its own merits regardless.
      }
    }
  }
  // ipKeyGenerator (not bare req.ip): a raw IPv6 address has far more
  // variable bits than a client actually controls per-connection, so keying
  // on it verbatim would let one IPv6 client cycle through addresses to
  // dodge the limit entirely — the helper normalizes to a fixed subnet.
  return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
}

/**
 * Shared Upstash Redis client, built once from env — undefined when
 * UPSTASH_REDIS_REST_URL isn't set, which is the signal every limiter below
 * uses to fall back to the in-memory store.
 */
const upstashRedis = process.env.UPSTASH_REDIS_REST_URL
  ? Redis.fromEnv()
  : undefined;

/** Build an Upstash-backed limiter middleware for a given window/budget. */
function upstashLimiter(
  redis: Redis,
  name: string,
  windowSeconds: number,
  max: number,
  message: string,
): RequestHandler {
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(max, `${windowSeconds} s`),
    prefix: `gooqi-ratelimit:${name}`,
  });
  return (req: Request, res: Response, next: NextFunction) => {
    limiter
      .limit(doctorOrIpKey(req))
      .then(({ success, limit, remaining, reset }) => {
        res.setHeader("RateLimit-Limit", String(limit));
        res.setHeader("RateLimit-Remaining", String(remaining));
        res.setHeader("RateLimit-Reset", String(reset));
        if (!success) {
          res.status(429).json({ error: message });
          return;
        }
        next();
      })
      .catch(next);
  };
}

/** In-memory fallback limiter — same shape express-rate-limit has always used. */
function memoryLimiter(windowMs: number, max: number, message: string): RequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: doctorOrIpKey,
    message: { error: message },
  });
}

/** General traffic: status polling, autosave, reads. */
export const apiLimiter: RequestHandler = upstashRedis
  ? upstashLimiter(upstashRedis, "api", 60, 600, "Too many requests, please slow down.")
  : memoryLimiter(60_000, 600, "Too many requests, please slow down.");

/** Endpoints that enqueue a billed ASR/LLM call (finalise-audio, retry, signoff, summary regenerate). */
export const aiLimiter: RequestHandler = upstashRedis
  ? upstashLimiter(upstashRedis, "ai", 60, 20, "Too many AI-processing requests, please slow down.")
  : memoryLimiter(60_000, 20, "Too many AI-processing requests, please slow down.");
