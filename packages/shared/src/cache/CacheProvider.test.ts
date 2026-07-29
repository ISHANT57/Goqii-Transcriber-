import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryCacheProvider } from "./CacheProvider.js";

describe("InMemoryCacheProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns null for a key that was never set", async () => {
    const cache = new InMemoryCacheProvider();
    expect(await cache.get("missing")).toBeNull();
  });

  it("returns the value while within the TTL", async () => {
    const cache = new InMemoryCacheProvider();
    await cache.set("k", { hello: "world" }, 1_000);
    expect(await cache.get("k")).toEqual({ hello: "world" });
  });

  it("expires the value once the TTL elapses", async () => {
    const cache = new InMemoryCacheProvider();
    await cache.set("k", "v", 1_000);
    vi.advanceTimersByTime(1_001);
    expect(await cache.get("k")).toBeNull();
  });

  it("delete() removes a key immediately", async () => {
    const cache = new InMemoryCacheProvider();
    await cache.set("k", "v", 10_000);
    await cache.delete("k");
    expect(await cache.get("k")).toBeNull();
  });
});
