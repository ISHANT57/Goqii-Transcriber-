/**
 * LLM error hierarchy — deliberately mirrors packages/shared/src/asr/errors.ts.
 *
 * PROBLEM IT SOLVES: before this, every Gemini failure (a transient 503, an
 * auth misconfiguration, a context-length overflow) was flattened into one
 * error type (`NoteFailedError`) that the caller always treated as terminal
 * — no retry at the LLM layer, and (because the processor swallowed it
 * rather than re-throwing) no retry at the job-queue layer either. A
 * transient Gemini hiccup required a doctor to notice and click Retry.
 *
 * FAILURE SCENARIO PREVENTED: Gemini returns a transient 503 during a burst
 * of traffic. Without this split, that single blip permanently fails the
 * note generation. With it, LLMProvider retries twice internally (matching
 * the ASR pattern), and if still failing, the job queue's own backoff/retry
 * takes over — self-healing without any human involvement, for exactly the
 * class of error where retrying is actually likely to help.
 */

export enum LLMErrorCode {
  TIMEOUT = "TIMEOUT",
  RATE_LIMIT = "RATE_LIMIT",
  SERVER_ERROR = "SERVER_ERROR",
  NETWORK = "NETWORK",
  AUTH_FAILURE = "AUTH_FAILURE",
  CONTEXT_LENGTH_EXCEEDED = "CONTEXT_LENGTH_EXCEEDED",
  INVALID_REQUEST = "INVALID_REQUEST",
  UNKNOWN = "UNKNOWN",
}

export class LLMError extends Error {
  constructor(
    message: string,
    public readonly code: LLMErrorCode,
    public readonly providerName: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "LLMError";
  }
}

/** Transient — safe to retry: timeouts, upstream 5xx, rate limiting, network blips. */
export class LLMTransientError extends LLMError {
  constructor(
    message: string,
    code: LLMErrorCode.TIMEOUT | LLMErrorCode.RATE_LIMIT | LLMErrorCode.SERVER_ERROR | LLMErrorCode.NETWORK | LLMErrorCode.UNKNOWN,
    providerName: string,
  ) {
    super(message, code, providerName, /* retryable */ true);
    this.name = "LLMTransientError";
  }
}

/** Permanent — must NOT be retried: bad credentials, oversized input, malformed request. */
export class LLMPermanentError extends LLMError {
  constructor(
    message: string,
    code: LLMErrorCode.AUTH_FAILURE | LLMErrorCode.CONTEXT_LENGTH_EXCEEDED | LLMErrorCode.INVALID_REQUEST,
    providerName: string,
  ) {
    super(message, code, providerName, /* retryable */ false);
    this.name = "LLMPermanentError";
  }
}
