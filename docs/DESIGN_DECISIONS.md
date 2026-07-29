# Design Decisions

**Audience:** anyone asking "why this and not that." **Prerequisites:** [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) (this doc doesn't re-explain *what* each pattern does — only *why it was chosen over the alternatives*). **Reading time:** ~20 min.
**Related:** [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) · [FUTURE_SCALING.md](./FUTURE_SCALING.md) (when a decision below would flip)

Each entry is a lightweight ADR (Architecture Decision Record): Context → Decision → Alternatives (compared, not just listed) → Consequences → Enterprise evolution trigger.

---

### ADR-1: Why a `QueueProvider` interface (and Postgres, not Redis/SQS, behind it)

- **Context:** async work (transcribe, generate note, generate summary) must survive process restarts and retry transient failures, on a $0/month budget.
- **Decision:** one interface (`enqueue(type, sessionId, payload)`), one implementation (`postgresQueueProvider` in `jobs.ts`), backed by a `processing_jobs` table.
- **Alternatives compared:**

  | Option | Durability | New infra | Fits this app's scale |
  |---|---|---|---|
  | `setTimeout` fire-and-forget (original) | ❌ lost on restart | none | No — the actual bug this replaced |
  | BullMQ + Redis (what this repo used *before*) | ✅ | Redis (paid past free-tier limits) | Over-provisioned for current load |
  | **Postgres table (chosen)** | ✅ | none — already have Postgres | ✅ |
  | AWS SQS | ✅ | AWS account, IAM, cost | Over-provisioned |
- **Consequences:** hand-rolled claim/settle/lease logic (more code to review than "just call BullMQ") in exchange for zero new infrastructure. The compare-and-swap claim (`UPDATE ... WHERE status='pending'`) happens to already be safe for >1 instance — a benefit not originally required but validated during the production-readiness audit.
- **Enterprise evolution trigger:** a *measured* Postgres claim-throughput ceiling (not "we might scale someday") — see [FUTURE_SCALING.md](./FUTURE_SCALING.md).

### ADR-2: Why an `LLMProvider` abstraction (mirroring `ASRProvider` exactly)

- **Context:** Gemini was called through one hardcoded function with no retry/timeout/circuit-breaker, while the ASR side already had all three, correctly.
- **Decision:** build `LLMProvider` as a structural mirror of the already-proven `ASRProvider` — same transient/permanent error split, same retry/backoff shape, same circuit-breaker wrap.
- **Alternatives compared:**

  | Option | Consistency with existing code | Effort |
  |---|---|---|
  | Patch the existing function with ad-hoc retry | Low — a one-off pattern to learn | Low |
  | **Mirror `ASRProvider`'s abstract-class pattern (chosen)** | High — one mental model for both AI integrations | Medium |
  | Pull in a generic retry library (e.g. `p-retry`) | Medium — solves retry, not the transient/permanent classification or circuit breaking | Low, but incomplete |
- **Consequences:** a reviewer who understands `ASRProvider` understands `LLMProvider` for free. The cost is a small amount of duplication between the two abstract classes (both have their own `withTimeout`+retry+breaker wiring) rather than one shared generic base — judged acceptable because forcing a shared abstract base across two genuinely different call shapes (`transcribe(url, opts)` vs `generateStructured(opts)`) would add generic-type complexity for a two-user benefit.
- **Enterprise evolution trigger:** a second LLM vendor (Anthropic/OpenAI) — write a second `LLMProvider` subclass, add a fallback wrapper.

### ADR-3: Why a `CacheProvider` (and why in-memory, not Redis, today)

- **Context:** `GET /api/analytics` recomputes three full aggregations over a doctor's entire history on every request.
- **Decision:** a 4-method interface (`get`/`set`/`delete`), one implementation (`InMemoryCacheProvider`, a `Map` with TTL), 60s TTL on the analytics response.
- **Alternatives compared:**

  | Option | Correct for 1 instance | Correct for >1 instance | New infra |
  |---|---|---|---|
  | No cache | ✅ (just slower) | ✅ | none |
  | **In-memory `Map` (chosen)** | ✅ | ⚠️ each instance caches independently (redundant work, not wrong results) | none |
  | Redis/Upstash | ✅ | ✅ | a paid/managed service |
- **Consequences:** this is explicitly *not* a simplified stand-in for "real" caching — for exactly one process, a `Map` with TTL **is** the correct solution, not a corner cut. It stops being sufficient only past one instance.
- **Enterprise evolution trigger:** a second Render instance.

### ADR-4: Why a `StorageProvider` interface with only one implementation

- **Context:** `supabase.storage.from(bucket)` calls were scattered directly across `processor.ts`, `sessions.ts`, `deletion.ts`.
- **Decision:** wrap them in a 4-method interface (`upload`/`download`/`remove`/`getSignedUrl`), one implementation (`SupabaseStorageProvider`).
- **Alternatives compared:** leave the direct calls (lower abstraction cost, but a future storage migration — e.g. to S3 — becomes a grep-and-replace across 3 files) vs. build the interface now (small cost today, and storage is judged the piece of infrastructure *most* likely to actually change in a real deployment).
- **Consequences:** honestly disclosed as "keeping the door open cheaply," not solving a problem that exists yet — there's no second implementation planned.
- **Enterprise evolution trigger:** an actual decision to move off Supabase Storage (e.g., cost, or needing a CDN in front of audio).

### ADR-5: Why circuit breakers (generic, shared, not ad-hoc per provider)

- **Context:** retry alone means every queued job independently re-discovers a real outage, multiplying load on an already-struggling dependency.
- **Decision:** one generic `CircuitBreaker` class (closed/open/half-open), reused by `LLMProvider` (and structurally available to `ASRProvider`, though not yet wired there — see [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) for what's actually wired vs. available).
- **Alternatives compared:** a library (e.g. `opossum`) vs. hand-rolled — hand-rolled chosen because the actual requirement (3 states, a failure threshold, a reset timeout) is genuinely small, and a hand-rolled version is fully readable/testable in one file rather than a dependency with its own surface area to learn.
- **Consequences:** in-process state — correct for exactly one process; the fair cost is per-instance breakers not agreeing once there's more than one.
- **Enterprise evolution trigger:** >1 instance calling the same upstream → shared breaker state (Redis).

### ADR-6: Why retries are classified (transient vs. permanent), not blanket

- **Context:** a naive "retry everything N times" would waste 3 attempts retrying a 401 (bad credentials) that will never succeed, delaying the doctor-visible failure state for no benefit.
- **Decision:** every provider error is thrown as either a `*TransientError` (retry) or `*PermanentError` (fail immediately) — enforced by the type system, not a runtime string check.
- **Alternatives compared:** HTTP-status-code-based blanket rules (retry all 5xx, fail all 4xx) — close to what's actually implemented, but with explicit exceptions (429 rate-limit is a 4xx yet transient; a 400 matching a context-length message is permanent) that a blanket rule would get wrong.
- **Consequences:** each provider's `classifyError`/`doTranscribe` implementation carries the judgment calls (see `geminiProvider.ts`, `goqiivertex.ts`) — more code per provider, but correctness that a blanket rule can't achieve.
- **Enterprise evolution trigger:** none — this pattern doesn't change with scale, only with adding new providers (each needs its own classification).

### ADR-7: Why timeouts are enforced generically (`withTimeout`/`Promise.race`), not per-SDK

- **Context:** the `@google/genai` SDK exposes no reliable `AbortSignal` hook, unlike the ASR providers' plain `fetch()` calls (which pass `AbortSignal.timeout(...)` directly).
- **Decision:** a generic `withTimeout(promise, ms, onTimeout)` helper using `Promise.race`, usable regardless of whether the underlying call supports cancellation.
- **Alternatives compared:** wait for the SDK to add abort support (not controllable) vs. `Promise.race` (works today, at the cost of not actually cancelling the underlying in-flight call — it just stops *waiting* for it).
- **Consequences:** a timed-out Gemini call may still complete in the background after this app has moved on — wasted work, not a correctness bug (the result is simply discarded).
- **Enterprise evolution trigger:** none directly; would revisit only if wasted background API calls became a measurable cost concern.

### ADR-8: Why an explicit session state machine (not implicit status strings)

- **Context:** `sessions.status` transitions were unchecked string literals; a real bug (session abandonment with no status precondition) was found by building this.
- **Decision:** a pure-function transition table (`ALLOWED_TRANSITIONS`), checked before every write.
- **Alternatives compared:** a DB `CHECK` constraint/trigger (pushes the same logic into SQL — harder to unit test, worse error messages) vs. a full workflow engine like Temporal (solves cross-service orchestration, a problem this single-process app doesn't have) vs. **a plain TypeScript pure function (chosen)**.
- **Consequences:** an extra read-before-write on every status change — two round-trips instead of one, judged acceptable since status changes are infrequent per session.
- **Enterprise evolution trigger:** if session processing ever spans independently-deployed services, revisit as a real workflow/orchestration problem.

### ADR-9: Why optimistic locking (not pessimistic locks, not CRDTs)

- **Context:** concurrent note edits (two tabs) needed *some* conflict handling; conflicts are rare, not constant.
- **Decision:** a `updated_at` version token, client echoes it back, server conditions the write on it matching.
- **Alternatives compared:** pessimistic locks (`SELECT ... FOR UPDATE` held across an editing session) — real complexity (acquisition, timeout, deadlock) for a rare-conflict workload; CRDTs/OT (Google-Docs-style live merge) — solves simultaneous collaborative editing, a feature this product doesn't have.
- **Consequences:** a real conflict surfaces as "reload and redo one save," not a seamless merge — an acceptable UX cost given how rarely it should actually fire.
- **Enterprise evolution trigger:** the product adding real-time multi-user collaborative note editing (a different feature, not a scaling trigger).

### ADR-10: Why transactional cascade delete via Postgres functions (not app-level orchestration)

- **Context:** 5+ separate `DELETE` calls with no transaction wrapping risked partial deletion on a mid-sequence failure.
- **Decision:** `delete_session_cascade(uuid)` / `erase_session_audio(uuid)` — plpgsql functions, each one implicit transaction.
- **Alternatives compared:** application-level try/catch with manual compensating deletes (strictly worse than a real transaction, more code, still not atomic) vs. a distributed-transaction/saga pattern (solves multi-database atomicity, a problem that doesn't exist with one database) vs. **a single Postgres function (chosen)**.
- **Consequences:** some business logic now lives in SQL rather than entirely in TypeScript — a real, disclosed cost to "one place to read the logic."
- **Enterprise evolution trigger:** session data ever spanning multiple independently-owned databases (not anticipated).

### ADR-11: Why correlation IDs via `AsyncLocalStorage` (not manual threading or a header-only convention)

- **Context:** one request's log lines (across middleware, route handler, and any background job it kicked off) needed a shared identifier with zero call-site plumbing.
- **Decision:** `AsyncLocalStorage.run(correlationId, next)` at the top of the middleware chain; `logger.*` reads it automatically.
- **Alternatives compared:** passing a `correlationId` parameter through every function call (correct, but a large, invasive diff touching every function signature) vs. **`AsyncLocalStorage` (chosen)** — zero signature changes, works across the whole async chain automatically.
- **Consequences:** a small, well-known Node gotcha — `AsyncLocalStorage` context can be lost across certain non-standard async patterns (raw callbacks not wrapped in a Promise) — not hit in this codebase's actual call patterns, but worth knowing.
- **Enterprise evolution trigger:** none — this is the same mechanism a real OpenTelemetry SDK uses internally.

### ADR-12: Why structured (JSON-line) logging over the existing `[tag]` console prefixes

- **Context:** free-tier hosting (Render) gives stdout capture and nothing else — no APM.
- **Decision:** every log call emits one JSON object (`timestamp`, `level`, `message`, `correlationId`, `...meta`).
- **Alternatives compared:** a full library (pino/winston) now vs. a hand-rolled shim now with the *same call-site shape* a real library would have (chosen) — deferring the library choice without deferring the discipline of structured logging.
- **Consequences:** less human-skimmable in a raw terminal than the old prefixes; fully machine-queryable, which matters more as log volume grows.
- **Enterprise evolution trigger:** any real log volume or the addition of an APM — swap `logger.ts`'s internals only.

### ADR-13: Why a separate `/ready` endpoint (not making `/health` dependency-aware)

- **Context:** `/health` returning `{ok:true}` unconditionally meant Render couldn't tell "process alive" from "process actually able to serve requests" — but making `/health` itself dependency-aware would risk Render restart-looping a healthy process during a transient Supabase blip.
- **Decision:** keep `/health` cheap and unconditional (liveness — "should this process be killed and restarted"); add `/ready` (readiness — "should traffic be sent here right now"), which actually checks Supabase.
- **Alternatives compared:** one endpoint doing both jobs (simpler, but conflates two different consumers' questions) vs. **two endpoints (chosen)**, matching the standard Kubernetes liveness/readiness distinction even though this app doesn't run on Kubernetes — the distinction is useful independent of the orchestrator.
- **Consequences:** `/ready` currently has no consumer (single instance, no load balancer) — built ahead of need, cheaply, because the distinction itself prevents a real misconfiguration (wiring Render's health check to a dependency-aware endpoint).
- **Enterprise evolution trigger:** a load balancer in front of >1 instance would start actually calling `/ready`.

### ADR-14: Why zod request validation on 2 endpoints, not all of them

- **Context:** zod was already a dependency (validating LLM tool-call output); nothing validated *incoming* request bodies with it.
- **Decision:** apply `validateBody(schema)` to the two highest-traffic write paths (`POST /sessions`, `PATCH /note`) — not a blanket sweep.
- **Alternatives compared:** validate everything now (higher risk of touching 13 other already-correct, already-tested-by-usage endpoints in one pass) vs. **validate the two highest-value endpoints, leave the rest as a disclosed follow-up (chosen)**.
- **Consequences:** inconsistent validation coverage today — an honest, stated gap, not an oversight.
- **Enterprise evolution trigger:** none needed — this is a mechanical follow-up whenever the remaining endpoints are next touched.

### ADR-15: Why "provider abstraction" as the repeated pattern, applied selectively

- **Context:** across ADR-1 through ADR-4, the same shape recurs: interface + one implementation. Applying it *everywhere* (e.g., wrapping the Supabase Postgres client itself in a `DatabaseProvider`) would be premature abstraction with zero payoff.
- **Decision:** apply the pattern only where at least one of these is true: (a) a second implementation is plausible in this product's near future (ASR vendors — explicitly, per the PRD, a bake-off is expected), or (b) the current implementation is genuinely likely to change (Storage → S3), or (c) it solves a real current problem (Cache).
- **Where it was deliberately NOT applied:** the Postgres client itself (`supabase` singleton) — no plausible second database vendor in this product's roadmap; abstracting it would be pure speculation.
- **Consequences:** a consistent, teachable pattern across the codebase, without becoming a rule applied mechanically everywhere.
- **Enterprise evolution trigger:** N/A — this is a judgment call re-applied fresh each time a new integration point appears.

---
**Next:** [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) — what happens when these decisions are put under real failure conditions.
