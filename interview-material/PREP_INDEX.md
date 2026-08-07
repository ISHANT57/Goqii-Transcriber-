# Interview Prep — Master Index

**Start here.** This file explains every prep file: what it is, what it's for, how to use it,
and when. Read this once, then work from the individual files.

---

## The whole set at a glance

| # | File | Phase | Status | What it is |
|---|---|---|---|---|
| 0 | **PREP_INDEX.md** ← you are here | — | ✅ done | The map |
| 1 | **INTERVIEW_PREP_ROADMAP.md** | all | ✅ done | Strategy: 8 phases, exit gates, weekly loop |
| 2 | **RESUME_DEFENSE_PACK.md** | 1 | ✅ done | Transcriber — 6 claims, code-grounded Q&A |
| 3 | **RESUME_DEFENSE_PACK_2.md** | 1 | ✅ done ⚠ | CareNexus, CampusAgent, CampusBrain, GitaBot — 10 claims. **Not code-verified — see its header** |
| 4 | **DSA_PATTERN_AUDIT.md** | 3 | ✅ done | 22 patterns, self-scoring, problem sets, spoken-mode protocol |
| 5 | **UNASSISTED_BUILD_LADDER.md** | 2 | ✅ done | 6 build-from-blank-file tasks with runnable acceptance tests |
| 6 | **BACKEND_FUNDAMENTALS.md** | 4 | ✅ done | DB, concurrency, APIs, auth, caching — notes + drills |
| 7 | **SYSTEM_DESIGN_WORKBOOK.md** | 5 | ✅ done | Your systems first, then the classics, with rubrics |
| 8 | **AI_SYSTEMS_DEEPDIVE.md** | 6 | ✅ done | RAG, agents, evals — your differentiator |
| 9 | **MOCK_QUESTION_BANK.md** | 8 | ✅ done | Questions by round type + STAR stories + the AI question |
| 10 | **REP_LOG.md** | all | ✅ done | Template you fill in daily — the only file *you* write |
| 11 | **JAVASCRIPT_TYPESCRIPT_MASTERY.md** | 4b | ✅ done | Event loop, closures, `this`, async, generics, discriminated unions |
| 12 | **REACT_NEXTJS_MASTERY.md** | 4b | ✅ done | Reconciliation, hooks pitfalls, Server vs Client Components |
| 13 | **PYTHON_FASTAPI_MASTERY.md** | 4b | ✅ done ⚠ | GIL, async, decorators, DI, Pydantic. **Not code-verified** |
| 14 | **CS_FUNDAMENTALS_OS_NETWORKING.md** | 4b | ✅ done | Processes/memory, TCP/TLS/DNS, HTTP/1.1 vs 2 vs 3, load balancers |
| 15 | **GIT_DOCKER_DEVOPS.md** | 4b | ✅ done | Git internals, your real CI pipeline, Docker ⚠ (CampusAgent-only) |
| 16 | **TESTING_MASTERY.md** | 4b | ✅ done | Test pyramid, mocking, your real Vitest/Playwright config |
| 17 | **DATA_LAYER_MASTERY.md** | 4b | ✅ done | SQL (joins, window fns, JSONB), migrations, why 3 different ORMs |
| 18 | **OOD_LLD_MASTERY.md** | 7 | ✅ done | Class/API design — SOLID + patterns grounded in your ASR abstraction |
| 19 | **GOOGLE_HIRING_PLAYBOOK.md** | 7 | ✅ done | The loop, Hiring Committee, Googleyness, leveling, bare-editor practice |
| 20 | **COMPENSATION_NEGOTIATION.md** | 7 | ✅ done | Equity vesting, leveling vs comp, negotiation scripts — read when an offer is close |
| 21 | **PRODUCTION_OPERATIONS_MASTERY.md** | 4b | ✅ done | Incidents, observability, rollout strategy — grounded in your real `/health` vs `/ready` and logger |

**All 22 files are built (~6,100 lines).** Start with the weekly loop below — do not try to
read them all first.

**Two are pure reference (1, 2–3). Twelve are workbooks you actively do (4–9, 11–17). One is
yours (10).** DSA (item 4) is now on you to run independently — see the note below.

> **DSA note:** you're preparing DSA on your own from here. `DSA_PATTERN_AUDIT.md` stays in
> the set as a recognition-speed framework if you want it, but it is no longer part of the
> guided weekly loop below — Track B (coding reps) is now yours to pace.

---

## What each file is for, and how you actually use it

### 1. INTERVIEW_PREP_ROADMAP.md — the strategy
**Read once, revisit monthly.** Explains why the order is what it is, the three weekly
tracks, and the exit gate for each phase. When you're unsure what to work on, this decides.
Don't re-read it daily — it's a map, not a workout.

### 2–3. RESUME_DEFENSE_PACK (Parts 1 & 2) — the highest-priority material
**Your resume is the syllabus; these are the answers.** 16 claims total. Per claim:
how it really works → a 60-second spoken answer → 4-5 follow-ups → a break-it drill.

**How to use, per claim (~45 min each):**
1. Open the referenced code and read it
2. Read "How it really works", check it against the code
3. Say the 60-second answer out loud, recorded, no notes
4. Work the follow-ups until none surprise you
5. Do the break-it drill

**Two per week** = the whole pack in 8 weeks. This is Track A.

> **Part 2 needs your repos.** I have the transcriber locally, which is why Part 1 cites real
> file and line numbers — and why it caught two places where your README and your code
> disagree. Without CareNexus/CampusAgent/CampusBrain/GitaBot cloned here, Part 2 gets built
> from READMEs, and you'd have to verify every answer yourself. **Clone them and Part 2
> becomes as reliable as Part 1.**

### 4. DSA_PATTERN_AUDIT.md — makes your 180+ count
**Not more problems. Better ones.** 22 patterns with a 0-3 self-score rubric, a diagnostic
problem per pattern, and target sets for the weak ones. Also the three practice modes
(Learn / Timed / **Spoken**) and how to split them.

**How to use:** score all 22 in one sitting. Anything ≤1 becomes your next 10 problems.
Re-score monthly and watch for decay. This is Track B, and it never stops.

**Spoken mode is the part you're most likely to skip and the part that gets people rejected.**
Interviewers hire on reasoning they can hear.

### 5. UNASSISTED_BUILD_LADDER.md — the one that fixes your real gap
Six tasks, AI off, each mapped to a resume claim: rebuild your circuit breaker from memory,
write the job-claim query by hand, blank file → Express API with JWT auth, implement RRF,
build a token-bucket limiter, write a test suite cold.

Each rung gets a spec, a time target, and **acceptance tests you run to prove it works** —
so passing isn't a judgment call.

**How to use:** one rung per week, AI genuinely off — no autocomplete, no chat, no
Stack Overflow. You're not learning new material; you're converting knowledge you have into
a skill you can perform under observation.

### 6. BACKEND_FUNDAMENTALS.md — what AI knew so you didn't have to
Databases (indexes, query plans, transactions, isolation levels, locking, N+1, pooling),
concurrency and idempotency, HTTP/REST semantics, auth, caching. Notes plus drill questions.

**How to use:** one topic per week to written-explanation depth — write the answer in your
own words, don't just read. This is Track C. **Databases first**; your resume is
Postgres-heavy and that's where a backend interviewer digs.

### 7. SYSTEM_DESIGN_WORKBOOK.md — where you have an unfair advantage
Most candidates recite blog posts. You've designed real systems. So it starts with *your*
systems: whiteboard the transcriber from scratch in 45 minutes, then compare to what
actually shipped and justify every difference. Then scale-ups ("10,000 concurrent
consultations — where does the in-process queue break first?"). Then the classics.

**How to use:** one design per week, out loud, timed, with capacity numbers. Score yourself
against the rubric.

**Unlocks after** Backend Fundamentals §§4.1–4.3 — designing distributed systems before you
understand indexes and transactions produces confident nonsense.

### 8. AI_SYSTEMS_DEEPDIVE.md — your differentiator
Retrieval internals (chunking, ANN indexes, HNSW vs IVF, reranking), evaluation (precision/
recall@k, MRR, NDCG, groundedness, why LLM-as-judge is suspect), agent design, and production
LLM concerns (cost, latency, streaming, fallbacks).

**How to use:** after backend fundamentals, not instead of them. AI-engineer interviews still
test backend first. The goal: **critique your own systems harder than an interviewer can.**

### 9. MOCK_QUESTION_BANK.md — dress rehearsal
Questions sorted by round: phone screen, coding, backend deep-dive, system design, AI, and
behavioral. Plus your six STAR stories drafted from real work, and the scripted answer to
*"how much of this did you write yourself?"*

**How to use:** hand it to a friend and have them interview you. Minimum five mocks before
an interview that matters.

### 10. REP_LOG.md — the only file you write
Date, what you did, **what you got wrong.** One line each.

**Why it matters more than it looks:** your weakest topics are the ones you'll
unconsciously avoid. A log makes avoidance visible. It's also your revisit queue — anything
you got wrong comes back in two weeks.

### 11–17. The tech-stack mastery set — not your resume, the language underneath it
The resume pack defends *your projects*. This set defends the **languages, frameworks and
infrastructure** any of your projects could be probed on independent of what you built —
JS/TS internals, React/Next.js internals, Python/FastAPI, OS + networking fundamentals, Git
internals + your real CI pipeline + Docker, testing philosophy grounded in your real test
files, and SQL + the ORM decision across three projects.

**Grounding varies by file — check each one's header:**
- **Code-verified against this repo:** JS/TS, React/Next.js, Git/CI, Testing, and the SQL half
  of Data Layer. These cite real files — `apps/api/src/config.test.ts`,
  `apps/web/playwright.config.ts`, `.github/workflows/ci.yml` — not paraphrases.
- **Not code-verified — flagged ⚠ in the file itself:** Python/FastAPI (no Python repo here),
  the Docker section of Git/Docker/DevOps (no Dockerfile in this repo), and the Prisma/Drizzle
  half of Data Layer. Same rule as Resume Defense Pack 2: verify against the real repos before
  presenting a claim as lived experience, not read-about.

**How to use:** one file per week, same written-explanation discipline as Backend
Fundamentals — write the exit-check answers in your own words before reading them.

### PRODUCTION_OPERATIONS_MASTERY.md — the category none of the above cover
Every other file prepares you to answer a question well. This one prepares you for *"walk me
through an incident,"* *"how would you monitor this,"* or *"how do you decide this is safe to
ship"* — a real interview category, often folded into system design or behavioral rounds
rather than asked on its own, which is exactly why it's easy to be underprepared for it.

**Grounded in code you've already shipped, not generic ops trivia:** your `/health` vs `/ready`
split in `apps/api/src/index.ts` is a textbook-correct liveness/readiness distinction — most
engineers get this wrong in one direction or the other. Your `AsyncLocalStorage`-based
correlation-ID logger solves the exact problem of tracing one request through async,
decoupled work. The incident-response section walks through your own Render-spin-down story
using the actual detect → mitigate → root-cause → prevent framework, so you have a real,
specific answer instead of a generic one when this comes up.

Also covers: canary vs blue-green, safe migration sequencing on a live table, build-vs-buy,
tech debt as a disclosed trade-off rather than a failure, and ADRs (your own resume claims are,
structurally, ADRs written after the fact).

### 18–20. Google-tier readiness set — the process, not the technical content
Everything else in this folder prepares you to answer well. This trio prepares you to not
misjudge the *process* itself:

- **OOD_LLD_MASTERY.md** — the third design skill, distinct from DSA (algorithms) and system
  design (distributed systems): class/API design under time pressure. Grounded in real
  patterns already in your code — your ASR provider abstraction *is* Strategy + Factory, your
  circuit breaker *is* State. SOLID explained entirely through that code, plus the classic
  problem set (parking lot, elevator, rate limiter as a class, LRU cache, vending machine).
- **GOOGLE_HIRING_PLAYBOOK.md** — how the loop actually works: the Hiring Committee reviews
  written feedback and doesn't meet you, which changes what "one weak round" means; the
  Googleyness rubric as a graded dimension, not vibes; realistic timelines (6-12 weeks is
  normal); and the practical gap most prep misses — practicing in a bare editor with no
  autocomplete, since that's the actual remote-interview environment.
- **COMPENSATION_NEGOTIATION.md** — read once now for the concepts, properly when an offer is
  close. Equity vesting (why total comp isn't base salary), why level is set *during* the loop
  and caps your comp band before negotiation even starts, and scripts for the conversation
  itself.

**How to use:** OOD/LLD joins the weekly rotation now. The hiring playbook is worth one full
read now (timeline expectations especially — don't let normal silence read as rejection) and
a re-read once you're actually in a loop. Compensation stays parked until you have a real
offer — re-read it properly then, not now.

### 21. REP_LOG.md — the only file you write
(same file as #10 above — logs everything, including the tech-stack and Google-tier sets)

---

## Use order (they're all built — this is the order to *work* them)

| Order | File | Why here |
|---|---|---|
| 1 | **RESUME_DEFENSE_PACK** | Two claims a week. Highest ROI in the whole set |
| 2 | **UNASSISTED_BUILD_LADDER** | One rung a week. Gates the live coding screen — your specific risk |
| 3 | **RESUME_DEFENSE_PACK_2** | After Part 1. **Run its verification checklist against your code first** |
| 4 | **BACKEND_FUNDAMENTALS** | One topic a week, databases first |
| 5 | **JAVASCRIPT_TYPESCRIPT_MASTERY** | Your daily language — should be the fastest of the tech-stack set |
| 6 | **REACT_NEXTJS_MASTERY** | Right after JS/TS — same codebase, same grounding |
| 7 | **CS_FUNDAMENTALS_OS_NETWORKING** | Fills the gap generic backend-only prep misses |
| 8 | **GIT_DOCKER_DEVOPS** | Your real CI pipeline — quick once you've read it once |
| 9 | **TESTING_MASTERY** | Pairs directly with Resume Defense claim 6 |
| 10 | **DATA_LAYER_MASTERY** | Ties your three ORM choices into one strong answer |
| 11 | **PRODUCTION_OPERATIONS_MASTERY** | Grounded in code you already shipped — cheap, high-value |
| 12 | **OOD_LLD_MASTERY** | Your ASR abstraction already IS Strategy + Factory — cheap win |
| 13 | **PYTHON_FASTAPI_MASTERY** | ⚠ Verify against CampusAgent/CampusBrain before trusting it |
| 14 | **SYSTEM_DESIGN_WORKBOOK** | Unlocks after Backend Fundamentals §§4.1–4.3 |
| 15 | **AI_SYSTEMS_DEEPDIVE** | After fundamentals, never instead of them |
| 16 | **GOOGLE_HIRING_PLAYBOOK** | One full read now — mostly logistics and expectation-setting |
| 17 | **MOCK_QUESTION_BANK** | Near-last — it tests everything above |
| — | **COMPENSATION_NEGOTIATION** | Parked until an offer is close — don't front-load this |
| — | **REP_LOG** | Starts today, day one |
| — | **DSA_PATTERN_AUDIT** | On your own pace now — not part of the guided order |

**Do not read them all first.** Items 1–2 running alongside your own DSA practice *is* your
first month.

### Day one, concretely
1. Score your 16 resume claims 0–3 (Phase 0 in the roadmap)
2. Open `REP_LOG.md`, delete the example rows, log it
3. Start claim 1 of `RESUME_DEFENSE_PACK.md`

---

## The weekly loop (this is the actual system)

Everything above serves one repeating week. Hours vary; the *shape* doesn't.

| Track | Weekly minimum | File | Never skip because |
|---|---|---|---|
| **A — Resume defense** | 2 claims | Packs 1 & 2 | Finite (16 total) and highest ROI |
| **B — Coding reps** | your own pace | *(yours now — Pattern Audit available if useful)* | Decays fastest |
| **C — Fundamentals** | 1 topic, written up | Backend Fundamentals → System Design → AI | Compounds slowly |
| **D — Tech-stack mastery** | 1 file, written up | JS/TS → React/Next → CS Fundamentals → Git/Docker → Testing → Data Layer → Python | Generalist rounds probe here, not just your projects |
| **E — Google-tier readiness** | 1 file, once | OOD/LLD → Hiring Playbook (once) → *(Comp parked)* | LLD is a graded round on its own; process misreads cost offers independent of skill |

Lean week: do the minimum. Heavy week: 4×. **Log every session** — Tracks C and D both log to
the same `REP_LOG.md`; a separate column isn't needed, just note the file in the "What" field.

Every ~4 weeks, run the checkpoint in the roadmap: unseen medium in 25 min narrated (on your
own DSA track now) · three random resume bullets explained cold · one system designed in
45 min · one thing built from a blank file · one tech-stack file's exit check answered cold.

---

## Honest scope

**Everything is built.** 22 files, ~6,100 lines. Nothing left to generate — what's left is
doing the work in them.

Two honest gaps, both already flagged inline where they occur:
- **Resume Defense Pack 2** and **Python/FastAPI Mastery** are built from your resume claims
  and standard practice, not from reading CareNexus/CampusAgent/CampusBrain/GitaBot's actual
  code — because those repos aren't here. Clone them and both upgrade to Pack 1's standard.
- **The Docker section** of Git/Docker/DevOps is the same situation — there's no Dockerfile in
  this repo to read from.

Everywhere else — JS/TS, React/Next.js, Git/CI, Testing, and the SQL half of Data Layer — is
checked against real files in this repo, quoted, not paraphrased.

**Nothing here leaves your machine.**
