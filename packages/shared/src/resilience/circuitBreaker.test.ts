import { describe, expect, it, vi } from "vitest";
import { CircuitBreaker, CircuitOpenError } from "./circuitBreaker.js";

function breaker(opts?: Partial<{ failureThreshold: number; resetTimeoutMs: number }>) {
  return new CircuitBreaker({
    name: "test",
    failureThreshold: opts?.failureThreshold ?? 2,
    resetTimeoutMs: opts?.resetTimeoutMs ?? 1000,
  });
}

describe("CircuitBreaker", () => {
  it("stays closed and passes through results while calls succeed", async () => {
    const b = breaker();
    await expect(b.execute(() => Promise.resolve("ok"))).resolves.toBe("ok");
    expect(b.getState()).toBe("closed");
  });

  it("opens after reaching the failure threshold, then fails fast without calling fn", async () => {
    const b = breaker({ failureThreshold: 2 });
    const fn = vi.fn(() => Promise.reject(new Error("boom")));

    await expect(b.execute(fn)).rejects.toThrow("boom");
    expect(b.getState()).toBe("closed"); // 1st failure — not yet at threshold
    await expect(b.execute(fn)).rejects.toThrow("boom");
    expect(b.getState()).toBe("open"); // 2nd failure — threshold reached

    fn.mockClear();
    await expect(b.execute(fn)).rejects.toThrow(CircuitOpenError);
    expect(fn).not.toHaveBeenCalled(); // fails fast, never attempts the call
  });

  it("moves to half-open after the reset timeout and closes again on a successful probe", async () => {
    vi.useFakeTimers();
    try {
      const b = breaker({ failureThreshold: 1, resetTimeoutMs: 1000 });
      await expect(b.execute(() => Promise.reject(new Error("down")))).rejects.toThrow();
      expect(b.getState()).toBe("open");

      vi.advanceTimersByTime(1001);
      expect(b.getState()).toBe("half_open");

      await expect(b.execute(() => Promise.resolve("recovered"))).resolves.toBe("recovered");
      expect(b.getState()).toBe("closed");
    } finally {
      vi.useRealTimers();
    }
  });

  it("re-opens immediately if the half-open probe itself fails", async () => {
    vi.useFakeTimers();
    try {
      const b = breaker({ failureThreshold: 1, resetTimeoutMs: 1000 });
      await expect(b.execute(() => Promise.reject(new Error("down")))).rejects.toThrow();
      vi.advanceTimersByTime(1001);
      expect(b.getState()).toBe("half_open");

      await expect(b.execute(() => Promise.reject(new Error("still down")))).rejects.toThrow();
      expect(b.getState()).toBe("open"); // one bad probe re-opens, regardless of threshold
    } finally {
      vi.useRealTimers();
    }
  });
});
