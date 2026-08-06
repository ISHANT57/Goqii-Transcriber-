# Backend Fundamentals — Roadmap Phase 4 (Track C)

**What this covers:** the things your AI assistant knew so you didn't have to. They are
exactly what a backend interviewer digs into, and the gap is invisible until someone asks.

**How to use:** one topic per week, to *written-explanation depth*. Write the answer in your
own words before reading mine. Reading feels like learning and mostly isn't — the writing is
where it sticks. Log each topic in `REP_LOG.md` (Track C).

**Order is deliberate.** Databases first: your resume is Postgres-heavy, so that's where the
questions go.

---

# 4.1 Databases — start here

## Indexes

A B-tree index is a sorted, balanced structure mapping column values → row locations. Lookup
is O(log n) instead of a full scan.

**When an index is NOT used** — the high-value interview material:

| Situation | Why |
|---|---|
| `WHERE lower(email) = 'x'` | Function on the column defeats it. Fix: expression index on `lower(email)` |
| `WHERE name LIKE '%foo'` | Leading wildcard can't seek a sorted structure. Trailing `'foo%'` is fine |
| Low selectivity (`status = 'active'` matching 80%) | A seq scan is genuinely cheaper — the planner is right |
| Type mismatch (`varchar` column vs integer literal) | Implicit cast blocks the index |
| Tiny table | Whole thing fits in a page or two |

**Composite index column order.** An index on `(a, b)` serves `WHERE a = ?`, and
`WHERE a = ? AND b = ?`, but **not** `WHERE b = ?` alone. Leftmost-prefix rule. Put the
column you always filter on first, and the equality columns before the range ones.

**Your own example** — [0015_processing_jobs.sql](../supabase/migrations/0015_processing_jobs.sql):
```sql
CREATE INDEX idx_processing_jobs_claim ON processing_jobs (run_after) WHERE status = 'pending';
```
A **partial index**: only pending rows are indexed. Done and failed rows accumulate forever
but never enter the index, so it stays small. Be ready to explain why that's better than a
plain `(status, run_after)` index here.

**Drill:** run `EXPLAIN ANALYZE` on the claim query in your real database. Read the plan.
Identify: which index was used, estimated vs actual rows, and where the time went.

## Query plans

Read `EXPLAIN ANALYZE` output bottom-up, innermost-first.

- **Seq Scan** — reads every row. Fine on small tables, a red flag on large ones
- **Index Scan** — walks the index, then fetches each row from the heap
- **Index Only Scan** — answered entirely from the index. Fastest
- **Bitmap Heap Scan** — many matches; collects row locations, then reads pages in order
- **Nested Loop** — good when the outer side is tiny; quadratic when it isn't
- **Hash Join** — builds a hash of one side. Good for large unsorted joins
- **Merge Join** — both sides sorted

**The tell:** a large gap between `rows=` estimated and actual means stale statistics —
`ANALYZE` the table. Bad estimates cause bad plan choices.

## Transactions and isolation

**ACID:** Atomicity (all or nothing) · Consistency (constraints hold) · Isolation (concurrent
txns don't corrupt each other) · Durability (committed survives a crash).

| Level | Prevents | Still allows |
|---|---|---|
| Read Uncommitted | — | Dirty reads |
| Read Committed *(Postgres default)* | Dirty reads | Non-repeatable reads, phantoms |
| Repeatable Read | + Non-repeatable reads | Phantoms *(Postgres actually prevents these too)* |
| Serializable | Everything | — (costs throughput, can abort txns) |

- **Dirty read** — you see another transaction's uncommitted write
- **Non-repeatable read** — same row, read twice in one txn, different values
- **Phantom** — same *query*, run twice, different set of rows

**Say this and you sound like you've used it:** Postgres's Read Committed takes a fresh
snapshot **per statement**, not per transaction. So two `SELECT`s in one transaction can
legitimately differ.

## Locking

- **Row-level** — `UPDATE` locks the rows it touches until commit
- **`FOR UPDATE`** — lock selected rows now, block other writers
- **`FOR UPDATE SKIP LOCKED`** — the queue pattern: grab rows nobody else has locked, skip
  the rest. No blocking, no contention
- **Deadlock** — A holds x wants y, B holds y wants x. Postgres detects and kills one. Fix:
  always acquire locks in a consistent order

**Optimistic vs pessimistic:**
- *Pessimistic* — lock first (`FOR UPDATE`). Right when contention is high
- *Optimistic* — no lock; check a version column on write and retry on conflict. Right when
  contention is low. **You use this** — see
  [0017_notes_optimistic_locking.sql](../supabase/migrations/0017_notes_optimistic_locking.sql)
  and the CAS claim in `jobs.ts`

## N+1 queries

Fetch 100 sessions, then loop and fetch each one's patient → 101 queries. Fix with a join, a
single `WHERE id = ANY($1)`, or a dataloader-style batch. **The tell in an interview:** any
query inside a loop.

## Connection pooling

Postgres forks a **process** per connection — they're expensive and capped
(`max_connections`, often 100). A pool reuses a small set.

**Why it bites on serverless:** every function instance opens its own connections and the
database runs out. That's what PgBouncer / Supabase's pooler / Neon's pooled endpoint exist
for. You deploy to Render and Neon — expect this question.

**Transaction mode vs session mode:** transaction mode returns the connection to the pool
after each transaction, so it can't support session state like prepared statements or
`LISTEN`.

### Exit check — 4.1
Given a slow endpoint, name **five** plausible causes and the diagnostic for each, unprompted.
*(Missing index · N+1 · no pooling / pool exhaustion · unnecessary rows or columns fetched ·
lock contention · stale statistics → bad plan.)*

---

# 4.2 Concurrency and correctness

## Race conditions
Two operations interleave and produce a result neither would alone. Classic:
read-modify-write. `balance = balance - 10` done as SELECT-then-UPDATE loses an update.
Fix: do it in one statement (`SET balance = balance - 10`), or lock, or use a version check.

## Idempotency
**An operation is idempotent if doing it twice has the same effect as once.**

Your resume claims idempotent job processing — so you must be able to say *how*:
- Natural idempotency: `UPDATE ... SET status = 'done'`
- Idempotency keys: a unique constraint on a client-supplied key, so the second insert fails
  harmlessly
- Check-then-act guarded by a unique index, not by an `if` in application code

**The honest bit:** your queue is at-least-once, so processors *must* be idempotent. Being
able to say which of yours are and aren't is the senior answer.

## Delivery semantics
- **At-most-once** — fire and forget. Fast, loses work
- **At-least-once** — retry until acked. Duplicates possible. **This is your queue**
- **Exactly-once** — doesn't exist end-to-end. What people mean is at-least-once delivery
  plus idempotent processing, which is *effectively* once

Saying "exactly-once is a lie, what you build is at-least-once plus idempotency" is a
strong, correct line.

### Exit check — 4.2
Explain how your job queue can run a job twice, with a concrete sequence of events.

---

# 4.3 APIs and the web

## HTTP semantics

| Method | Safe | Idempotent |
|---|---|---|
| GET, HEAD | ✅ | ✅ |
| PUT, DELETE | ❌ | ✅ |
| POST | ❌ | ❌ |
| PATCH | ❌ | ❌ (usually) |

*Safe* = no side effects. *Idempotent* = repeating gives the same result. `DELETE` twice is
idempotent — the second returns 404 or 204, but the state is the same.

**Status codes that carry meaning:**
`201` created (+ `Location`) · `202` accepted, async — *your transcription flow* ·
`400` malformed · `401` not authenticated · `403` authenticated but not allowed ·
`404` not found · `409` conflict (optimistic-lock failure) · `422` semantically invalid ·
`429` rate limited (+ `Retry-After`) · `500` your bug · `503` down/overloaded

**401 vs 403 is a real security question** — and you tested for it in CampusBrain. Leaking
403 where 404 belongs tells an attacker the resource exists.

## REST vs GraphQL vs gRPC
- **REST** — cacheable, simple, ubiquitous. Over/under-fetching; multiple round trips
- **GraphQL** — client picks fields; one round trip. Harder caching, N+1 risk, query-cost
  attacks. **You consumed LeetCode's GraphQL API** — be ready
- **gRPC** — binary, typed, HTTP/2, streaming. Great service-to-service, poor from browsers

## Pagination
- **Offset** (`LIMIT 20 OFFSET 10000`) — simple; the database still walks 10,020 rows, and
  rows shift between pages if data changes
- **Cursor/keyset** (`WHERE id > $last ORDER BY id LIMIT 20`) — O(log n) via index, stable
  under inserts. Can't jump to an arbitrary page

## CORS
A **browser** restriction, not a server one. Cross-origin requests need the server to return
`Access-Control-Allow-Origin`; non-simple requests send a preflight `OPTIONS`.

**You solved this in CareNexus with same-origin rewrites** — the frontend proxies `/api/*` to
the backend, so the browser never sees a cross-origin request and cookies just work. Know
*why* that works, not just that it did.

### Exit check — 4.3
Design a paginated, authenticated list endpoint. Justify offset vs cursor, and give the exact
status code for each failure mode.

---

# 4.4 Auth and security

## Sessions vs JWT

| | Session | JWT |
|---|---|---|
| State | Server-side store | Self-contained |
| Revocation | Delete the session — instant | **Hard** — valid until expiry |
| Scaling | Needs shared store | Stateless |
| Size | Small cookie | Larger, sent every request |

**The revocation problem is the interview question.** A signed JWT stays valid until it
expires; you cannot un-sign it. Mitigations: short-lived access tokens (5–15 min) plus a
refresh token, and a denylist for the access token's remaining lifetime — which reintroduces
the state you were avoiding.

**Access + refresh** (your CareNexus claim): short access token in memory, long refresh token
in an httpOnly cookie. **Refresh rotation** — each use issues a new refresh token and
invalidates the old; if an old one is reused, that signals theft and you revoke the family.

**Your transcriber uses JWKS** — Supabase signs with ES256/RS256 and the API verifies locally
against the public key set. No shared secret, no call to the auth server per request.

## Hashing vs encryption
Hashing is one-way; encryption is reversible. **Never SHA-256 a password** — it's designed to
be fast, which is exactly wrong. Use bcrypt/argon2: deliberately slow, salted per password
(so rainbow tables and equal-password detection both fail), with a tunable work factor.

## OWASP, the ones you'll be asked
- **Injection** — always parameterised queries; never string-concatenate SQL
- **Broken access control** — the cross-user leak. *Test it explicitly*, as you did
- **Path traversal** — `../../etc/passwd` in a filename. Never trust client filenames;
  generate your own and validate the resolved path stays inside the intended directory
- **XSS** — escape on output, `Content-Security-Policy`, httpOnly cookies
- **SSRF** — server fetches a user-supplied URL; block internal ranges and metadata endpoints

### Exit check — 4.4
Explain why revoking a JWT is hard, and give two mitigations with their costs.

---

# 4.5 Caching and performance

**This is your genuine gap.** Your transcriber deliberately *removed* Redis — a great story,
but only if you can say when you'd put it back.

## Strategies
- **Cache-aside** — app checks cache, misses, reads DB, populates. Most common. Stale on
  concurrent writes
- **Write-through** — write cache and DB together. Consistent, slower writes
- **Write-behind** — write cache, flush later. Fast, risks loss
- **Read-through** — cache library owns the DB read

## Invalidation
TTL is the blunt instrument. Event-based invalidation is precise and easy to get wrong.

- **Thundering herd / stampede** — a hot key expires and 1000 requests hit the DB at once.
  Fix: a lock so one request repopulates, or probabilistic early expiry
- **Cache penetration** — repeated misses for a key that doesn't exist. Cache the negative
- **Hot key** — one key takes all the traffic. Shard it or replicate

## Redis, and when you'd reach for it
Data structures matter: strings, hashes, **sorted sets** (leaderboards, rate limiting by
score), lists (simple queues), sets, streams.

**When you'd reintroduce it to your transcriber:** shared circuit-breaker state across
instances (your current breaker is per-process) · distributed rate limiting · a job queue
past the throughput where per-claim SQL round trips dominate. That answer directly ties your
gap to your own architecture, which is exactly what an interviewer wants.

### Exit check — 4.5
Describe a cache stampede and two fixes.

---

# Phase 4 completion

- [ ] 4.1 Databases — five causes of a slow endpoint + diagnostics
- [ ] 4.2 Concurrency — concrete double-run sequence for your queue
- [ ] 4.3 APIs — paginated authenticated endpoint, justified
- [ ] 4.4 Auth — JWT revocation problem + two mitigations
- [ ] 4.5 Caching — stampede + two fixes
- [ ] `EXPLAIN ANALYZE` run against your real database and read aloud

**Unlocks:** `SYSTEM_DESIGN_WORKBOOK.md` after 4.1–4.3.
