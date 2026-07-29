# Future Scaling: 1 User → 1,000,000 Users

**Audience:** engineers, interviewers. **Prerequisites:** [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md). **Reading time:** ~15 min.
**Related:** [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) · [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md)

**Ground rule carried through every tier below:** no Kubernetes, no Kafka, no Redis Cluster, no multi-region — until a tier's own numbers actually demand it, and each is named explicitly, not assumed.

| Users (doctors) | Sessions/day (~25/doctor) | What breaks first | What changes | What does NOT change |
|---|---|---|---|---|
| **1** | ~25 | Nothing — this is today | Nothing | Everything |
| **10** | ~250 | Nothing yet — `CONCURRENCY=1` still drains a queue this size within seconds | Maybe raise `CONCURRENCY` to 2–3 if job latency is noticeable | Single instance, in-memory cache/breaker/limiter (still correct for one process) |
| **100** | ~2,500 | Job queue depth starts to matter; single Render instance is a single point of failure worth worrying about | Move to a paid Render tier (no cold starts, more RAM); raise `CONCURRENCY` further; start real uptime monitoring | Still Postgres-backed queue — no measured throughput ceiling hit yet |
| **1,000** | ~25,000 | Single instance becomes a real availability risk; in-memory rate limiter/cache/breaker no longer coordinate across... wait, still one instance at this tier if vertically scaled — but plan the next tier now | Add a **second instance** (the queue's compare-and-swap claim already supports this safely); move rate limiter + cache to Redis (a single Redis, not a cluster); move circuit-breaker state to the same Redis | The core resilience *patterns* (retry, breaker, state machine) — only their *storage* becomes shared |
| **10,000** | ~250,000 | Postgres claim/settle contention becomes measurable; a single ASR/LLM vendor's rate limits become a real ceiling | Consider a managed queue (SQS) IF Postgres claim throughput is the measured bottleneck (not before); add a second LLM/ASR provider with fallback (the `LLMProvider`/`ASRProvider` abstractions already support this — write a second class); horizontal autoscaling of the API instance | Still single-region (no user complaint about latency crossing regions yet) |
| **100,000** | ~2,500,000 | Single-region latency for geographically distant users; DB read load on a single Postgres primary | Read replicas; CDN in front of static assets/audio delivery; multi-region ONLY if user geography actually demands it (not by default) | The application-layer patterns (state machine, optimistic locking, provider abstractions) — these don't change, only their infrastructure backing does |
| **1,000,000** | ~25,000,000 | This is now enterprise scale — everything in [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md)'s "Enterprise production" column applies | Full multi-region, managed broker, distributed tracing/APM, dedicated on-call, likely a rewrite of some data-access patterns for read/write splitting | The *engineering judgment* demonstrated throughout this codebase — knowing what problem each piece of infrastructure solves — is the actual skill that scales, not any specific line of code |

## The pattern across every tier

Notice what's in the "does NOT change" column at every tier: the actual **correctness patterns** — the state machine, optimistic locking, transient/permanent error classification, provider abstractions — remain correct and unchanged all the way to 1,000,000 users. What changes, tier by tier, is purely **where shared state lives** (in-process → single Redis → distributed) and **how many instances run**. This is exactly the intended design property from [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md): build correctness once, scale the infrastructure underneath it later, without rewriting the logic on top.

---
**Next:** [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) for the dimension-by-dimension comparison this table summarizes.
