# MVP vs. Production: Where This Repository Sits

**Audience:** anyone assessing engineering maturity — managers, interviewers, the author. **Prerequisites:** [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md). **Reading time:** ~15 min.
**Related:** [FUTURE_SCALING.md](./FUTURE_SCALING.md) (what changes as usage grows) · [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md)

The single most useful thing this document does: it places this repository on a five-point spectrum, honestly, dimension by dimension, instead of a single "is it production ready?" verdict (which doesn't answer the right question — see the closing section).

## The five tiers

| Tier | What it means |
|---|---|
| **Typical CRUD project** | A tutorial-grade app: forms → database, no error handling beyond try/catch-and-log, no tests |
| **Typical student project** | Adds some structure (MVC, maybe an ORM), still no resilience thinking, "it works on my machine" |
| **Startup MVP** | Ships fast to validate a market; deliberately skips reliability work to move quickly, usually with a stated "fix later" list |
| **This repository** | Free-tier infrastructure, but production-grade *patterns* deliberately applied — see below |
| **Enterprise production** | Real infrastructure to match: multi-instance, managed queues, paid observability, 24/7 on-call |

## The comparison

| Dimension | CRUD project | Student project | Startup MVP | **This repository** | Enterprise production |
|---|---|---|---|---|---|
| **Architecture** | Single file, no layers | MVC, tight coupling | Monolith, some services split off under pressure | Monorepo, provider-abstraction seams, single deployable API process | Multi-service, independently deployable, service mesh |
| **Reliability** | None — first error crashes or corrupts | try/catch around obvious spots | "Mostly works," manual restarts | Retry+backoff+circuit-breaker at 2 layers (ASR, LLM), durable queue with crash/hang recovery | Multi-region failover, chaos engineering |
| **Observability** | `console.log` | Maybe a log file | Basic logs, no correlation | Structured JSON logs + correlation IDs (`AsyncLocalStorage`), liveness/readiness split | Full APM (Datadog/Honeycomb), distributed tracing, SLO dashboards |
| **Logging** | Ad-hoc prints | Ad-hoc prints | `[tag] message` strings | Structured, JSON-lines, correlation-ID-tagged | Centralized log pipeline, structured + sampled + retained per policy |
| **Retries** | None | None | Maybe one `try` with a manual re-click | Automatic, transient/permanent classified, exponential backoff, bounded | Same pattern + provider-level fallback + jittered backoff at scale |
| **Timeouts** | None (hangs forever) | None | Framework default (often none) | Explicit per-call timeout (`withTimeout`, `AbortSignal`) | Same + per-hop timeout budgets across a service mesh |
| **Circuit breakers** | Unknown concept | Unknown concept | Not built (no time) | Built, generic, reused across ASR and LLM providers | Same + shared/distributed breaker state (Redis) across instances |
| **State machines** | Implicit, unchecked status strings | Same | Same, "we'll add validation later" | Explicit, enforced, tested (`sessionStateMachine.ts`) — **caught a real compliance bug** | Same + often modeled in a workflow engine for cross-service steps |
| **Concurrency** | Unaware of the concept | Unaware | Race conditions accepted as "unlikely" | Compare-and-swap on every status/lock-token write; `CONCURRENCY=1` job runner is a deliberate, documented bound | Distributed locks, optimistic concurrency at scale, partitioned work queues |
| **Transactions** | Multi-step writes with no wrapping | Same | Same, "we haven't seen it break yet" | Single-database operations wrapped in Postgres functions (real ACID atomicity) | Same + saga pattern / distributed transactions across services |
| **Queues** | None — synchronous only | None | `setTimeout`, fire-and-forget | Durable Postgres-backed queue: retry, backoff, crash recovery, stuck-job reaper | Managed broker (SQS/Kafka), dead-letter queues, consumer groups |
| **Storage** | Direct DB blobs or local disk | Local disk | Direct cloud SDK calls, scattered | `StorageProvider` interface, one implementation, swap-ready | CDN-fronted, multi-region replicated object storage |
| **Testing** | None | Maybe one test file, never run | "We'll add tests after launch" | Unit tests on the riskiest new pure logic (circuit breaker, state machine, retry classification, config, rate-limit keying) — **honestly, no integration tests yet** | Unit + integration + contract + load + chaos testing, CI-gated |
| **Security** | Plaintext secrets, no auth checks | Basic auth, no ownership checks | Auth present, ownership checks inconsistent | JWT verified locally (JWKS), RLS defense-in-depth, ownership enforced in every route, rate limiting, consent audit trail, step-up re-auth for signoff | Same + WAF, pen-testing, SOC2/ISO audit, secrets manager with rotation |
| **Deployment** | Manual FTP/SSH | Manual | Push-to-deploy, no gate | CI (lint/typecheck/test/build) gates every merge; fail-fast config validation gates every boot | Blue/green or canary deploys, automated rollback, multi-region |
| **Operations** | None | None | "Ping me if it's down" | Manual backup script + on-demand GitHub Action, preflight script, health/readiness endpoints | 24/7 on-call, automated PITR backups, runbooks, incident postmortems |
| **Scalability** | Untested | Untested | "We'll deal with it if we get there" | Single-instance-correct patterns that don't *break* at >1 instance, just don't yet *coordinate* (see [SYSTEM_DESIGN.md §6](./SYSTEM_DESIGN.md)) | Horizontal autoscaling, load-balanced, multi-region |
| **Engineering judgement** | Not yet developed | Learning fundamentals | Deliberately deferred for speed — often undocumented as such | **Explicitly reasoned** — every simplification states why, whether it's reasonable, and how it evolves (this entire doc set) | Assumed baseline; judgment shows up in *which* enterprise tool, not *whether* to build resilience at all |

## The one distinction that matters most

A **startup MVP** and **this repository** can look similar from the outside (both run on cheap infrastructure, both are single-instance) — the difference is *why* and *whether it's disclosed*:

- An MVP skips retry logic because there's no time, and usually doesn't say so.
- This repository's job queue, circuit breakers, and state machine exist *specifically because* those failure modes were identified as real risks for a clinical-data product — and where something genuinely was simplified (in-memory rate limiter, no route-level integration tests, manual backups), it's stated explicitly, with the reasoning, in [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) and [TESTING_STRATEGY.md](./TESTING_STRATEGY.md).

**The honest answer to "is this production ready?"** is not a single yes/no — it's tier-by-tier, exactly like the table above. Safe to run for one doctor today; not safe to run for 10,000 doctors without the evolution steps in [FUTURE_SCALING.md](./FUTURE_SCALING.md). Both statements are true at once, and a reviewer who understands that distinction is the audience this whole documentation set is written for.

---
**Next:** [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) — the reasoning behind each specific choice in the table above.
