/**
 * Cache abstraction — swappable so the analytics endpoint (the one place
 * that currently needs caching; see apps/api/src/routes/analytics.ts) can
 * start on an in-memory cache today and move to Redis/Upstash later without
 * touching the route.
 *
 * PROBLEM IT SOLVES: GET /api/analytics recomputes three full aggregations
 * (visits-by-week, top diagnoses, top drugs) over a doctor's ENTIRE session
 * history on every single request — fine at today's scale (a handful of
 * sessions), a real cost as a practice's history grows into the thousands
 * and the doctor refreshes the dashboard repeatedly.
 *
 * WHY IN-MEMORY IS CORRECT HERE, NOT A CORNER CUT: there's exactly one
 * process (Render free-tier single instance) and analytics data doesn't need
 * to be fresher than ~60s — a plain Map with TTL is not a simplified version
 * of the real solution, it IS the real solution for one process. It stops
 * being sufficient the moment there's more than one instance (each would
 * cache independently, doubling recompute work but not causing incorrect
 * results — a graceful degradation, not a correctness bug) — see
 * docs/PRODUCTION_ENGINEERING.md for the Redis/Upstash swap.
 */
export interface CacheProvider {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

interface Entry {
  value: unknown;
  expiresAt: number;
}

export class InMemoryCacheProvider implements CacheProvider {
  private readonly store = new Map<string, Entry>();

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlMs: number): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}
