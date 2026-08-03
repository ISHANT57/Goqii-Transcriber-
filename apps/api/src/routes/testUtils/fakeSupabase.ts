/**
 * Minimal Supabase client test double, scoped to exactly the query shapes
 * routes/sessions.ts actually issues — not a general PostgREST emulator.
 *
 * Filter/order/limit methods (`eq`, `is`, `order`, `limit`, ...) are no-ops
 * that just return `this`: they don't recompute results, because there's no
 * real dataset behind them to filter. Instead, each test queues the exact
 * `{ data, error }` the route's next `supabase.from(table)...` call should
 * see, in the order the route code issues them (read the route once, queue
 * in that order). This tests the ROUTE — status codes, branching, what it
 * sends back to the DB — not Postgres's own filtering, which isn't this
 * app's code to verify.
 */
import { vi } from "vitest";

export interface FakeResponse {
  data?: unknown;
  error?: { message: string; code?: string } | null;
  count?: number | null;
}

class FakeQueryBuilder implements PromiseLike<FakeResponse> {
  constructor(
    private readonly table: string,
    private readonly dequeue: (table: string) => FakeResponse,
  ) {}

  select(_cols?: string): this {
    return this;
  }
  eq(_col: string, _val: unknown): this {
    return this;
  }
  is(_col: string, _val: unknown): this {
    return this;
  }
  in(_col: string, _vals: unknown[]): this {
    return this;
  }
  lte(_col: string, _val: unknown): this {
    return this;
  }
  lt(_col: string, _val: unknown): this {
    return this;
  }
  order(_col: string, _opts?: { ascending?: boolean }): this {
    return this;
  }
  limit(_n: number): this {
    return this;
  }
  insert(_payload: unknown): this {
    return this;
  }
  update(_payload: unknown, _opts?: { count?: "exact" }): this {
    return this;
  }
  delete(): this {
    return this;
  }
  upsert(_payload: unknown, _opts?: unknown): this {
    return this;
  }
  single(): this {
    return this;
  }
  maybeSingle(): this {
    return this;
  }

  then<TResult1 = FakeResponse, TResult2 = never>(
    onfulfilled?: ((value: FakeResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.dequeue(this.table)).then(onfulfilled, onrejected);
  }
}

export function createFakeSupabase() {
  const queues = new Map<string, FakeResponse[]>();

  function dequeue(table: string): FakeResponse {
    const q = queues.get(table);
    if (!q || q.length === 0) {
      throw new Error(
        `fakeSupabase: no queued response for table "${table}" — the route issued ` +
          `a query this test didn't expect. Add a fake.queue("${table}", {...}) call, ` +
          `in the order routes/sessions.ts actually issues them.`,
      );
    }
    return q.shift()!;
  }

  const fake = {
    /** Queue the next `{ data, error }` a `.from(table)` call should resolve to, FIFO per table. */
    queue(table: string, response: FakeResponse): void {
      if (!queues.has(table)) queues.set(table, []);
      queues.get(table)!.push(response);
    },
    /** Drop any un-consumed queued responses — call between tests so a leftover from one test can't leak into the next. */
    reset(): void {
      queues.clear();
      fake.auth.getUser.mockReset();
    },
    from(table: string): FakeQueryBuilder {
      return new FakeQueryBuilder(table, dequeue);
    },
    auth: {
      getUser: vi.fn(),
    },
  };

  return fake;
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;
