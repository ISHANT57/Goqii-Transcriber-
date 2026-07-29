/**
 * Generic circuit breaker (closed / open / half-open), independent of any
 * particular provider (ASR, LLM, or future HTTP-based integrations).
 *
 * PROBLEM IT SOLVES: without a breaker, every job that hits a genuinely-down
 * upstream (Gemini/ASR outage) still pays the full retry+backoff latency
 * before failing — and, worse, the *next* job does the same thing, and the
 * one after that. Under a real outage this multiplies load on a struggling
 * dependency and wastes the queue's time re-discovering "it's still down"
 * job after job.
 *
 * FAILURE SCENARIO PREVENTED: a Gemini outage that would otherwise cause N
 * queued note-generation jobs to each independently retry twice with
 * backoff (paying ~10-40s of latency each) before failing — instead, after
 * a small number of consecutive failures the breaker opens and every
 * subsequent call fails FAST (no network call, no wait) until the cooldown
 * elapses and one probe call is allowed through.
 *
 * WHY THIS IMPLEMENTATION FITS A SINGLE FREE-TIER INSTANCE: state lives in a
 * plain in-process object — correct and sufficient because there is exactly
 * one process making these calls (CONCURRENCY=1 in the job runner, one
 * Render instance). A multi-instance deployment would need this state
 * shared (e.g. a Redis-backed breaker, or a per-instance breaker per
 * upstream, which is also a legitimate choice many production systems make)
 * — see docs/PRODUCTION_ENGINEERING.md for the evolution path.
 */

export type CircuitState = "closed" | "open" | "half_open";

export interface CircuitBreakerOptions {
  /** Consecutive failures (in "closed" state) before the breaker opens. */
  failureThreshold: number;
  /** How long the breaker stays "open" before allowing one probe call. */
  resetTimeoutMs: number;
  /** Name used only in error messages / observability. */
  name: string;
}

/** Thrown when a call is rejected because the breaker is open (fails fast, no attempt made). */
export class CircuitOpenError extends Error {
  constructor(name: string) {
    super(`Circuit "${name}" is open — failing fast without attempting the call.`);
    this.name = "CircuitOpenError";
  }
}

export class CircuitBreaker {
  private state: CircuitState = "closed";
  private consecutiveFailures = 0;
  private openedAt = 0;

  constructor(private readonly opts: CircuitBreakerOptions) {}

  getState(): CircuitState {
    // Lazily transition open -> half_open once the cooldown has elapsed, so
    // callers never need to poll a timer themselves.
    if (this.state === "open" && Date.now() - this.openedAt >= this.opts.resetTimeoutMs) {
      this.state = "half_open";
    }
    return this.state;
  }

  /** Run `fn` through the breaker. Throws CircuitOpenError without calling `fn` if open. */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const state = this.getState();
    if (state === "open") {
      throw new CircuitOpenError(this.opts.name);
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    }
  }

  private onSuccess(): void {
    this.consecutiveFailures = 0;
    this.state = "closed";
  }

  private onFailure(): void {
    this.consecutiveFailures += 1;
    // A failed probe while half-open re-opens immediately, regardless of the
    // closed-state threshold — one bad probe is enough evidence it's still down.
    if (this.state === "half_open" || this.consecutiveFailures >= this.opts.failureThreshold) {
      this.state = "open";
      this.openedAt = Date.now();
    }
  }
}
