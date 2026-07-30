# Production Engineering

**Audience:** engineers, reviewers evaluating engineering judgment. **Prerequisites:** [ARCHITECTURE.md](./ARCHITECTURE.md). **Reading time:** ~35 min.
**Related:** [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) (the *why choose this over that* companion — read together, not duplicated here) · [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) (what each pattern below actually prevents, dramatized) · [TESTING_STRATEGY.md](./TESTING_STRATEGY.md)

This is the canonical, most detailed record of every production-engineering pattern implemented in this repository — superseding the shorter version that previously lived at the repo root (`PRODUCTION_ENGINEERING.md`, now a pointer to this file). Every entry follows the same ten-field structure so any pattern can be defended the same way in an interview or a design review.

**The stance throughout:** build the same architecture a real production system would use; implement it with tools that cost nothing; keep every interface swappable for enterprise infrastructure later, without touching business logic. See [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) for how this compares to a typical MVP, and [FUTURE_SCALING.md](./FUTURE_SCALING.md) for when each free-tier choice below would actually need to change.

---

## 1. LLM resilience: `LLMProvider` + circuit breaker + retry/backoff/timeout

| Field | Detail |
|---|---|
| **Problem** | `apps/api` called Gemini through one hardcoded function with no retry, no timeout, no transient/permanent error distinction. |
| **Failure scenario** | A transient Gemini 503 during a traffic burst. Before the fix: `processGenerateNote`'s catch marked the session `note_failed` and never re-threw in a retryable way — a doctor had to notice and manually click Retry for a 2-second blip. |
| **Business impact** | Doctors abandon a tool that requires babysitting every AI call. A note stuck at "failed" during a busy OPD session is a workflow-breaking interruption, not a minor bug. |
| **Implementation** | `packages/shared/src/llm/{LLMProvider,errors}.ts` (abstract class, `LLMTransientError`/`LLMPermanentError`) + `apps/api/src/lib/geminiProvider.ts` (`GeminiLLMProvider`, classifies raw SDK errors). Timeout via `withTimeout()` (`Promise.race`, since the `@google/genai` SDK has no reliable `AbortSignal` hook). Circuit breaker wraps the whole retry attempt. |
| **Tradeoffs** | Retry adds latency to the failure path (up to ~9s of backoff before giving up on one call) in exchange for not needing a human. Circuit breaker trades a short window of "fails fast even though it might have recovered" for protecting a struggling dependency from pile-on load. |
| **Alternatives considered** | (a) No retry, just alert — rejected, defeats the purpose of an automated pipeline. (b) Retry without a circuit breaker — rejected, would let every queued job independently re-discover a real outage, multiplying load on a struggling Gemini endpoint. (c) A generic HTTP retry library — rejected in favor of mirroring the already-correct `ASRProvider` pattern for consistency. |
| **Why chosen** | Matches a pattern already proven correct in this codebase (`ASRProvider`). Minimal new concepts to review. |
| **Testing** | `packages/shared/src/llm/LLMProvider.test.ts` — a scripted fake provider verifies: success-first-try, permanent-error-no-retry, transient-error-retries-then-succeeds, exhausted-retries-rejects, and the circuit opening after `LLM_CIRCUIT_FAILURE_THRESHOLD` whole calls. Uses real timers with millisecond delays (constructor-injectable), not fake timers — see [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) for why. |
| **Operational impact** | Structured log lines (`logger.warn`/`error`) at every retry and circuit state change; correlation ID ties them to the originating request. |
| **Future scaling** | Add a second `LLMProvider` implementation (Anthropic/OpenAI) with a fallback wrapper trying provider B when A's breaker is open. Move breaker state to Redis once >1 instance runs (see [FUTURE_SCALING.md](./FUTURE_SCALING.md)). |

## 2. ASR resilience (pre-existing, verified during this pass)

| Field | Detail |
|---|---|
| **Problem** | Same class of problem as #1, but for speech-to-text — 7 swappable vendor integrations, wildly different failure modes. |
| **Failure scenario** | An ASR vendor's gateway returns a 502 at ~30s (documented behavior of the GOQii Vertex provider specifically). |
| **Business impact** | Transcription is the product's core differentiator (PRD: Indian-language accuracy is "the single hardest technical problem"); it cannot be fragile. |
| **Implementation** | `packages/shared/src/asr/ASRProvider.ts` — abstract `transcribe()` wraps each subclass's `doTranscribe()` with 2 retries, 5s/10s backoff, on `ASRTransientError` only. `ASRPermanentError` (bad audio, auth failure) never retries. |
| **Tradeoffs** | Same shape as #1 — latency-for-resilience tradeoff, accepted because the alternative (silent transcription failure) is worse. |
| **Alternatives** | None seriously considered — this predates the current engineering pass and was verified correct, not built new. |
| **Why chosen** | It was already right; became the template `LLMProvider` copied. |
| **Testing** | No dedicated test file for `ASRProvider` itself found during the audit — a real gap, not claimed to be covered. See [TESTING_STRATEGY.md](./TESTING_STRATEGY.md). |
| **Operational impact** | `providerName` stamped on every result for observability of which vendor actually served a given transcription. |
| **Future scaling** | A/B testing two ASR vendors simultaneously (bake-off) is structurally easy — swap `createASRProvider()`'s env-driven selection for a percentage split. |

## 3. Durable job queue + `QueueProvider` + worker recovery

| Field | Detail |
|---|---|
| **Problem** | Async work (transcribe, generate note, generate summary) needs to survive process restarts and retry transient failures, without a second service (worker + broker) to run. |
| **Failure scenario** | Render's free tier can restart an instance at any time (deploy, OOM, idle spin-down). A `setTimeout`-based fire-and-forget job in flight at that moment is silently lost — a consultation the doctor thinks is "processing" simply never finishes, with no error shown. |
| **Business impact** | Silent data loss on a clinical record is the worst possible failure mode for this product — worse than a visible error. |
| **Implementation** | `processing_jobs` table ([migration 0015](../supabase/migrations/0015_processing_jobs.sql)); `apps/api/src/lib/jobs.ts` — `claimNext()` (compare-and-swap claim), `settle()` (backoff on failure, `forceSessionFailureFromCurrentStatus()` on exhaustion), `recoverOrphaned()` (boot-time), `reapStuckJobs()` (10s-interval lease sweep). `QueueProvider` interface in `packages/shared/src/queue/QueueProvider.ts`; `queue.ts` depends on the interface, not `jobs.ts` internals. |
| **Tradeoffs** | A dedicated broker (SQS, BullMQ+Redis) has higher throughput ceilings and built-in visibility-timeout semantics; a Postgres table requires hand-rolling claim/settle/lease logic. Accepted the extra code for zero extra infrastructure. |
| **Alternatives** | BullMQ+Redis — this is literally what the codebase used *before* this session's predecessor migration (see `apps/worker`, now empty, and the stale `README.md`); moved away from specifically to drop a paid/managed Redis dependency on the free tier. Also considered: no queue at all (direct in-request processing) — rejected, ties up the HTTP response for the full ASR+LLM latency. |
| **Why chosen** | Zero new infrastructure; Postgres was already paid for (free tier) and running. |
| **Testing** | No dedicated `jobs.ts` unit test — claim/settle logic is verified by code reading + the audit (compare-and-swap correctness confirmed), not automated. Real gap, see [TESTING_STRATEGY.md](./TESTING_STRATEGY.md). |
| **Operational impact** | Every settle/reap event is a structured log line; a stuck job leaves a visible warning even before a human investigates. |
| **Future scaling** | The claim/settle pattern is already safe for >1 instance (the `.eq("status", "pending")` update is a real compare-and-swap) — adding a second Render instance would work *today* without a queue rewrite. A broker becomes worth it only past a measured Postgres claim-throughput ceiling. |

## 4. Explicit session state machine

| Field | Detail |
|---|---|
| **Problem** | `sessions.status` transitions were bare string-literal `.update()` calls with no shared source of truth for which transitions are legal — despite `db/types.ts`'s own comment referencing "the PRD §7.3 state machine" that was designed but never enforced. |
| **Failure scenario (real, found during this pass, not hypothetical)** | `PATCH /sessions/:id` (abandon) had **no precondition on current status** — a session already digitally signed off (`final`, with an IT Act 2000 §5 re-authentication attestation) could be marked "abandoned." |
| **Business impact** | A finalized, legally-attributable clinical record silently becoming "abandoned" is a compliance and integrity failure, not a UX bug. |
| **Implementation** | `packages/shared/src/sessionStateMachine.ts` — `ALLOWED_TRANSITIONS` table, `canTransitionSession()`/`assertSessionTransition()`. Wired into `processor.ts`'s `setStatus`/`setFailure` (read-current, validate, compare-and-swap write) and `sessions.ts`'s abandon endpoint. |
| **Tradeoffs** | An extra read-before-write on every status change (two round-trips instead of one) — accepted because status changes are infrequent per session (a handful over its lifetime), not a hot path. |
| **Alternatives** | A DB-level `CHECK` constraint or trigger enforcing transitions — would push the same logic into SQL, harder to unit-test and to give a good error message from. A full workflow engine (Temporal, Step Functions) — rejected as solving a different problem (orchestrating steps across independently-deployed services), which this isn't. |
| **Why chosen** | Pure TypeScript, unit-testable, one source of truth shared by both the processor and the routes. |
| **Testing** | `packages/shared/src/sessionStateMachine.test.ts` — 8 tests, explicitly including "treats `final` as terminal — the bug this module was built to catch." |
| **Operational impact** | An illegal transition now throws a typed, loggable `InvalidSessionTransitionError` instead of silently succeeding. |
| **Future scaling** | Unchanged at any scale — this is a correctness pattern, not a throughput one. |

## 5. Optimistic locking

| Field | Detail |
|---|---|
| **Problem** | Two concerns, one mechanism: (a) status writes racing a concurrent job/request, (b) note edits from two browser tabs silently clobbering each other (autosave every 30s, no version check). |
| **Failure scenario** | A doctor has the review page open in two tabs (common — dictation review in one, Rx tab in another); tab A's edit is silently overwritten by tab B's next autosave, with no warning. |
| **Business impact** | Silently losing a doctor's edits to a clinical note is a trust-destroying bug, and potentially a patient-safety one if the lost edit was a corrected dosage. |
| **Implementation** | `clinical_notes.updated_at`, bumped by a DB trigger on every `UPDATE` ([migration 0017](../supabase/migrations/0017_notes_optimistic_locking.sql)). Client echoes back `expected_updated_at`; server's `UPDATE ... WHERE updated_at = $expected` — zero rows matched → `409 Conflict`. Same pattern (read-current, compare-and-swap write) reused for session status transitions (#4). |
| **Tradeoffs** | Optimistic (not pessimistic/locking) concurrency means a real conflict surfaces as "reload and redo one save," not a seamless merge — acceptable because conflicts are rare at this usage pattern (occasional two-tab editing, not simultaneous multi-user collaborative editing). |
| **Alternatives** | Pessimistic locks (row-level `SELECT ... FOR UPDATE` held across a user's edit session) — rejected, adds real complexity (lock acquisition, timeout, deadlock handling) to solve a problem that's rare here. Operational Transform / CRDT (Google-Docs-style live merge) — rejected as solving a problem (simultaneous collaborative editing) this product doesn't have. |
| **Why chosen** | Simplest mechanism that correctly detects the actual failure mode (rare, sequential conflicts), no new infrastructure. |
| **Testing** | Covered by code path review during this pass; no dedicated automated test for the 409 path — see [TESTING_STRATEGY.md](./TESTING_STRATEGY.md). |
| **Operational impact** | `ReviewEditor.tsx` shows a clear "changed elsewhere — reload" toast and stops autosaving against a stale token (rather than retrying the same conflict every 30s). |
| **Future scaling** | Scales fine as-is; would only be replaced by pessimistic locks or CRDTs if the product added real-time multi-user collaborative editing, a different feature entirely. |

## 6. Transactional cascade delete

| Field | Detail |
|---|---|
| **Problem** | Deleting a session issued 5+ separate Supabase REST calls (one `DELETE` per child table), no transaction wrapping any of them. |
| **Failure scenario** | A network blip between deleting `clinical_notes` and `transcripts` leaves orphaned partial state — a session record that's half-deleted, neither fully gone nor fully intact. |
| **Business impact** | Partial deletion under DPDP erasure obligations is worse than no deletion — it can't be verified as complete, and it corrupts referential integrity for any remaining rows. |
| **Implementation** | `delete_session_cascade(uuid, uuid, text)` / `erase_session_audio(uuid, uuid, text)` / `delete_patient_cascade(uuid, uuid, text)` Postgres functions ([migration 0018](../supabase/migrations/0018_transactional_deletes.sql), extended by [migration 0019](../supabase/migrations/0019_deletion_audit_and_lockdown.sql)) — a single plpgsql function body is one implicit transaction. `apps/api/src/lib/deletion.ts` calls them via `supabase.rpc()`, storage cleanup running *after* (best-effort) so a storage failure never leaves orphaned DB rows. Patient deletion was originally a per-session loop of separate transactions plus a raw `DELETE` on `patients` from the API — 0019 folded that into `delete_patient_cascade` so a whole patient's data is one atomic unit, same as a session. |
| **Audit trail** | 0019 also adds `deletion_log` — append-only (DB trigger blocks UPDATE/DELETE, same pattern as `consent_log` from 0009), written inside the same transaction as the cascade delete itself. Answers "prove this was erased, when, and by whom" — a real gap until this migration, since `consent_log` only ever proved consent was *given*, never that data was later *deleted*. |
| **Defense in depth** | 0019 also `REVOKE`s direct `DELETE` on `sessions`/`patients`/`clinical_notes`/`transcripts`/`audio_chunks` from `service_role` and makes the three functions `SECURITY DEFINER`, so the API's own Postgres role can no longer bypass the cascade+audit path even via a rushed direct `.delete()` call — the functions still work because they run with their owner's privileges regardless of the caller's grants. `prescriptions` and `visit_summaries` keep normal `DELETE` grants because both have legitimate non-cascade delete call sites (replacing a note's prescriptions on edit; clearing a stale visit summary before regenerating one). |
| **Tradeoffs** | Business logic now partially lives in SQL (the function body) rather than entirely in TypeScript — a real cost to "one place to read the logic," accepted because atomicity requires it. |
| **Alternatives** | A distributed-transaction/saga pattern — rejected as solving a problem (data spread across independently-owned databases) that doesn't exist here; there's one database. Application-level manual rollback (try/catch + compensating deletes) — rejected, strictly worse than a real transaction and more code. |
| **Why chosen** | Correct, minimal, uses exactly the tool already available (Postgres functions), no new infrastructure. |
| **Testing** | Verified by manual review of the migration + call sites; no automated integration test exercises the actual rollback behavior (would require a DB test double) — see [TESTING_STRATEGY.md](./TESTING_STRATEGY.md). |
| **Operational impact** | A failed cascade now surfaces as one clear `HttpError(500, ...)` instead of a partially-successful sequence of individually-logged failures. The analytics cache (`apps/api/src/routes/analytics.ts`) is invalidated immediately after any session/patient delete, so a deleted session can no longer appear in analytics for up to the 60s TTL. |
| **Future scaling** | Unchanged — this is correct at any scale as long as there's one database; only relevant to revisit if session data ever spans multiple independently-owned databases. **If self-service doctor-account deletion is ever built**, it must reuse this same audit-logged, `SECURITY DEFINER`, single-transaction pattern (a new `delete_doctor_cascade` function + `deletion_log` entries) rather than a fresh ad-hoc implementation. **If an asynchronous/streaming analytics pipeline is ever added** (e.g. events shipped to a warehouse independent of the request path), it must consume `deletion_log` as a deletion-propagation signal — the current in-process cache invalidation only covers the synchronous in-memory cache and would not reach a separate downstream pipeline. |

## 7. Provider abstractions: `StorageProvider`, `CacheProvider`, `NotificationProvider`

| Field | Detail |
|---|---|
| **Problem** | Direct `supabase.storage.from(bucket)` calls scattered across 3 files; `GET /api/analytics` recomputing full aggregations on every request; a permanently-failed job having no alerting path at all. |
| **Failure scenario** | (Storage) a future move to S3 would require a grep-and-replace across `processor.ts`, `sessions.ts`, `deletion.ts`. (Cache) a doctor with years of history refreshing the analytics dashboard repeatedly pays full recompute cost every time. (Notification) a permanently-failed transcription job leaves the doctor with only a stale "processing" spinner until they happen to check back. |
| **Business impact** | Low urgency individually — these are "keep the door open cheaply" patterns, honestly scoped as such (see below), not fixes for an active production incident. |
| **Implementation** | `packages/shared/src/{storage,cache,notifications}/*.ts` (interfaces) + `apps/api/src/lib/storageProvider.ts` (`SupabaseStorageProvider`) / `analytics.ts` (`InMemoryCacheProvider`, 60s TTL) / `jobs.ts` (`ConsoleNotificationProvider`, wired into the permanent-failure branch of `settle()`). |
| **Tradeoffs** | `StorageProvider` and `NotificationProvider` have exactly one real implementation each today — the abstraction cost (an extra interface + indirection) has no current payoff beyond "cheap insurance." Honest framing, not oversold. |
| **Alternatives** | Do nothing (keep direct calls) — reasonable for `StorageProvider`/`NotificationProvider` given today's actual need; chosen to build them anyway since the marginal cost was small and the pattern is genuinely useful once a second implementation exists. |
| **Why chosen** | `CacheProvider` solves a real, current problem (analytics recompute cost); `StorageProvider`/`NotificationProvider` are lower-value but consistent with the "provider abstraction" pattern used throughout, and cheap. |
| **Testing** | `packages/shared/src/cache/CacheProvider.test.ts` — TTL expiry, delete, miss. No tests for `StorageProvider`/`NotificationProvider` (thin wrappers, lower risk). |
| **Operational impact** | Analytics cache means a doctor's dashboard can be up to 60s stale — an acceptable tradeoff, disclosed here rather than silently assumed. |
| **Future scaling** | `CacheProvider` → Redis/Upstash once >1 instance (each would otherwise cache independently — a graceful, not incorrect, degradation). `NotificationProvider` → Twilio/SendGrid/WhatsApp Business API when there's an actual need to page a doctor. |

## 8. Fail-fast configuration validation

| Field | Detail |
|---|---|
| **Problem** | Missing `SUPABASE_URL`/`KEY` only logged a `console.warn` (the old code's own comment claimed "fail fast at boot" while not exiting); `GEMINI_API_KEY` was checked lazily on the *first real LLM call*. |
| **Failure scenario** | A fresh deploy with a typo'd env var passes `/health`, accepts traffic, and fails per-request in production — the worst possible time to discover it. **Concrete, specific instance:** `render.yaml`'s blueprint default is `ASR_PROVIDER=mock` — a forgotten override serves deterministic **fake transcripts** to real doctors with zero error. |
| **Business impact** | Silently fabricated clinical transcripts served to real doctors is a patient-safety-adjacent failure, not a mere inconvenience. |
| **Implementation** | `apps/api/src/lib/config.ts` — a zod schema validates every env var at the very top of `index.ts`; `process.exit(1)` with a clear per-variable message on failure. Provider-specific keys cross-checked against the selected `ASR_PROVIDER`. A loud (non-fatal — mock is legitimate for local dev) warning fires if `ASR_PROVIDER=mock` and `process.env.RENDER` looks set. |
| **Tradeoffs** | None significant — this is close to a pure win: a few extra milliseconds at boot in exchange for catching an entire class of misconfiguration before it can affect traffic. |
| **Alternatives** | A config *service* with rotation/central secrets — rejected as solving a fleet-of-services problem this single-process app doesn't have. |
| **Why chosen** | zod was already a dependency; the pattern (schema + exit) is the complete, right-sized solution for one process reading its own env once at boot. |
| **Testing** | `apps/api/src/lib/config.test.ts` — 9 tests: minimal-valid-env, missing/malformed required vars, unknown `ASR_PROVIDER`, per-provider missing-key detection (including a provider needing *two* keys). |
| **Operational impact** | A misconfigured deploy now fails the Render deploy visibly instead of starting "successfully." |
| **Future scaling** | Unchanged in principle; would gain a central secrets manager only if this became one of many services needing coordinated rotation. |

## 9. Observability: structured logging, correlation IDs, health/readiness

| Field | Detail |
|---|---|
| **Problem** | 25+ raw `console.log`/`console.error` calls with ad-hoc `[tag]` prefixes, no way to correlate one request's (or its background job's) log lines; `/health` returned `{ok:true}` unconditionally regardless of actual dependency health. |
| **Failure scenario** | A doctor reports "my note generation failed" — without a correlation ID, finding the relevant lines means grepping by approximate timestamp. Without a readiness check, Render keeps routing traffic to an instance fully cut off from Supabase. |
| **Business impact** | Slow incident diagnosis directly extends downtime; routing traffic to a broken instance extends a partial outage into a full one. |
| **Implementation** | `apps/api/src/lib/logger.ts` (`AsyncLocalStorage`-propagated correlation ID, JSON-line output) + `apps/api/src/middleware/requestContext.ts` (mints/reuses `x-correlation-id`). `processor.ts`'s `log`/`logError` and `jobs.ts`'s console calls route through it. `GET /health` (liveness, unconditional — used by Render's restart decision) split from new `GET /ready` (checks Supabase reachability — for a human or future load balancer). |
| **Tradeoffs** | JSON lines are less human-skimmable in a raw terminal than the old `[tag]` prefixes — accepted because they're machine-queryable, which matters more once there's any log volume. |
| **Alternatives** | A full logging library (pino/winston) — deferred, not rejected; the hand-rolled logger's shape (`logger.info(msg, meta)`) is designed to be a drop-in swap later without touching call sites. An APM (Sentry/Datadog) — same: deferred, not built, honestly disclosed as a gap. |
| **Why chosen** | Zero new dependencies (native `crypto.randomUUID()` + `AsyncLocalStorage`, both Node built-ins), matches Render's stdout-only free-tier logging reality. |
| **Testing** | Not unit-tested directly (logging output isn't typically unit-tested); correctness verified by code review and manual log inspection. |
| **Operational impact** | Every log line is now `grep`-able by correlation ID; `/ready` gives a genuine dependency-health signal distinct from "is the process alive." |
| **Future scaling** | Swap `logger`'s internals for pino + an OpenTelemetry exporter to a real APM — every call site (`logger.info(msg, meta)`) stays identical. |

## 10. API design: versioning + request validation

| Field | Detail |
|---|---|
| **Problem** | No API version seam at all; zod (already a dependency, used internally for LLM output validation) was never used to validate *incoming* request bodies. |
| **Failure scenario** | A future breaking response-shape change would have no migration path — every deployed web-app build would break simultaneously. Malformed request bodies were caught by scattered, inconsistent ad-hoc `if (typeof x !== ...)` checks. |
| **Business impact** | Low urgency today (one first-party client, `apps/web`) — this is preparing the seam before it's urgently needed, not fixing an active problem. |
| **Implementation** | Every router mounted at both `/api` (compatibility alias) and `/api/v1` (canonical) in `index.ts`. `apps/api/src/middleware/validate.ts` (`validateBody(schema)`) applied to `POST /sessions` (consent gate expressed IN the schema) and `PATCH /sessions/:id/note` (optimistic-lock token required in the schema). |
| **Tradeoffs** | Only 2 of ~15 write endpoints have zod validation — the rest keep their existing (already-correct) ad-hoc checks. A deliberate, disclosed partial application, not an oversight. |
| **Alternatives** | Versioning via a request header instead of a URL prefix — rejected, URL-prefix versioning is simpler to test (`curl` directly) and more visible in logs/routing. |
| **Why chosen** | Lowest-risk way to establish the seam (zero behavior change for existing clients) and demonstrate the validation pattern where it matters most (the two highest-traffic write paths). |
| **Testing** | Covered incidentally by the routes' own existing test coverage gaps (none) — see [TESTING_STRATEGY.md](./TESTING_STRATEGY.md); the zod schemas themselves are simple enough to be low-risk. |
| **Operational impact** | Invalid request bodies now return a structured `400` with a list of exactly which field failed, instead of a possibly-confusing downstream error. |
| **Future scaling** | Migrate `apps/web`'s API client from `/api` to `/api/v1` (mechanical, low-risk follow-up); extend zod validation to remaining endpoints as they're touched. |

## 11. Rate limiting

| Field | Detail |
|---|---|
| **Problem** | One global limiter keyed by `req.ip` (express-rate-limit's default) — the code's own original comment acknowledged "multiple doctors can share one clinic NAT IP," meaning the 600 req/min budget was shared across an entire clinic, and applied identically to a 4-second status poll and to an endpoint triggering a billed Gemini/ASR call. |
| **Failure scenario** | (a) Doctors behind one router throttling each other on a limit meant for one user. (b) A client hammering `finalise-audio`/`retry`/`signoff` at the same budget as a cheap read, running up real API-provider cost with no separate ceiling. |
| **Business impact** | (a) is a false-positive availability bug for legitimate users; (b) is a direct, uncapped cost-exposure risk. |
| **Implementation** | `apps/api/src/middleware/rateLimit.ts` — `doctorOrIpKey()` decodes the JWT's `sub` claim *without verifying its signature* (bucketing only; `requireAuth` still authenticates separately) to key by likely identity, falling back to IP. A separate `aiLimiter` (20/min) applies to the four AI-triggering routes; `apiLimiter` (600/min) covers everything else. |
| **Tradeoffs** | An unverified JWT decode for keying is a deliberate, disclosed non-security use — it must never be mistaken for authentication. |
| **Alternatives** | Per-doctor limiting requiring auth to run *before* the limiter (reordering middleware) — rejected as a bigger, riskier restructure for the same outcome the JWT-peek achieves safely. |
| **Why chosen** | Achieves per-identity bucketing without reordering the middleware chain. |
| **Testing** | `apps/api/src/middleware/rateLimit.test.ts` — 6 tests. **Caught a real bug while writing them:** `express-rate-limit` v8 flags naive `req.ip` usage in a custom `keyGenerator` as an IPv6 bypass vector (cycling insignificant address bits to dodge the limit) — fixed with the library's own `ipKeyGenerator` helper. |
| **Operational impact** | AI-triggering routes now have a visibly separate, tighter budget in any rate-limit-exceeded logs. |
| **Future scaling** | express-rate-limit's default store is in-memory (correct for one instance); multiple instances need the library's Redis store so limits are enforced fleet-wide. |

---

## Cross-cutting summary table

| Pattern | Layer | New in this pass? | Test coverage | Scaling trigger |
|---|---|---|---|---|
| LLM retry/backoff/circuit-breaker | AI | ✅ new | ✅ 5 tests | 2nd LLM vendor fallback |
| ASR retry/backoff | AI | Pre-existing, verified | ⚠️ none found | Vendor bake-off |
| Durable job queue | Queue | Pre-existing + reaper added | ⚠️ none | Postgres claim throughput ceiling |
| Session state machine | Data integrity | ✅ new | ✅ 8 tests | N/A — correctness pattern |
| Optimistic locking | Data integrity | ✅ new | ⚠️ none automated | N/A |
| Transactional delete | Data integrity | ✅ new | ⚠️ none automated | N/A — until multi-DB |
| Storage/Cache/Notification providers | Abstraction | ✅ new | ✅ Cache only | 2nd implementation of each |
| Fail-fast config | Startup | ✅ new | ✅ 9 tests | Secrets manager (fleet) |
| Structured logging + correlation IDs | Observability | ✅ new | N/A (not unit-testable) | pino + APM |
| Health/readiness split | Observability | ✅ new | N/A | Load-balancer readiness gating |
| API versioning + validation | API design | ✅ new | ⚠️ partial | Full client migration to v1 |
| Rate limiting (per-doctor + AI tier) | Security/cost | ✅ new | ✅ 6 tests | Redis-backed store (fleet) |

**Honest gaps, stated plainly (see [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) for the full testing-gap discussion):** the job queue, ASR provider, optimistic-lock conflict path, and transactional-delete rollback all lack automated tests — each would need either a Postgres test double or a real integration-test harness (`supertest` + a test database), which is a genuinely larger lift deliberately not rushed into this pass.

## What's deliberately NOT built, and why

| Not built | Why |
|---|---|
| Kubernetes | One process, one Render instance — nothing to orchestrate. |
| Kafka | The queue's actual requirements (durability, retry, per-session ordering) are fully met by a Postgres table at this scale. |
| Redis Cluster | No Redis at all yet — plain Redis (not a cluster) is the first step if a second instance is ever added. |
| Multi-region | Single-region matches a single-country user base with no latency complaint driving it. |
| A config/secrets service | One process, one env read at boot — a zod schema + exit is the complete solution. |

---
**Next:** [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) for the alternatives-comparison view of each pattern above, or [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) for the failure-mode-first view.
