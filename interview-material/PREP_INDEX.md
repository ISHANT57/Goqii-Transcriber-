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

**All 11 files are built (~2,800 lines).** Start with the weekly loop below — do not try to
read them all first.

**Two are reference (1, 2–3). Five are workbooks you actively do (4–9). One is yours (10).**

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

---

## Use order (they're all built — this is the order to *work* them)

| Order | File | Why here |
|---|---|---|
| 1 | **DSA_PATTERN_AUDIT** | Do the 22-pattern audit today. Track B starts now and never stops |
| 2 | **RESUME_DEFENSE_PACK** | Two claims a week. Highest ROI in the whole set |
| 3 | **UNASSISTED_BUILD_LADDER** | One rung a week. Gates the live coding screen — your specific risk |
| 4 | **RESUME_DEFENSE_PACK_2** | After Part 1. **Run its verification checklist against your code first** |
| 5 | **BACKEND_FUNDAMENTALS** | One topic a week, databases first |
| 6 | **SYSTEM_DESIGN_WORKBOOK** | Unlocks after Fundamentals §§4.1–4.3 |
| 7 | **AI_SYSTEMS_DEEPDIVE** | After fundamentals, never instead of them |
| 8 | **MOCK_QUESTION_BANK** | Last — it tests everything above |
| — | **REP_LOG** | Starts today, with #1 |

**Do not read them all first.** Items 1–3 running in parallel *is* your first month.

### Day one, concretely
1. Score the 22 patterns in `DSA_PATTERN_AUDIT.md` (~90 min)
2. Score your 16 resume claims 0–3 (Phase 0 in the roadmap)
3. Open `REP_LOG.md`, delete the example rows, log both

---

## The weekly loop (this is the actual system)

Everything above serves one repeating week. Hours vary; the *shape* doesn't.

| Track | Weekly minimum | File | Never skip because |
|---|---|---|---|
| **A — Resume defense** | 2 claims | Packs 1 & 2 | Finite (16 total) and highest ROI |
| **B — Coding reps** | 10 problems, ≥3 timed+spoken | Pattern Audit | Decays fastest |
| **C — Fundamentals** | 1 topic, written up | Backend Fundamentals → System Design → AI | Compounds slowly |

Lean week: do the minimum. Heavy week: 4×. **Log every session.**

Every ~4 weeks, run the checkpoint in the roadmap: unseen medium in 25 min narrated · three
random resume bullets explained cold · one system designed in 45 min · one thing built from
a blank file · pattern audit re-scored.

---

## Honest scope

Seven files left. Each is a real working document, not a listicle — Part 1 of the defense
pack is what one of these looks like finished.

Realistically that's **several working sessions**, not one. Which is fine: you can't consume
them faster than that anyway, and the roadmap is milestone-paced. Building them in priority
order means you always have the next thing you need before you need it.

**Nothing here leaves your machine.**
