# System Design Workbook — Roadmap Phase 5

**Your unfair advantage:** most candidates at your level recite blog posts. You have designed,
shipped and operated real systems. So this workbook starts with *yours* — where you can
defend every decision because you made it — and only then moves to the classics.

**Prerequisite:** Backend Fundamentals §§4.1–4.3. Designing distributed systems before you
understand indexes and transactions produces confident nonsense, which is worse than saying
"I don't know."

**How to use:** one design per week. **Out loud, timed, 45 minutes, with a real timer.**
Score against the rubric. Log in `REP_LOG.md`.

---

## The framework (use it every time, in this order)

| Step | Minutes | What you do |
|---|---|---|
| 1. **Requirements** | 5 | Functional + non-functional. **Ask questions.** Don't assume |
| 2. **Scale estimate** | 5 | Users, QPS, storage, read/write ratio. Numbers, not adjectives |
| 3. **API sketch** | 5 | The 3-5 endpoints that matter. Shapes the whole design |
| 4. **Data model** | 5 | Tables/entities, keys, access patterns, indexes |
| 5. **High-level design** | 10 | Boxes and arrows. Client → LB → service → store |
| 6. **Deep dive** | 10 | Interviewer picks one. Be ready for the queue/storage/consistency piece |
| 7. **Bottlenecks & failure** | 5 | What breaks first, how you'd know, what you'd do |

**The two things candidates skip and interviewers grade hardest:** step 2 (real numbers) and
step 7 (failure modes). Never skip either. If you run short, compress step 5.

### Back-of-envelope numbers worth memorising
- 1 day ≈ **86,400 s** (~10⁵). 1M/day ≈ **12 QPS**. 1M/hour ≈ 280 QPS
- Peak ≈ **2–3×** average
- Reads usually **100:1** over writes for consumer apps
- 1 KB × 1M rows = **1 GB**
- Memory read ~100 ns · SSD ~100 µs · network round trip in a datacentre ~500 µs ·
  cross-continent ~150 ms
- One Postgres box handles **thousands** of simple QPS. Say this — it stops you
  over-engineering, which is a real failure mode in these interviews

---

# Part 1 — Design your own systems

## Design 1: The transcriber, from scratch

**45 minutes, whiteboard, as if you'd never seen it.** Then diff against what actually
shipped and justify every divergence.

Requirements to state yourself: doctors record consultations; audio → transcript with speaker
labels; transcript → SOAP note + prescriptions; doctor reviews and signs off; medical data
under Indian DPDP; must not lose a recording.

**Scale it:** 500 doctors × 20 consultations/day × 15 min average. Compute daily audio hours,
storage per year at ~1 MB/min, and peak QPS assuming a 9am–1pm bunching. Write the numbers down.

**The five decisions you must be able to defend:**

| Decision | The alternative | Why you chose yours |
|---|---|---|
| Postgres queue | BullMQ/Redis, SQS | No extra process or add-on; low job rate |
| Chunked upload + IndexedDB | Stream over WebSocket | Durable local copy; survives tab death |
| Provider abstraction | Call one ASR vendor directly | Swap by env var; per-provider resilience |
| Sync review + sign-off | Auto-finalise | Clinical safety; legal attributability |
| Server-side Zod on LLM output | Trust function calling | Tool schema is a hint, not a contract |

**Then compare with the real system** and note every place your fresh design differs. Both
directions are interesting: where the shipped system is better, and where your new design is.

## Design 2: Scale-ups (the natural follow-up questions)

Answer each in writing, with the failure point named:

1. **"10,000 concurrent consultations."** Where does the in-process queue break *first*?
   *(Single instance, `CONCURRENCY=1`, claim query round trips, one process doing ASR I/O.)*
   What's the first change — and the second?
2. **"The ASR provider is down for an hour."** What does the doctor see? What's queued? What
   happens when it returns — and does your backoff cause a thundering herd on recovery?
3. **"Audio exceeds the storage bucket."** Lifecycle policy, cold storage tiering, retention
   vs DPDP obligations.
4. **"Two doctors share a clinic and must see each other's sessions."** Your RLS is
   `doctor_id = auth.uid()`. What changes? *(This is a real multi-tenancy redesign.)*
5. **"Move to multiple instances."** Name everything that breaks. *(In-process circuit
   breaker; `recoverOrphaned()` resetting all `running` rows at boot — it would nuke another
   instance's live jobs; the `draining` flag; in-memory rate limits.)*

**Question 5 is the best interview material you own.** It's a real, specific, non-obvious
distributed-systems bug in a system you built.

## Design 3: CampusBrain at 1,000 tenants
Per-org Qdrant collections — where does that stop working? Cost per collection, memory
overhead, cold-start. Alternative: one collection with a tenant filter. Trade isolation
against efficiency, and say which you'd pick at which scale.

---

# Part 2 — The classics

In this order. Each: 45 min, out loud, timed.

### 1. URL shortener
*Teaches:* hashing, key generation, read-heavy caching, storage estimation.
Key questions: how do you generate short keys without collisions (counter+base62 vs hash+
retry)? 100:1 read/write — what do you cache? Custom aliases? Analytics without slowing redirects?

### 2. Rate limiter
*Teaches:* algorithms, distributed state — **you've built a token bucket by now (Rung 5)**.
Key questions: token bucket vs sliding window log vs sliding window counter. Where does state
live across N instances? What happens if Redis is down — fail open or closed? *(Say which and why.)*

### 3. Notification service
*Teaches:* queues, fan-out, retries, idempotency, third-party failure.
Key questions: multi-channel (push/SMS/email) with per-channel retry. Deduplication.
User preferences and quiet hours. **Closest to your transcriber's job queue — lean on it.**

### 4. News feed
*Teaches:* fan-out on write vs read, the celebrity problem, ranking.
Key questions: precompute per-user feeds or assemble on read? Hybrid for high-follower
accounts. Pagination on a changing feed *(cursor, not offset — see §4.3)*.

### 5. Chat / messaging
*Teaches:* WebSockets, ordering, delivery guarantees, presence.
Key questions: connection routing across servers. Message ordering. Delivered/read receipts.
Offline delivery. **Delivery semantics — you know this from §4.2.**

### 6. File storage (Dropbox-like)
*Teaches:* chunking, dedup, sync, conflicts. **You've done chunked upload for real.**
Key questions: chunking + content-addressed dedup. Resumable uploads. Conflict resolution.
Metadata vs blob storage split.

### 7. Ride-hailing dispatch
*Teaches:* geospatial indexing, matching, real-time state.
Key questions: geohash/quadtree for "drivers near me". Matching under contention (two riders,
one driver). Location updates at scale.

---

# Part 3 — Vocabulary you must own

Be able to define each in one sentence **and** say when you would *not* use it.

**Scaling** — vertical vs horizontal · stateless services · load balancing (L4 vs L7,
round-robin vs least-connections) · autoscaling

**Data** — replication (sync vs async, read replicas and their lag) · sharding and choosing a
partition key · consistent hashing · denormalisation · CQRS

**Consistency** — CAP *(during a partition, choose availability or consistency)* · eventual
consistency · read-your-writes · quorums

**Async** — message queues vs pub/sub vs event streams · Kafka (log, replayable, ordered per
partition) vs RabbitMQ (broker, routing) vs SQS (managed, simple) · dead-letter queues ·
backpressure

**Delivery** — CDN · edge caching · cache hierarchy

**Reliability** — circuit breakers *(you built one)* · bulkheads · timeouts · graceful
degradation · idempotency · health checks

> **Known gap:** you have never used Kafka/RabbitMQ/SQS. Don't pretend. The strong answer is:
> *"I built a Postgres-backed queue because at our volume it removed a dependency. I'd reach
> for Kafka when I need replayability, ordering guarantees per partition, and multiple
> independent consumers — none of which my table gives me."* That's better than name-dropping.

---

# Scoring rubric

Score each design 0–3. **Target: all 2+, with 3s in requirements and failure modes.**

| Dimension | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| Requirements | Assumed everything | Asked one or two | Clarified functional + non-functional | Surfaced a hidden constraint |
| Scale estimate | None | Vague adjectives | Real numbers | Numbers that *changed a decision* |
| API/data model | Missing | Sketchy | Clear, indexed for access patterns | Justified schema tradeoffs |
| High-level design | Confused | Works | Clean, right components | Explains why *not* the alternatives |
| Deep dive | Couldn't | Shallow | Solid on one component | Genuine depth + edge cases |
| Failure modes | None | One | Several + detection | Detection, mitigation, blast radius |
| Communication | Silent | Rambling | Clear, structured | Led the interviewer through it |

**Phase 5 exit gate:** a 45-minute design, spoken, including capacity numbers, at least two
explicit tradeoffs, and one named failure mode with its mitigation.

---

# Completion

| Design | Done | Score | Weakest dimension |
|---|---|---|---|
| Transcriber from scratch | ☐ | /21 | |
| Scale-ups 1–5 | ☐ | | |
| CampusBrain at 1,000 tenants | ☐ | | |
| URL shortener | ☐ | /21 | |
| Rate limiter | ☐ | /21 | |
| Notification service | ☐ | /21 | |
| News feed | ☐ | /21 | |
| Chat | ☐ | /21 | |
| File storage | ☐ | /21 | |
| Ride-hailing | ☐ | /21 | |
