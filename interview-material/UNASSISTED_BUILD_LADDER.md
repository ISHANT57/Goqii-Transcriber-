# Unassisted Build Ladder — Roadmap Phase 2

**The gap this closes:** you designed and shipped these systems, but you didn't hand-write
the code. A live coding screen has no assistant. This ladder converts knowledge you already
have into a skill you can perform while someone watches.

**You are not learning new material here.** Every rung rebuilds something already in your
own repos. That's deliberate — it isolates the *performance* problem from the *knowledge*
problem.

---

## Rules

1. **AI off.** No Copilot, no chat assistant, no autocomplete beyond your editor's basic
   symbol completion. Disable the extension; don't rely on willpower.
2. **No Stack Overflow, no reading your own old code.** Language/stdlib docs only —
   MDN, Node docs, Postgres docs. That's what you'd have in a real screen.
3. **Timer visible.** Ship whatever exists when it rings, then note how far you got.
4. **Run the acceptance test.** Passing isn't a judgment call — either the assertions pass
   or they don't.
5. **Log it** in `REP_LOG.md` (Track X), including what you got stuck on.

**One rung per week.** Do not skip rungs — each assumes the last.

**If you fail a rung:** that's information, not failure. Note exactly where you stalled,
study only that, and re-attempt the same rung a week later. Moving on with a gap defeats
the purpose.

---

## Rung 1 — Circuit breaker from memory

**Maps to:** resume claim 2 · **Target: 45 min** · ~60 lines

Implement a circuit breaker with three states (`closed` / `open` / `half_open`):

- Opens after `failureThreshold` **consecutive** failures in `closed`
- While `open`, calls fail fast — the wrapped function is **not called**
- After `resetTimeoutMs`, allows exactly one probe call (`half_open`)
- Probe succeeds → `closed`, counter resets. Probe fails → back to `open` immediately

```js
// Acceptance test — must pass unmodified.
const assert = require('assert')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const fail = () => { throw new Error('boom') }
const ok = async () => 'ok'

;(async () => {
  const cb = new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 200, name: 't' })

  for (let i = 0; i < 3; i++) await cb.execute(fail).catch(() => {})
  assert.equal(cb.getState(), 'open', 'opens after 3 consecutive failures')

  let called = false
  await cb.execute(async () => { called = true }).catch(() => {})
  assert.equal(called, false, 'open breaker must NOT call the function')

  await sleep(250)
  assert.equal(cb.getState(), 'half_open', 'half-open after cooldown')

  await cb.execute(fail).catch(() => {})
  assert.equal(cb.getState(), 'open', 'failed probe re-opens immediately')

  await sleep(250)
  await cb.execute(ok)
  assert.equal(cb.getState(), 'closed', 'successful probe closes')

  // a success must reset the counter, not just the state
  await cb.execute(fail).catch(() => {})
  await cb.execute(fail).catch(() => {})
  await cb.execute(ok)
  await cb.execute(fail).catch(() => {})
  assert.equal(cb.getState(), 'closed', 'counter resets on success')
  console.log('rung 1 PASS')
})()
```

**Where people fail:** forgetting the counter reset on success (so unrelated failures
accumulate forever), and calling the function while open.

---

## Rung 2 — Job claim + retry logic by hand

**Maps to:** resume claim 1 · **Target: 45 min**

Write, in raw SQL, against a table `jobs (id, status, attempts, max_attempts, run_after, locked_at)`:

1. **Claim** the oldest due pending job atomically, safe against two concurrent workers
2. **Reschedule** a failed job with exponential backoff, capped
3. **Reap** jobs stuck `running` past a lease
4. **Fail permanently** once attempts hit max

Then answer in writing, in your own words:
- Why does the claim work when two workers race? *(Name the exact clause.)*
- What's the alternative using `FOR UPDATE SKIP LOCKED`, and how does it differ?
- Is this at-least-once or exactly-once? Prove it with a failure sequence.

**Acceptance:** open two `psql` sessions. In both, run your claim query against a table with
exactly one due job. **Exactly one must get the row.** Then set a `locked_at` in the past and
confirm your reaper reclaims it.

**Where people fail:** writing a `SELECT` then an unguarded `UPDATE` — both workers win.

---

## Rung 3 — Blank file → authenticated REST API

**Maps to:** the whole backend claim set · **Target: 90 min** · *the ladder's real gate*

From an empty directory, no scaffolding tool:

- `POST /auth/login` → verifies a hashed password, returns a signed JWT
- `GET /items` → requires a valid Bearer token, returns only *that user's* rows
- `POST /items` → validates the body, inserts, returns 201 with the created row
- Auth middleware: 401 for missing/invalid token, **403** for valid-but-not-authorised
- Correct status codes: 400 validation, 401, 403, 404, 500
- Postgres via raw SQL with **parameterised queries** (no ORM, no string interpolation)

**Acceptance test:**

```bash
# 1 no token -> 401
curl -s -o /dev/null -w '%{http_code}\n' localhost:3000/items            # 401
# 2 bad body -> 400
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3000/items \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'   # 400
# 3 happy path -> 201
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3000/items \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"name":"x"}'                                                    # 201
# 4 user A must NOT see user B's rows
# 5 SQL injection attempt must be stored as literal text, not executed
curl -s -X POST localhost:3000/items -H "Authorization: Bearer $TOKEN" \
     -H 'Content-Type: application/json' -d '{"name":"a'); DROP TABLE items;--"}'
```

**Pass = all five.** Test 4 is the one that matters most — it's the same isolation bug class
as a cross-tenant leak.

**Where people fail:** running out of time on setup. Practise the first 10 minutes (init,
deps, server listening) until it's muscle memory.

---

## Rung 4 — Reciprocal Rank Fusion from scratch

**Maps to:** CampusBrain claim · **Target: 20 min** · ~15 lines

Given two ranked lists of document IDs, fuse them:

```
RRF(d) = Σ over lists  1 / (k + rank(d))        rank is 1-based, k = 60 conventionally
```

```js
const assert = require('assert')
const semantic = ['a', 'b', 'c', 'd']
const keyword  = ['c', 'a', 'e']

const fused = rrf([semantic, keyword], 60)

assert.equal(fused[0], 'a', 'a is rank 1 and 2 -> highest fused score')
assert.ok(fused.includes('e'), 'documents in only one list still appear')
assert.equal(new Set(fused).size, fused.length, 'no duplicates')
// c (ranks 3,1) must outrank b (rank 2 only)
assert.ok(fused.indexOf('c') < fused.indexOf('b'), 'appearing in both lists wins')
console.log('rung 4 PASS')
```

**Then answer:** why RRF instead of normalising and adding the raw scores? What does `k` do
if you set it to 1, or to 1000?

---

## Rung 5 — Token-bucket rate limiter

**Maps to:** rate-limiting claim · **Target: 30 min**

`capacity` tokens, refilling at `refillPerSec`. Each request takes one token; empty bucket
rejects. Refill must be **time-based, not tick-based** (compute tokens from elapsed time —
no `setInterval`).

```js
const limiter = new TokenBucket({ capacity: 5, refillPerSec: 2 })
for (let i = 0; i < 5; i++) assert.equal(limiter.tryConsume(), true)
assert.equal(limiter.tryConsume(), false, 'bucket empty')
await sleep(1100)
assert.equal(limiter.tryConsume(), true, 'refilled ~2 tokens after 1s')
assert.equal(limiter.tryConsume(), true)
assert.equal(limiter.tryConsume(), false, 'only ~2 refilled, not full capacity')
// must never exceed capacity no matter how long it idles
await sleep(5000)
let n = 0; while (limiter.tryConsume()) n++
assert.equal(n, 5, 'caps at capacity')
console.log('rung 5 PASS')
```

**Then answer:** token bucket vs leaky bucket vs fixed window vs sliding window — when does
each fail? What breaks when you run this on three instances?

---

## Rung 6 — Test suite, cold

**Maps to:** testing claim · **Target: 45 min**

Write tests for your Rung 3 API **without looking at any test you've written before.**

Must cover: happy path per endpoint · 401 no token · 401 malformed token · 403 wrong user ·
400 validation · 404 missing resource · the cross-user isolation case · one boundary
(empty string, oversized payload, or wrong type).

**Acceptance:** every test passes, **and** each one fails for the right reason when you
deliberately break the corresponding code path. A test that passes against broken code is
worse than no test.

**Then answer:** what's still untested? Name it precisely — that's the skill Claim 6 in your
defense pack depends on.

---

## Completion

| Rung | Target | Done | Time taken | Where I stalled |
|---|---|---|---|---|
| 1 — Circuit breaker | 45m | ☐ | | |
| 2 — Job claim SQL | 45m | ☐ | | |
| 3 — REST API + auth | 90m | ☐ | | |
| 4 — RRF | 20m | ☐ | | |
| 5 — Token bucket | 30m | ☐ | | |
| 6 — Test suite | 45m | ☐ | | |

**Phase 2 exit gate: Rung 3 completed cold, all five acceptance checks passing, in 90
minutes, no AI.**

When you clear that, the coding screen stops being your biggest risk — and the answer in
`MOCK_QUESTION_BANK.md` to *"how much of this did you write yourself?"* becomes something you
can back up on a whiteboard.
