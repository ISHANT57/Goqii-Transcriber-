# Testing Strategy

**Audience:** engineers, reviewers asking "what's actually tested here." **Prerequisites:** [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md). **Reading time:** ~12 min.
**Related:** every doc that says "see TESTING_STRATEGY.md" for a gap — this is the canonical answer, not repeated at each call site.

## 1. Philosophy: test the riskiest new logic, not for coverage-percentage

This repo does not chase a coverage number. The rule actually followed: **when adding a non-trivial piece of pure logic (a branch, a state transition, a retry/classification decision, a security-relevant function), leave one test that fails if the logic breaks.** This is deliberately narrower than "test everything" — it means real, high-value gaps exist and are named below, rather than papered over with shallow tests that would pass regardless of correctness.

## 2. What's tested today

| Package | Test runner | Files | What they cover |
|---|---|---|---|
| `packages/shared` | vitest | `eval/wer.test.ts`, `schemas/soap.test.ts`, `signoff.test.ts`, `asr/providers/sarvamShared.test.ts` (pre-existing) | WER/CER metrics, Zod schema shape, sign-off validation rule, a shared ASR-provider helper |
| `packages/shared` | vitest | `resilience/circuitBreaker.test.ts` (new) | Closed→open on threshold, fails fast without calling the function once open, half-open recovery, half-open re-opening on a failed probe |
| `packages/shared` | vitest | `sessionStateMachine.test.ts` (new) | The happy path, manual-retry re-entry, **`final`/`abandoned` as terminal (the exact bug this module was built to catch)**, rejecting same-state transitions, rejecting skipped steps |
| `packages/shared` | vitest | `llm/LLMProvider.test.ts` (new) | Success-first-try, permanent-error-no-retry, transient-retries-then-succeeds, exhausted-retries-rejects, circuit opens after N whole-call failures |
| `packages/shared` | vitest | `cache/CacheProvider.test.ts` (new) | TTL expiry, miss, explicit delete |
| `apps/api` | vitest (newly set up — **zero test infrastructure existed here before this pass**) | `lib/config.test.ts` (new) | Valid-env defaults, missing/malformed required vars, unknown `ASR_PROVIDER`, per-provider missing-key cross-check (including a provider needing two keys) |
| `apps/api` | vitest | `middleware/rateLimit.test.ts` (new) | JWT-sub-based keying, IP fallback (no header / malformed token / no `sub` claim), and the explicit security-boundary note that this is bucketing, not authentication |
| `apps/web` | — | **none** | See §4 |

## 3. A real lesson from writing these tests: fake timers vs. real timers

`LLMProvider.test.ts` originally used `vi.useFakeTimers()` + `vi.advanceTimersByTimeAsync()` to simulate retry backoff without waiting in real time. This produced **flaky "unhandled rejection" warnings** that failed the test run (`vitest run` exited 1) despite every individual assertion passing — a subtle interaction between `Promise.race` (used inside `withTimeout()`) and fake-timer-driven microtask ordering.

**The fix, not a workaround:** made `LLMProvider`'s retry/backoff/timeout/circuit thresholds **constructor-injectable**, defaulting to the production constants. Tests now pass a config with millisecond-scale delays and use **real** timers — the retry loop genuinely runs, just fast. This is a legitimate case where production code changed *for* testability (dependency injection instead of hardcoded module constants), not a compromise.

**Why this belongs in this document specifically:** it's a concrete, repo-specific instance of a general lesson ("don't fight your test framework's fake-timer edge cases — make the code injectable instead") that's far more memorable with the real story than as generic advice.

## 4. What's NOT tested — the honest, named gaps

| Gap | Why it matters | What it would take to close |
|---|---|---|
| **No route-level integration tests anywhere** (`apps/api`, `apps/web`) | The entire HTTP surface — auth, ownership checks, the actual request/response contract — is untested by automation | `supertest` (or similar) + a Postgres test double (e.g., a disposable Supabase local instance, or a mocked Supabase client) |
| Job queue claim/settle logic (`jobs.ts`) | The compare-and-swap correctness was verified by **code review during the audit**, not by an automated test | A test harness simulating concurrent `claimNext()` calls against a real or fake Postgres |
| `ASRProvider`'s retry/backoff (unlike `LLMProvider`, which does have tests) | Same *pattern*, but no test file exists for the ASR side specifically | Mirror `LLMProvider.test.ts`'s approach with a scripted fake ASR provider |
| Optimistic-lock conflict path (`PATCH /note` 409) | Verified by manual/code review, not automated | An integration test creating a conflicting `updated_at` and asserting `409` |
| Transactional cascade delete rollback behavior | Can't be verified without actually forcing a mid-transaction failure against a real Postgres | A test against a real (not mocked) test database |
| Any frontend component (`apps/web`) | Zero test files | React Testing Library / Playwright component tests |

**This table is itself part of the engineering discipline being demonstrated**: naming what isn't tested, with why and what it would take, is more valuable to a reviewer than silence — silence reads as "didn't think about it"; a named gap reads as "thought about it, prioritized honestly."

## 5. CI gating

```mermaid
flowchart LR
    Push[Push / PR to main] --> Lint[pnpm lint]
    Lint --> TC[pnpm typecheck]
    TC --> Test[pnpm test]
    Test --> Build[pnpm build]
    Build -->|all green| Merge[Safe to merge/deploy]
```

`.github/workflows/ci.yml` — `turbo run` fans each step out across all 3 workspaces. **Caveat, disclosed:** `apps/api`'s `lint` script is still `echo no-lint` (a stub, not real linting) — the CI "Lint" step passes trivially for that workspace. `apps/web` has real ESLint via `next lint`. `packages/shared` also stubs lint.

## 6. How to add a test (the pattern this repo actually follows)

1. Identify: is this pure logic (no I/O)? → unit test it directly, real timers unless there's a specific reason not to (see §3).
2. Does it need a fake/scripted dependency (like `ScriptedProvider` in `LLMProvider.test.ts`)? Write the smallest fake that exercises the real code path — not a mock framework, just a class implementing the interface with a scripted response sequence.
3. Run `pnpm --filter <package> test` (or `vitest run` inside the package) before committing — don't rely on CI to discover a broken test.
4. If the logic requires real I/O (a route, a DB call) — this repo currently has no pattern for that (see §4). Don't fake coverage with a shallow mock that would pass regardless of correctness; name the gap instead, the way this document does.

---
**Next:** [FUTURE_SCALING.md](./FUTURE_SCALING.md), or back to [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) for the patterns these tests actually verify.
