# Learning Journey

**Audience:** anyone wanting the real timeline, not a polished narrative. **Prerequisites:** none. **Reading time:** ~10 min.
**Related:** [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) (the `[REAL]`-tagged entries) · [MANAGER_PRESENTATION.md §6](./MANAGER_PRESENTATION.md)

## Timeline (engineering maturity, in order)

1. **Feature-complete MVP** — recording, transcription, SOAP generation, sign-off, patient directory. Architecture at this point: BullMQ + Redis worker (`apps/worker`), Railway deployment.
2. **Free-tier migration** — moved off Redis/BullMQ entirely to a Postgres-backed in-process job queue, moved hosting to Render (API) + Vercel (web), specifically to reach $0/month. `apps/worker` left behind, empty, uncleaned (a real, later-discovered documentation debt).
3. **Feature expansion** — follow-up reminders, allergy/prescription safety checks, basic analytics, note templates. Each new feature reused existing patterns (the same ownership-check style, the same batching style for N+1 avoidance) rather than inventing new ones per feature.
4. **A latency bug slipped in and was found** — `processTranscribe()` regressed to downloading+base64-encoding full audio instead of using a signed URL. Found by reading code against a specific question ("does this still respect the memory-bounding design"), not by a test. Fixed same session.
5. **A full production-readiness audit** — the first systematic pass asking "is this actually ready for real use," across reliability, security, performance, data consistency, observability, deployment. Produced a prioritized (Critical/High/Medium/Low) findings list — this is the pivot point from "feature-building" to "engineering-hardening" mode.
6. **The engineering-hardening pass** — this is where most of what's in [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) was built: `LLMProvider` + circuit breaker, the session state machine (which found the abandon-a-signed-off-session bug), optimistic locking, transactional cascade delete, fail-fast config validation (which found the `ASR_PROVIDER=mock`-in-prod risk), structured logging + correlation IDs, health/readiness split, API versioning, rate-limit fixes (which found the IPv6 bypass via its own test), and — for the first time — a real test suite in `apps/api`.
7. **A second, harder review** — asked directly "is this production ready," which produced an honest, tiered answer (not yes/no) and surfaced the landing page's fabricated hospital partnerships, fake testimonials, and false ISO 27001 claim. Fixed by deletion and replacement with true, verifiable claims.
8. **This documentation set** — turning the accumulated engineering reasoning into a navigable, cross-referenced knowledge base (`docs/`), rather than leaving it scattered across conversation history and code comments.

## What changed about HOW problems were found, over that timeline

| Stage | How bugs were found |
|---|---|
| Early (1–3) | Manual testing, "does the feature work" |
| Middle (4) | Reading code against a specific non-functional question |
| Later (5, 7) | Structured, systematic review against a checklist (production-readiness dimensions) |
| Hardening (6) | **Building the safety mechanism itself surfaced the bug** — the state machine, config validator, and rate-limit test each found a real issue as a byproduct of being built correctly, not from a separate bug-hunting pass |

**The generalizable lesson:** the highest-yield bug-finding technique in this project's own history wasn't "look harder for bugs" — it was "build the correctness mechanism (state machine, validator, test) completely and rigorously, and let it surface what it surfaces." This is a repeatable claim, not a one-off anecdote — it happened three separate times in stage 6 alone.

## What this project is NOT claiming

- Not claiming a large team or a long calendar-time timeline — this is honestly a compressed, intensive engineering pass, not a multi-year production history.
- Not claiming the failures listed above and in [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) represent incidents that harmed real users — the real ones found (the base64 regression, the state-machine gap, the mock-provider risk, the IPv6 vector, the fabricated content) were all caught **before** causing real-world harm, during deliberate review passes. That's the intended reading: rigor applied proactively, not an incident postmortem.

---
**Next:** [FUTURE_SCALING.md](./FUTURE_SCALING.md) for where this goes from here.
