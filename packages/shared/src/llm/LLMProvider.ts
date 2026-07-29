/**
 * Provider-neutral structured-generation abstraction — deliberately mirrors
 * ASRProvider (../asr/ASRProvider.ts). Subclasses (GeminiLLMProvider today;
 * an Anthropic/OpenAI provider tomorrow) implement only `doGenerate()` and
 * `getName()`. The public `generateStructured()` wraps that with:
 *
 *   - a hard timeout (the @google/genai SDK doesn't expose a reliable
 *     AbortSignal hook, unlike the ASR providers' plain `fetch` calls, so this
 *     is enforced generically via Promise.race in withTimeout());
 *   - retry with exponential backoff on LLMTransientError (same shape as
 *     ASR_MAX_RETRIES / ASR_BACKOFF_BASE_MS);
 *   - a circuit breaker around the whole retry attempt, so a real outage
 *     fails fast for every job behind the first one instead of every job
 *     independently re-discovering the outage.
 *
 * WHY THIS ABSTRACTION MATTERS HERE (not resume-padding): apps/api currently
 * calls Gemini directly with no interface at all — the one thing standing
 * between "note generation" and "any LLM vendor" was a single hardcoded
 * function. This makes swapping vendors (or A/B-testing two) a new class,
 * not a rewrite of processor.ts.
 *
 * EVOLUTION TO PRODUCTION: the retry/backoff/timeout knobs below are sized
 * for a single Gemini Flash call on a free-tier API key. At real scale you'd
 * likely add: provider-level fallback (try a second LLM vendor if the
 * primary's breaker is open), and move the breaker's state to a shared store
 * if you ever run more than one instance (see CircuitBreaker's own doc comment).
 */
import { CircuitBreaker } from "../resilience/circuitBreaker.js";
import { withTimeout } from "../resilience/withTimeout.js";
import { LLMError, LLMErrorCode, LLMPermanentError, LLMTransientError } from "./errors.js";
import type { LLMToolDef } from "./tools.js";

export const LLM_MAX_RETRIES = 2;
export const LLM_BACKOFF_BASE_MS = 3_000; // attempt n waits n * 3s
export const LLM_TIMEOUT_MS = 30_000;
export const LLM_CIRCUIT_FAILURE_THRESHOLD = 3;
export const LLM_CIRCUIT_RESET_MS = 30_000;

export interface LLMGenerateOptions {
  system: string;
  tool: LLMToolDef;
  prompt: string;
}

export interface LLMGenerateResult {
  /** Parsed tool-call arguments, or null if the model didn't call the tool. */
  args: unknown | null;
  /** True if the response was cut off by the token limit (a content issue, not a transport error). */
  truncated: boolean;
}

/** Retry/backoff/timeout/circuit knobs — overridable per-instance (tests use small values with real timers instead of fighting fake-timer/Promise.race interleaving; production uses the exported defaults). */
export interface LLMProviderOptions {
  maxRetries?: number;
  backoffBaseMs?: number;
  timeoutMs?: number;
  circuitFailureThreshold?: number;
  circuitResetMs?: number;
}

export abstract class LLMProvider {
  private readonly breaker: CircuitBreaker;
  private readonly maxRetries: number;
  private readonly backoffBaseMs: number;
  private readonly timeoutMs: number;

  constructor(opts: LLMProviderOptions = {}) {
    this.maxRetries = opts.maxRetries ?? LLM_MAX_RETRIES;
    this.backoffBaseMs = opts.backoffBaseMs ?? LLM_BACKOFF_BASE_MS;
    this.timeoutMs = opts.timeoutMs ?? LLM_TIMEOUT_MS;
    this.breaker = new CircuitBreaker({
      name: `llm:${this.getName()}`,
      failureThreshold: opts.circuitFailureThreshold ?? LLM_CIRCUIT_FAILURE_THRESHOLD,
      resetTimeoutMs: opts.circuitResetMs ?? LLM_CIRCUIT_RESET_MS,
    });
  }

  abstract getName(): string;

  /**
   * Provider-specific call. Implementations must:
   *   - throw LLMTransientError for retriable conditions (timeout, 429, 5xx, network);
   *   - throw LLMPermanentError for non-retriable conditions (401/403, oversized input, malformed request);
   *   - never swallow errors silently.
   */
  protected abstract doGenerate(opts: LLMGenerateOptions): Promise<LLMGenerateResult>;

  /** Public entry point: circuit breaker wraps a bounded retry-with-backoff attempt. */
  async generateStructured(opts: LLMGenerateOptions): Promise<LLMGenerateResult> {
    return this.breaker.execute(() => this.attemptWithRetry(opts));
  }

  private async attemptWithRetry(opts: LLMGenerateOptions): Promise<LLMGenerateResult> {
    let lastError: LLMError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await withTimeout(
          this.doGenerate(opts),
          this.timeoutMs,
          () => new LLMTransientError(`${this.getName()} timed out after ${this.timeoutMs}ms`, LLMErrorCode.TIMEOUT, this.getName()),
        );
      } catch (err) {
        if (err instanceof LLMPermanentError) {
          throw err; // never retry
        }
        if (err instanceof LLMTransientError) {
          lastError = err;
          if (attempt < this.maxRetries) {
            await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * this.backoffBaseMs));
            continue;
          }
        } else {
          throw new LLMTransientError(
            err instanceof Error ? err.message : String(err),
            LLMErrorCode.UNKNOWN,
            this.getName(),
          );
        }
      }
    }

    throw lastError!;
  }
}
