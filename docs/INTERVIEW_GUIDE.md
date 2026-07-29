# Interview Guide: Every Concept, Taught From Zero

**Audience:** you, preparing to defend this project — assume no prior knowledge of any concept below. **Prerequisites:** none (this is the teaching document; other docs assume you've read this or already know the material). **Reading time:** ~45 min, but meant to be studied, not skimmed.
**Related:** [INTERVIEW_QA_MASTER.md](./INTERVIEW_QA_MASTER.md) (drill questions once you've learned the concepts here) · [GLOSSARY.md](./GLOSSARY.md) (quick lookup) · every concept below links to the doc with full implementation detail

Each concept is taught in the same shape: **Plain-English definition → Why it exists (the failure it prevents) → How THIS repo implements it → The exact file/line → A question you should be able to answer unprompted.**

---

## Tier 1 — Beginner (if you're new to backend engineering)

### 1.1 What is a race condition?

**Definition:** two pieces of code both read some shared state, both decide what to do based on the value they read, and both write back — but between the read and the write, the *other* code also acted, so the final result is wrong in a way neither piece of code intended.

**Concrete example from this repo:** two requests both try to claim the same pending job from the queue at nearly the same instant. If each just did "read the job, then update it to `running`," both could succeed — the job would run twice.

**How this repo prevents it:** `claimNext()` in `apps/api/src/lib/jobs.ts` does the update **conditioned on the row still being `pending`** in the same database statement: `UPDATE processing_jobs SET status='running' ... WHERE id=? AND status='pending'`. If two requests race, the database itself guarantees only one `UPDATE` actually changes a row — the loser gets "0 rows affected" and knows it lost.

**Question you should be able to answer:** "Why is checking-then-updating in two separate steps wrong, and what makes the one-statement version safe?" *(Answer: between the check and the update, time passes — arbitrarily little, but nonzero — and another process can act in that gap. A single `UPDATE ... WHERE` is atomic at the database level; there is no gap.)*

→ Full detail: [ARCHITECTURE.md §8](./ARCHITECTURE.md), [PRODUCTION_ENGINEERING.md §3](./PRODUCTION_ENGINEERING.md)

### 1.2 What is idempotency?

**Definition:** an operation is idempotent if running it twice produces the same result as running it once — no duplicate side effects.

**Concrete example:** a "transcribe" job gets retried after a partial failure. Without an idempotency check, retrying would call the (expensive, paid, non-deterministic) ASR provider a second time and insert a second transcript row.

**How this repo does it:** `processTranscribe()` checks for an existing transcript *first* — if one exists, it skips straight to note generation instead of re-transcribing.

**Question:** "What's the cost of NOT being idempotent here, specifically?" *(Answer: wasted money on a duplicate paid ASR call, and a confusing duplicate-transcript row in the doctor's UI.)*

→ [ARCHITECTURE.md §13](./ARCHITECTURE.md)

### 1.3 What is a retry, and why isn't "just retry everything" correct?

**Definition:** re-attempting a failed operation, on the theory that the failure might have been temporary.

**Why blind retry is wrong:** if a call failed because the API key is invalid, retrying 100 times will fail 100 times — it wastes time and (for a paid API) money, and delays the point where a human finds out something needs fixing.

**How this repo does it right:** every provider (ASR, LLM) classifies its own errors as **transient** (worth retrying — a timeout, a 5xx, a rate limit) or **permanent** (never retry — bad credentials, malformed input). See `LLMTransientError`/`LLMPermanentError` in `packages/shared/src/llm/errors.ts`.

**Question:** "Give an example of an error that looks like it should always retry, but shouldn't." *(Answer: a 400 "context length exceeded" — retrying with the exact same oversized input will fail identically every time; the input itself needs to change, which a retry loop can't do.)*

→ [DESIGN_DECISIONS.md ADR-6](./DESIGN_DECISIONS.md)

### 1.4 What is a timeout, and why do network calls need one?

**Definition:** a maximum time you'll wait for an operation before giving up, even if it hasn't failed — just hasn't responded.

**Why it matters:** without a timeout, a hung network call (server not responding, not erroring) ties up resources forever — in this repo's case, a "running" job that never settles, blocking that job slot indefinitely.

**How this repo does it:** ASR providers pass `AbortSignal.timeout(ms)` directly to `fetch()`. Gemini's SDK doesn't support that, so `withTimeout()` (`packages/shared/src/resilience/withTimeout.ts`) races the call against a timer using `Promise.race`.

**Question:** "What's the difference between `AbortSignal.timeout` and the `Promise.race` approach, and why does it matter?" *(Answer: `AbortSignal` actually cancels the underlying request; `Promise.race` just stops *waiting* for it — the real call may still complete in the background, its result simply discarded. A real cost, accepted because the SDK gives no better option.)*

→ [DESIGN_DECISIONS.md ADR-7](./DESIGN_DECISIONS.md)

---

## Tier 2 — Intermediate

### 2.1 What is a circuit breaker?

**Definition:** a state machine (closed → open → half-open) that stops calling a failing dependency after enough consecutive failures, instead of retrying every single request against something that's clearly down.

**Why retry alone isn't enough:** if 50 requests are queued and the dependency is genuinely down, retry-with-backoff means all 50 independently discover the outage, each paying the full retry latency. A circuit breaker makes the *first* few discover it, then everyone else fails instantly until a recovery probe succeeds.

**How this repo does it:** `packages/shared/src/resilience/circuitBreaker.ts` — `closed` (normal), `open` (failing fast, no calls attempted), `half_open` (one probe allowed after a cooldown). Wraps `LLMProvider.generateStructured()`.

**Question:** "Why does a single failed probe in `half_open` immediately re-open the breaker, rather than counting it toward the normal failure threshold?" *(Answer: `half_open` exists specifically to test "is it back?" — one bad answer to that specific question is strong evidence it isn't, regardless of the general threshold, which is a slower/more-tolerant knob for the steady state.)*

→ [PRODUCTION_ENGINEERING.md §1](./PRODUCTION_ENGINEERING.md), [DESIGN_DECISIONS.md ADR-5](./DESIGN_DECISIONS.md)

### 2.2 What is optimistic locking (vs. pessimistic locking)?

**Definition:** *optimistic* — don't lock anything; instead, tag each row with a version, and when writing, require the version to still match what you last read. If it doesn't, someone else wrote first — reject, don't overwrite. *Pessimistic* — actually acquire an exclusive lock before editing, blocking anyone else from touching the row until you release it.

**Why optimistic was chosen here:** conflicts (two tabs editing the same note) are rare. Pessimistic locking would add real complexity (lock acquisition, timeout, deadlock handling) to guard against a rare event — a bad trade. Optimistic locking's "cost" (a 409 the user has to reload past) only actually happens when there IS a real conflict.

**How this repo does it:** `clinical_notes.updated_at`, bumped by a DB trigger. Client sends back `expected_updated_at`; server's `UPDATE ... WHERE updated_at = $expected` — zero rows matched means someone else won the race.

**Question:** "What would go wrong if the version token were generated by the *client's* clock instead of the database's?" *(Answer: client clocks can be skewed or wrong relative to each other and to the server — a database-generated timestamp is authoritative and consistent regardless of client clock drift.)*

→ [PRODUCTION_ENGINEERING.md §5](./PRODUCTION_ENGINEERING.md), [DESIGN_DECISIONS.md ADR-9](./DESIGN_DECISIONS.md)

### 2.3 What is a state machine, and why enforce it explicitly?

**Definition:** a system where an entity (here, a session) can only be in one of a fixed set of states, and only certain transitions between states are legal.

**Why "implicit" state machines are dangerous:** if any code path can set `status` to any string, nothing stops an illegal transition — and this repo found a real one: a signed-off (`final`) session could be `abandoned`, with no error, because no code checked the current status before that specific write.

**How this repo does it:** `packages/shared/src/sessionStateMachine.ts` — an explicit `ALLOWED_TRANSITIONS` table, checked before every status write.

**Question:** "Why are `final` and `abandoned` given ZERO outgoing transitions, rather than just excluding the specific illegal ones found?" *(Answer: enumerating a small allow-list — "nothing" — is safer than enumerating a large deny-list of everything that shouldn't be allowed; a deny-list has to be complete to be safe, an allow-list of "none" can't have a gap.)*

→ [ARCHITECTURE.md §11](./ARCHITECTURE.md), [DESIGN_DECISIONS.md ADR-8](./DESIGN_DECISIONS.md)

### 2.4 What is a durable job queue, and why not just `setTimeout`?

**Definition:** a system for running work asynchronously that survives the process crashing or restarting — the work is recorded somewhere durable (here, a Postgres table) *before* it's attempted, so it can be picked up again if the attempt is interrupted.

**Why `setTimeout` fails:** it only exists in the process's memory. If the process restarts (a deploy, a crash, a free-tier idle spin-down), any in-flight `setTimeout` callback is simply gone — no error, no record, the work never happened and nothing says so.

**How this repo does it:** `processing_jobs` table — a job is `INSERT`ed (durable) before any work starts; a `claimNext()`/`settle()` cycle tracks status, retries, and backoff; `recoverOrphaned()` resets crash-orphaned jobs at boot; `reapStuckJobs()` catches jobs hung in a still-alive process.

**Question:** "Why are there TWO separate recovery mechanisms (`recoverOrphaned` and `reapStuckJobs`) instead of one?" *(Answer: they catch different failure modes — a crashed/restarted process (caught only at the next boot) vs. a hung call inside a process that's still running and never restarts (which `recoverOrphaned` would never see, since it only runs once at boot).)*

→ [ARCHITECTURE.md §8](./ARCHITECTURE.md), [PRODUCTION_ENGINEERING.md §3](./PRODUCTION_ENGINEERING.md)

---

## Tier 3 — Advanced

### 3.1 What is the provider abstraction pattern, and when is it worth the cost?

**Definition:** define an interface for "a thing your code needs" (storage, an LLM, a cache), and depend on the interface, not a specific vendor's SDK — so a vendor can be swapped by writing a new class, not editing every call site.

**The trap this repo explicitly avoids:** abstracting *everything* "just in case" is premature — this repo deliberately did NOT wrap the Postgres client itself in a `DatabaseProvider`, because there's no plausible second database vendor in this product's roadmap. The pattern is applied only where a second implementation is plausible (ASR vendors — the PRD explicitly calls for a bake-off), where the current choice is likely to change (Storage → possibly S3 later), or where it solves a real current problem (Cache).

**Question:** "You have a `LLMProvider` interface with exactly one implementation. Isn't that YAGNI (You Aren't Gonna Need It)?" *(Strong answer: the interface cost here is small — one abstract class, a handful of methods — and it's already paying for itself independent of ever adding a second vendor: it's what let `LLMProvider` centralize retry/timeout/circuit-breaking in ONE place instead of re-implementing that logic inline in `processor.ts`. The abstraction earns its keep on resilience alone, vendor-swapping is a bonus, not the only justification.)*

→ [DESIGN_DECISIONS.md ADR-15](./DESIGN_DECISIONS.md)

### 3.2 What is the difference between liveness and readiness, and why does it matter which one your health check hits?

**Definition:** *liveness* — "is this process alive and should it be restarted if not?" *Readiness* — "is this process currently able to serve real requests?" A process can be alive but not ready (e.g., its database is unreachable).

**The trap this repo avoided:** making the ONE health-check endpoint dependency-aware seems like an improvement, but if that endpoint is what your host uses to decide "should I kill and restart this process," a transient dependency blip (Supabase hiccups for 2 seconds) would cause an UNNECESSARY restart of a perfectly healthy process — turning a 2-second blip into a full cold-start.

**How this repo does it:** `/health` stays cheap and unconditional (what Render's `healthCheckPath` hits). `/ready` (new) actually checks Supabase — for a human, or a future load balancer.

**Question:** "If you added a second Render instance behind a load balancer tomorrow, which endpoint would the load balancer need to start using, and why not the other one?" *(Answer: `/ready` — the load balancer needs to know "can THIS instance serve traffic right now," which is exactly what readiness answers; `/health`/liveness answers a different question the load balancer doesn't need to ask.)*

→ [DESIGN_DECISIONS.md ADR-13](./DESIGN_DECISIONS.md)

### 3.3 What is a correlation ID, and how does `AsyncLocalStorage` propagate it without passing it everywhere?

**Definition:** a unique identifier attached to one request, included in every log line that request produces (including in code called deep inside the request, and in a background job the request kicked off), so all of them are findable by grepping one ID.

**The naive approach's problem:** passing `correlationId` as a parameter through every function call that might log something is correct but invasive — it changes the signature of nearly every function.

**How `AsyncLocalStorage` solves it:** it's a Node.js primitive that creates a context that automatically propagates through the *entire async call chain* kicked off inside a `.run()` call — including `await`s, `.then()`s, and callbacks — without threading a parameter through any of it. `logger.ts` reads the current context; `requestContext.ts` sets it once, at the top of the middleware chain.

**Question:** "What's a scenario where `AsyncLocalStorage`'s context WOULDN'T automatically propagate?" *(Honest answer: raw callback-based async code not wrapped in a Promise — e.g., a bare Node `EventEmitter` callback registered outside the `.run()` call's continuation — can lose the context. This codebase's actual async patterns (async/await, Promises throughout) don't hit this, but it's a real, known limitation worth naming if asked.)*

→ [DESIGN_DECISIONS.md ADR-11](./DESIGN_DECISIONS.md)

---

## Tier 4 — Staff-level (systems thinking, tradeoffs, judgment)

### 4.1 How do you decide what NOT to build?

This is the single most Staff-level question this project can be used to answer well. The pattern used throughout: **name the specific problem a piece of infrastructure would solve, and check if this system actually has that problem, at its actual current scale (not a hypothetical future one).**

Worked examples from this repo:
- Kafka solves multi-consumer fan-out and very high throughput. This system has one consumer (the job runner) and ~17 sessions total, measured. Not needed.
- Kubernetes solves orchestrating many instances/services. This system has one process. Not needed.
- A distributed transaction / saga pattern solves atomicity *across* databases. This system has one database — a single Postgres function already gives full ACID atomicity, for free. Not needed.

**The Staff-level skill isn't "know these are overkill"** — it's being able to say *precisely why*, tied to a specific, checkable fact about the current system (one process, one database, measured load), not a vague "we're not big enough yet."

### 4.2 How do you know when a "temporary" simplification needs to be revisited?

Every simplification in this codebase has a **named trigger**, not a vague "later":
- In-memory cache/rate-limiter/circuit-breaker → trigger is "a second instance is added" (a concrete, checkable event), not "if we get popular."
- Postgres-backed queue → trigger is "a measured claim-throughput ceiling," not "if it feels slow."
- Manual backup script → trigger is "before any real clinical pilot with paying customers" (stated in [SECURITY.md](./SECURITY.md)).

**Question:** "How would you actually know when you'd hit the Postgres queue's throughput ceiling?" *(Strong answer: measure `claimNext()` latency and job-arrival rate in production; the ceiling is empirical, not theoretical — you'd see queue depth growing faster than jobs drain, which is instrumentable today even without hitting it yet.)*

### 4.3 How do you defend a decision you'd make differently today?

Two real, disclosed examples in this repo:
- Only 2 of ~15 write endpoints have zod request validation — not because the rest don't need it, but because validating them wasn't the highest-value use of the time spent, and doing all of them in one pass risked touching already-correct, already-battle-tested ad-hoc checks for no new bug caught.
- No route-level integration tests exist anywhere — a real gap, not deferred because it's low-value, but because it's a genuinely larger lift (a test HTTP harness + a database test double) than the rest of this pass, and rushing it would produce shallow tests that pass regardless of correctness — worse than honestly naming the gap.

**The Staff-level answer pattern:** "Here's what I'd do differently with more time, here's why I didn't do it now, and here's what it would take" — not defensiveness, not false completeness.

---

## Self-check: can you explain each of these out loud, in under 60 seconds, without notes?

- [ ] Why a compare-and-swap `UPDATE` prevents the double-claim race (§1.1)
- [ ] Why the transcribe job checks for an existing transcript before re-running (§1.2)
- [ ] Why an error being 4xx doesn't automatically mean "don't retry" (§1.3, the 429 exception)
- [ ] Why `Promise.race` for a timeout doesn't actually cancel the underlying call (§1.4)
- [ ] Why a failed half-open probe re-opens the circuit immediately (§2.1)
- [ ] Why the lock token comes from the database, not the client (§2.2)
- [ ] Why `final` has zero outgoing transitions instead of a curated deny-list (§2.3)
- [ ] Why there are two separate job-recovery mechanisms, not one (§2.4)
- [ ] Why `LLMProvider` earns its keep even with one implementation (§3.1)
- [ ] Why `/health` must stay dependency-**un**aware (§3.2)
- [ ] A real limitation of `AsyncLocalStorage` (§3.3)
- [ ] Why Kafka/K8s/Redis Cluster are absent, in terms of THIS system's actual measured scale (§4.1)

If any box is hard to check, re-read that section — then go drill it in [INTERVIEW_QA_MASTER.md](./INTERVIEW_QA_MASTER.md).

---
**Next:** [INTERVIEW_QA_MASTER.md](./INTERVIEW_QA_MASTER.md) for structured Q&A drilling, or [MANAGER_PRESENTATION.md](./MANAGER_PRESENTATION.md) for the non-technical framing of the same material.
