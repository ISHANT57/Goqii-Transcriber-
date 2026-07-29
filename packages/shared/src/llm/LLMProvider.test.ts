import { describe, expect, it } from "vitest";
import { CircuitOpenError } from "../resilience/circuitBreaker.js";
import { LLMProvider, type LLMGenerateOptions, type LLMGenerateResult, type LLMProviderOptions } from "./LLMProvider.js";
import { LLMErrorCode, LLMPermanentError, LLMTransientError } from "./errors.js";

const OPTS: LLMGenerateOptions = {
  system: "system",
  tool: { name: "t", description: "d", input_schema: {} },
  prompt: "prompt",
};

// Real timers with near-zero delays — avoids fake-timer/Promise.race
// interleaving edge cases entirely while still exercising the real retry/
// backoff/circuit-breaker code paths (see LLMProviderOptions's doc comment).
const FAST: LLMProviderOptions = {
  maxRetries: 2,
  backoffBaseMs: 1,
  timeoutMs: 1000,
  circuitFailureThreshold: 3,
  circuitResetMs: 50,
};

/** A fake provider whose doGenerate() is scripted call-by-call for the test. */
class ScriptedProvider extends LLMProvider {
  private calls = 0;
  constructor(private readonly script: Array<() => Promise<LLMGenerateResult>>) {
    super(FAST);
  }
  getName(): string {
    return "Scripted";
  }
  callCount(): number {
    return this.calls;
  }
  protected async doGenerate(): Promise<LLMGenerateResult> {
    const step = this.script[this.calls];
    this.calls += 1;
    if (!step) throw new Error("script exhausted");
    return step();
  }
}

describe("LLMProvider", () => {
  it("returns the result on the first successful call, no retry", async () => {
    const provider = new ScriptedProvider([() => Promise.resolve({ args: { ok: true }, truncated: false })]);
    const result = await provider.generateStructured(OPTS);
    expect(result.args).toEqual({ ok: true });
    expect(provider.callCount()).toBe(1);
  });

  it("never retries a permanent error", async () => {
    const provider = new ScriptedProvider([
      () => Promise.reject(new LLMPermanentError("bad key", LLMErrorCode.AUTH_FAILURE, "Scripted")),
    ]);
    await expect(provider.generateStructured(OPTS)).rejects.toBeInstanceOf(LLMPermanentError);
    expect(provider.callCount()).toBe(1);
  });

  it("retries a transient error with backoff and succeeds once the provider recovers", async () => {
    const provider = new ScriptedProvider([
      () => Promise.reject(new LLMTransientError("blip", LLMErrorCode.SERVER_ERROR, "Scripted")),
      () => Promise.reject(new LLMTransientError("blip", LLMErrorCode.SERVER_ERROR, "Scripted")),
      () => Promise.resolve({ args: { ok: true }, truncated: false }),
    ]);
    const result = await provider.generateStructured(OPTS);
    expect(result.args).toEqual({ ok: true });
    expect(provider.callCount()).toBe(3);
  });

  it("gives up after exhausting retries for one call", async () => {
    const alwaysTransient = () =>
      Promise.reject(new LLMTransientError("still down", LLMErrorCode.SERVER_ERROR, "Scripted"));
    const provider = new ScriptedProvider([alwaysTransient, alwaysTransient, alwaysTransient]);
    await expect(provider.generateStructured(OPTS)).rejects.toBeInstanceOf(LLMTransientError);
    expect(provider.callCount()).toBe(3); // 1 + maxRetries(2)
  });

  it("opens the circuit after enough whole calls exhaust their retries, then fails fast with no further doGenerate calls", async () => {
    const alwaysTransient = () =>
      Promise.reject(new LLMTransientError("still down", LLMErrorCode.SERVER_ERROR, "Scripted"));
    // Each generateStructured() call makes 3 doGenerate attempts (1 +
    // maxRetries) before rejecting — that whole call counts as ONE failure to
    // the breaker, so circuitFailureThreshold CALLS are needed to open it,
    // not circuitFailureThreshold attempts.
    const threshold = FAST.circuitFailureThreshold!;
    const script = Array.from({ length: threshold * 3 }, () => alwaysTransient);
    const provider = new ScriptedProvider(script);

    for (let i = 0; i < threshold; i++) {
      await expect(provider.generateStructured(OPTS)).rejects.toBeInstanceOf(LLMTransientError);
    }
    expect(provider.callCount()).toBe(threshold * 3);

    // Breaker is now open — the next call fails immediately, no new attempt made.
    await expect(provider.generateStructured(OPTS)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(provider.callCount()).toBe(threshold * 3); // unchanged
  });
});
