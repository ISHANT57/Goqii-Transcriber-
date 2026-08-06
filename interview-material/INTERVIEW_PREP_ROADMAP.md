# Interview Preparation Roadmap — Ishant Bhoyar

**Target:** Backend Engineer (primary) / AI Engineer (secondary)
**Pace:** Milestone-gated, not calendar-gated — hours vary week to week
**Written:** Aug 2026 · **Graduation:** May 2027

---

## The core problem this roadmap solves

You have an unusually strong resume for a 2027 graduate: a real internship, two shipped
production products, an agent runtime with an eval harness, and 180+ LeetCode problems.

You also have one specific liability: **you designed and shipped these systems, but you
did not hand-write the code.** Everything on your resume is true. The risk is not honesty
— it is that your resume sets a bar your live interview has to clear.

So this roadmap is not a generic DSA plan. It has one organizing idea:

> **Your resume is your syllabus.** Every bullet on it is an interview question you have
> already been asked. Phase 1 turns those bullets from claims into knowledge. Everything
> else builds outward from there.

---

## How to use this

Because your hours vary, **do not schedule by day.** Schedule by *rep*.

**Every week, regardless of how much time you get, hit these three:**

| Track | Weekly minimum | Why |
|---|---|---|
| **A. Resume defense** | 2 claims mastered | Highest ROI. Unique to you. Finite (~16 claims). |
| **B. Coding reps** | 10 problems, ≥3 unassisted-timed | Perishable skill. Must stay warm continuously. |
| **C. Fundamentals** | 1 topic to written-explanation depth | Fills what AI wrote for you but never taught you. |

On a 2-hour week, do the minimum. On a 30-hour week, do 4×. **Never skip a track
entirely for more than one week** — Track B decays fastest.

**Phases 1–3 run in parallel from day one.** Phases 4–8 unlock as gates are cleared.

---

# PHASE 0 — Baseline (do this first, ~one sitting)

You cannot plan around a gap you haven't measured.

**Tasks**
1. **Score your own resume.** List all ~16 bullets. For each, rate yourself 0–3:
   - 0 = I don't know what this means
   - 1 = I recognize the terms
   - 2 = I can explain what it does
   - 3 = I can explain why we chose it over the alternative, and what breaks without it
2. **Two-minute test.** Pick your three lowest-scoring bullets. Set a timer, explain each
   out loud, record it. Play it back. This will be uncomfortable and it is the point.
3. **Start a rep log.** One file. Date, what you did, what you got wrong. Non-negotiable —
   your weakest topics are the ones you'll unconsciously avoid.

**Exit gate:** a scored inventory of every resume claim, with your bottom 5 identified.

---

# PHASE 1 — Resume Defense *(Track A · highest priority)*

**Goal:** For every claim on your resume, reach level 3 — what it does, how it works, why
this choice over the alternative, what breaks without it.

**The method, per claim (repeat exactly):**

1. **Read the actual code.** Not the README, the code. You own this repo — open it.
2. **Explain it out loud, unaided, 2 minutes, recorded.** No notes.
3. **Name one alternative you rejected and why.** (Interviewers live here.)
4. **Name one failure mode.** What breaks, how you'd detect it, how you'd fix it.
5. **Break it deliberately.** Where possible, actually cause the failure and watch it.
   Ten minutes of this converts a bullet you wrote into a story you lived.

### The 16 claims, ordered by how likely they are to be probed

**Gooqi Health Transcriber** — `apps/api`, `packages/shared`

| # | Claim | The questions you will be asked |
|---|---|---|
| 1 | Durable Postgres job queue | Why Postgres over BullMQ/SQS? How do two workers not claim the same job? What's `FOR UPDATE SKIP LOCKED`? How do you detect a hung-but-alive job vs a crashed one? What's your retry backoff and why? Is the job idempotent — what if it runs twice? |
| 2 | Provider abstraction + circuit breaker | What are the three circuit states? What trips it, what closes it? Why circuit-break instead of just retrying? What's the difference between retry, timeout, and circuit breaking — and why do you need all three? |
| 3 | Gemini function calling + Zod validation | Why validate LLM output at all? Why server-side before the DB write? Why one retry and not three? What happens on the second failure? |
| 4 | RLS + step-up re-auth + append-only consent log | How does Postgres RLS actually work? Why does the service-role key bypass it — and how does the consent trigger still hold? What is step-up auth and why not just re-check the session? |
| 5 | Crash-safe recording (IndexedDB chunks) | Why 30s chunks and not one stream? Why IndexedDB over localStorage? What happens if the tab dies mid-upload? How does resume know where to restart? |
| 6 | 96 tests, Playwright, CI | What's actually tested vs not? (Your own docs say no route-level integration tests — **know this and say it first**; owning a gap reads as senior.) |

**CareNexus**

| # | Claim | The questions |
|---|---|---|
| 7 | Multi-tenancy | How is a tenant isolated — row-level, schema-level, or database-level? What are the tradeoffs? What's your worst-case cross-tenant leak? |
| 8 | JWT access + refresh | Why two tokens? Where is each stored and why? What is refresh-token rotation? How do you revoke a JWT — and why is that hard? Why not sessions? |
| 9 | Sync worker + nightly cron | What happens if the nightly job fails at 2am? If it runs twice? If it's still running when the next one fires? |

**CampusAgent**

| # | Claim | The questions |
|---|---|---|
| 10 | Agent loop (plan → tool → reflect) | Where does it terminate? What stops an infinite loop? How does it choose a tool? What if the tool returns garbage? |
| 11 | Eval harness (9/9, 0.96 step efficiency) | **Nine tasks is a small sample and you must say so before they do.** What is step efficiency? Why separate degraded runs from reasoning failures? How would you make this baseline actually rigorous? |
| 12 | Dual providers + token budgets | What triggers failover? What if both fail? How is the budget enforced — per run or per step? |

**CampusBrain**

| # | Claim | The questions |
|---|---|---|
| 13 | Hybrid retrieval, BM25 + RRF | What is BM25 doing that embeddings can't? Write the RRF formula. Why RRF instead of weighted score fusion? What's `k` and what does changing it do? |
| 14 | Per-org Qdrant collections | Why per-collection over a metadata filter? What's the cost at 1000 tenants? |
| 15 | Ingestion + security suite | Why is path traversal a risk in file upload? What's the 401-vs-403 distinction and why does leaking it matter? |

**Others**

| # | Claim | The questions |
|---|---|---|
| 16 | FAISS 8-bit quantization | What does quantization trade away? How much recall did you lose? Why does 45 MB matter? |

**Exit gate:** every claim at level 3. Recorded 2-minute explanation for each.
**This gate matters more than any other in this document.**

---

# PHASE 2 — Code Without AI *(the hard one)*

**Goal:** produce working code from a blank file, no assistant, under time pressure.

This is a ladder. Do not skip rungs. AI **off** — no autocomplete, no chat.

| Rung | Task | Target |
|---|---|---|
| 1 | Reimplement the circuit breaker from memory (~50 lines, 3 states, threshold, cooldown) | 45 min |
| 2 | Write the job-queue claim query + retry logic by hand | 45 min |
| 3 | Blank file → Express API: 3 endpoints, JWT auth middleware, Postgres via raw SQL | 90 min |
| 4 | Implement RRF from scratch given two ranked lists | 20 min |
| 5 | Implement a token-bucket rate limiter | 30 min |
| 6 | Write a test suite for rung 3 without looking at your existing tests | 45 min |

**Why these six:** each maps directly to a resume claim. You are not learning new things —
you are converting knowledge you *have* into a skill you can *perform*.

**Exit gate:** rung 3 completed cold, working, in 90 minutes, no AI, no Stack Overflow.

---

# PHASE 3 — Coding Interviews *(Track B · continuous, never stops)*

You have 180+. The goal is no longer volume — it is **pattern coverage, speed, and
talking while coding.** Most candidates with 180+ still fail because they solve silently
and slowly.

**3.1 — Pattern audit.** For each pattern, can you recognize it in a problem you've never
seen, within 3 minutes?

Two pointers · Sliding window · Fast/slow pointers · Merge intervals · Cyclic sort ·
Reversed linked list · BFS · DFS · Backtracking · Heap / top-K · Binary search on answer ·
Subsets · Modified binary search · Topological sort · Trie · Union-Find · DP (1-D) ·
DP (2-D) · Greedy · Bit manipulation · Monotonic stack · Prefix sums

Rate each 0–3. **Anything ≤1 is your next 10 problems.** Union-Find, tries, monotonic
stacks and topological sort are the usual blind spots at your level.

**3.2 — Change how you practise.** Three modes, roughly equal split:

| Mode | Rules | Purpose |
|---|---|---|
| **Learn** | Untimed, AI allowed after a genuine 30-min attempt | New patterns |
| **Timed** | 25 min medium / 45 min hard, no help, no IDE autocomplete | Speed |
| **Spoken** | Narrate continuously to a recorder, then watch it back | The actual interview |

**Spoken mode is the one you're skipping and the one that gets people rejected.**
Interviewers hire based on your reasoning, which they can only hear.

**3.3 — Targets.** 300+ total, but weighted: every pattern ≥2, top-25 company-tagged
problems for your target list, and a "failed once" log you revisit every 2 weeks.

**Exit gate:** unseen medium solved and narrated in 25 min. Unseen hard in 45.

---

# PHASE 4 — Backend Fundamentals *(Track C)*

These are the things your AI assistant knew and you didn't have to. They are exactly
what a backend interviewer digs into.

**4.1 Databases (highest priority — your resume is Postgres-heavy)**
- Indexes: B-tree structure, when an index is *not* used, composite index column order
- `EXPLAIN ANALYZE` — read a real query plan from your own transcriber DB
- Transactions: ACID, the four isolation levels, what anomaly each prevents
- Locking: row vs table, deadlocks, `SKIP LOCKED` (you already depend on this)
- N+1 queries, connection pooling, why pooling matters on serverless
- Normalization vs denormalization, when to break the rules

**4.2 Concurrency & correctness**
- Race conditions, critical sections, optimistic vs pessimistic locking
- **Idempotency** — your resume claims idempotent job processing; know it cold
- At-least-once vs at-most-once vs exactly-once delivery (and why exactly-once is a lie)

**4.3 APIs & the web**
- HTTP semantics: idempotent vs safe methods, status codes that actually matter, caching headers
- REST vs GraphQL vs gRPC — real tradeoffs, not slogans (you've shipped REST and consumed GraphQL)
- Pagination: offset vs cursor, and why offset breaks at scale
- CORS — you solved this with same-origin rewrites in CareNexus; know *why* that worked

**4.4 Auth & security**
- Sessions vs JWT, refresh rotation, token revocation
- OAuth2 / OIDC flow at a high level
- Hashing vs encryption; bcrypt/argon2 and why not SHA-256
- OWASP Top 10 — you already tested for two of them in CampusBrain

**4.5 Caching & performance**
- Cache-aside vs write-through vs write-behind; TTL and invalidation
- Redis data structures and when each fits
- **This is a genuine gap.** Your transcriber deliberately removed Redis — great story,
  but you must be able to say when you *would* reach for it.

**Exit gate:** given a slow endpoint, you can name five plausible causes and the diagnostic
for each, unprompted.

---

# PHASE 5 — System Design *(unlocks after Phase 4.1–4.3)*

**Your advantage: you have designed real systems.** Most candidates at your level are
reciting blog posts. Start from your own work.

**5.1 — Design what you already built.** Whiteboard the transcriber from scratch, 45
minutes, as if you'd never seen it. Then compare to what actually shipped and explain
every divergence. Do the same for CampusBrain.

**5.2 — Scale your own systems.** The natural follow-up question:
- "10,000 concurrent consultations" → where does the in-process queue break first?
- "The ASR provider goes down for an hour" → what does the user see?
- "1,000 tenants in CampusBrain" → do per-org collections still work?
- "Audio files exceed your storage bucket" → what changes?

**5.3 — The classics** (in this order): URL shortener · rate limiter · notification
service · news feed · chat · file storage · ride-hailing dispatch

**5.4 — The vocabulary you must own:** load balancing · horizontal vs vertical scaling ·
replication & read replicas · sharding & partition keys · CAP · consistent hashing ·
message queues (and Kafka vs RabbitMQ vs SQS — a known gap) · CDN · back-of-envelope
capacity estimation

**Exit gate:** 45-minute design, out loud, including capacity numbers, at least two
explicit tradeoffs, and one named failure mode with its mitigation.

---

# PHASE 6 — AI Systems Depth *(your differentiator)*

This is what makes you *not* another full-stack candidate. But note: **AI-engineer
interviews still test backend fundamentals first.** Never let this phase displace Phase 4.

- **Retrieval:** chunking strategies and why 400/100 · embedding models and dimensionality
  · ANN indexes (HNSW vs IVF vs flat) and their recall/latency tradeoffs · reranking (you
  deliberately excluded it — know why, and when you'd add it) · hybrid search internals
- **Evaluation:** precision/recall@k, MRR, NDCG · faithfulness & groundedness ·
  golden sets · why LLM-as-judge is both useful and suspect
- **Agents:** tool-calling protocols · loop termination · error recovery · budget enforcement
  · when an agent is the wrong answer and a plain pipeline wins
- **Production LLM concerns:** cost per request, latency budgets, streaming, prompt caching,
  structured output enforcement, fallback chains

**Exit gate:** you can critique your own systems harder than an interviewer can — the
single most senior-sounding thing you can do in a room.

---

# PHASE 7 — Close the Flagged Gaps

From the original resume analysis, in ROI order:

1. **One cloud provider, properly.** AWS: EC2, S3, RDS, Lambda, IAM basics. Every backend
   JD lists one; you deploy only to Render/Vercel. *Largest learnable gap.*
2. **Load-test something real.** k6 or Locust against CampusBrain. Get actual p95 latency
   and throughput. → **This produces a real number for your resume**, which is the most
   persuasive kind of bullet you can own.
3. **Observability** beyond Sentry: structured logging, metrics, tracing.
4. **One merged open-source PR** to a library you actually use. Worth more than your next
   three side projects.
5. **Docker depth:** multi-stage builds, layer caching, compose networking.

---

# PHASE 8 — Behavioral & Interview Mechanics

**8.1 — STAR stories.** Prepare six, all from real work:
conflict/tradeoff · a failure · a hard debug · a decision you reversed (Redis → Postgres
queue is perfect) · shipping under constraint · something you taught yourself.

**8.2 — The question you must not be caught by.**

You *will* be asked some version of *"How much of this did you write yourself?"* — and
with an AI-heavy portfolio in 2026, interviewers are actively probing for it.

Do not dodge, and do not over-confess. The strong answer is ownership-first and specific:

> "I used AI assistance heavily for implementation — most teams do now. What I owned was
> the architecture and the tradeoffs: choosing a Postgres-backed queue over BullMQ to drop
> the Redis dependency, putting the ASR providers behind an abstraction with a circuit
> breaker, deciding LLM output gets Zod-validated before it touches the database. Happy to
> walk through any of that code and explain why it's shaped that way."

**This answer only works if Phase 1 is genuinely complete.** If it is, AI assistance is a
non-issue and reads as modern. If it isn't, the follow-up question ends the interview.
That is the entire reason Phase 1 is ranked first.

**8.3 — Mocks.** Real humans, on camera. Peers first, then Pramp/interviewing.io. Minimum
five before an interview that matters.

---

# Priority order, if you only ever do part of this

1. **Phase 1** — resume defense. Without it, everything else is wasted; the resume becomes
   a liability instead of an asset.
2. **Phase 3** — coding reps, continuously, especially spoken mode.
3. **Phase 2** — coding unassisted. Gates the live screen.
4. **Phase 4** — backend fundamentals, databases first.
5. **Phase 5** — system design.
6. **Phase 6/7/8** — differentiation and polish.

---

# Checkpoints

Re-run these every ~4 weeks and log the results:

- [ ] Unseen medium, 25 min, narrated aloud, unassisted
- [ ] Three random resume bullets explained cold for 2 minutes each
- [ ] One system designed in 45 minutes with capacity numbers
- [ ] One thing built from a blank file, no AI
- [ ] Pattern audit re-scored — did anything decay?

---

# Materials to build next (pick what to start with)

- **Resume Defense Pack** — the full Q&A set for all 16 claims, with model answers drawn
  from your actual code *(recommended first — it's the top-priority phase and the most
  work to assemble)*
- **Pattern Audit Sheet** — the 22 patterns with a self-scoring rubric and problem sets
- **Backend Fundamentals Study Guide** — Phase 4 as structured notes + drill questions
- **System Design Workbook** — your systems first, then the classics, with rubrics
- **AI Systems Deep-Dive** — Phase 6 with the math and the tradeoff tables
- **Mock Interview Question Bank** — graded by round type
