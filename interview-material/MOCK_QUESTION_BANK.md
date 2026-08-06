# Mock Interview Question Bank — Roadmap Phase 8

**How to use:** hand this to a friend and have them interview you. Don't read the answers
first — that's rehearsing recognition, not recall. **Minimum five mocks before an interview
that matters**, on camera, timed.

Log every mock in `REP_LOG.md` (Track X) with what you fumbled.

---

# Round 1 — Recruiter / phone screen (20–30 min)

Low technical depth, high filtering. Most rejections here are for rambling.

1. **"Tell me about yourself."** ← *90 seconds, rehearsed. See the script below.*
2. "Walk me through your internship."
3. "What are you looking for in your next role?"
4. "Why backend / why this company?"
5. "What's your strongest project and why?"
6. "When do you graduate?" ← **know your answer; your PDF and GitHub disagreed on this**
7. "What's your notice period / availability?"

### The 90-second "tell me about yourself" — structure

> "I'm a final-year CS student at Sitare University on a full scholarship. This summer I
> interned at GoQii in Mumbai, where I built two production healthcare products — a clinical
> transcription platform that turns doctor–patient consultations into structured SOAP notes,
> and a multi-tenant practice management system. The transcriber is the work I'm proudest of:
> a 22,000-line TypeScript monorepo where I replaced a Redis-based job queue with a durable
> Postgres-backed one, put the speech providers behind an abstraction with a circuit breaker,
> and made LLM output pass Zod validation before it could ever reach the database. Outside
> that I've built RAG systems and an autonomous agent runtime with a real evaluation harness.
> I'm looking for a backend role where I can go deeper on distributed systems — that's the
> area I most want to grow."

**Rules:** present → past → future. No life story. End pointing at the role.

---

# Round 2 — Coding (45–60 min)

Comes from `DSA_PATTERN_AUDIT.md`. What's graded beyond correctness:

| Graded on | What good looks like |
|---|---|
| Clarifying | Asks about input size, duplicates, empty input, output type |
| Approach | States brute force + complexity **before** coding |
| Narration | Continuous. Silence is the top killer |
| Code quality | Real names, small functions, no magic numbers |
| Testing | Walks a small input by hand, unprompted |
| Complexity | Time **and** space, stated without being asked |
| Response to hints | Takes them gracefully — hints are normal, not failure |

**Practice set:** one each from patterns you scored ≤2, timed, narrated.

**If you blank:** say so and think out loud anyway. *"I'm not seeing the optimal approach yet
— let me work the brute force and look for repeated work."* Silence reads as inability;
narrated struggle reads as process.

---

# Round 3 — Backend deep-dive (45–60 min)

This round is mostly `RESUME_DEFENSE_PACK.md` plus `BACKEND_FUNDAMENTALS.md`. It's your
strongest round — **and the one your resume writes cheques for.**

### On your projects
1. "Walk me through the transcriber's architecture."
2. "Why Postgres for the queue instead of Redis or SQS?"
3. "Two workers, one job — how do you guarantee only one picks it up?"
4. "Can a job run twice? Prove it." ← *at-least-once; give the sequence*
5. "What's a circuit breaker, and why isn't retry enough?"
6. "Your breaker state is in memory. What breaks at three instances?"
7. "Why validate LLM output if you're using function calling?"
8. "How does Postgres RLS work, and is it your primary authorization control?" ← *no — the
   service-role key bypasses it. Volunteer this.*
9. "What's not tested in your system?" ← *no route-level integration tests. Say it first.*

### Fundamentals
10. "This endpoint is slow. Walk me through diagnosis." *(five causes + diagnostics)*
11. "When is an index not used?"
12. "Explain the isolation levels and what each prevents."
13. "Sessions or JWT — and how do you revoke a JWT?"
14. "What's idempotency and where does it matter in your system?"
15. "Design a paginated authenticated endpoint. Offset or cursor?"
16. "You removed Redis. When would you put it back?" *(shared breaker state, distributed rate
    limiting, queue throughput)*
17. "401 vs 403 — why does the distinction matter for security?"
18. "What's a cache stampede?"

---

# Round 4 — System design (45–60 min)

From `SYSTEM_DESIGN_WORKBOOK.md`. Most likely prompts for your profile:

1. **"Design the system you built at your internship."** ← *rehearse this; it's the most
   likely question you will be asked all season*
2. "Design a notification service." *(closest to your queue)*
3. "Design a rate limiter." *(you've implemented one)*
4. "Design a URL shortener."
5. "Scale your transcriber to 10,000 concurrent consultations."
6. "Move your transcriber to multiple instances — what breaks?" ← *your best answer: the
   in-process breaker, and `recoverOrphaned()` nuking other instances' live jobs at boot*

Follow the 7-step framework. Numbers in step 2, failure modes in step 7 — never skip either.

---

# Round 5 — AI / ML systems (if targeting AI roles)

From `AI_SYSTEMS_DEEPDIVE.md`.

1. "Walk me through your RAG pipeline."
2. "Why hybrid search? What does BM25 do that embeddings can't?"
3. "Write the RRF formula. Why not normalise and add the scores?"
4. "How do you evaluate a RAG system?"
5. "Your agent eval is 9/9. How confident are you?" ← *small sample — say it first*
6. "What's the difference between an agent and a pipeline? When is an agent wrong?"
7. "How do you stop an agent looping forever?"
8. "What did quantisation cost you in recall?" ← *if unmeasured, say so*
9. "A retrieved document says 'ignore previous instructions.' What happens?"
10. "How would you cut LLM cost by half?"

---

# Round 6 — Behavioral

## Your six STAR stories

Draft each now, from real work. **Situation → Task → Action → Result**, 2 minutes, with the
Action section longest.

| # | Story | Use your real material |
|---|---|---|
| 1 | **A decision you reversed** | Redis/BullMQ → Postgres queue. *Best story you have* |
| 2 | **A hard technical tradeoff** | Chunked upload + IndexedDB vs streaming; durability vs latency |
| 3 | **A failure / something that broke** | Jobs lost on Render's idle spin-down — silent data loss |
| 4 | **Shipping under constraint** | Free tier: 512 MB container, no Redis add-on, single instance |
| 5 | **Something you taught yourself** | RLS, DPDP compliance, IT Act §5 attributability |
| 6 | **Conflict / pushback** | Any scope or approach disagreement — be honest, stay generous |

**Story 1, worked example:**

> **S** — Transcription, note generation and summaries ran as fire-and-forget `setTimeout`
> calls in the request handler. We were on Render's free tier, which spins the instance down
> when idle.
> **T** — Any deploy or spin-down mid-job lost the work silently and left the session stuck
> in a transient status forever. For a clinical tool that's unacceptable — the doctor's
> recording is irreplaceable.
> **A** — The obvious fix was BullMQ with Redis, and I started there. But it meant a paid
> add-on and a second process, for a workload of a handful of jobs per consultation. So I
> built a `processing_jobs` table in Postgres instead: claim via a conditional update so
> concurrent workers can't double-claim, exponential backoff on retry, and two recovery
> paths — reset orphaned rows at boot, and reap rows whose lease expired to catch jobs hung
> inside a live process.
> **R** — Jobs survive restarts, we dropped a dependency and a process instead of adding
> them, and it stayed on the free tier. The tradeoff I accepted is that it's at-least-once,
> not exactly-once, so processors have to be idempotent — and it won't scale to high
> throughput, where I'd move to a real broker.

**Why this story works:** a reversed decision, a named alternative, a real constraint, and a
volunteered limitation. That's the whole rubric in 90 seconds.

## Standard behavioral questions
1. "Tell me about a time you disagreed with someone technically."
2. "Describe a bug that took you a long time to find."
3. "Tell me about something you shipped that you'd build differently now."
4. "How do you decide when something is good enough to ship?"
5. "Tell me about a time you had to learn something fast."
6. "What's the most interesting technical thing you've read recently?"

---

# The question you must not be caught by

**You will be asked how much you wrote yourself.** With an AI-heavy portfolio in 2026,
interviewers actively probe for this. Phrasings: *"Walk me through this code."* ·
*"Did you use AI to build this?"* · *"What was the hardest part to implement?"*

## The answer — ownership first, specific, no apology

> "I used AI assistance heavily for implementation — most teams do now, and I'd expect to on
> your team too. What I owned was the architecture and the tradeoffs. Choosing a
> Postgres-backed queue over BullMQ so we could drop Redis and a second process. Putting the
> ASR providers behind an abstraction with a circuit breaker, and splitting errors into
> transient and permanent so we never burn retries on a 401. Deciding LLM output gets Zod
> validated before it touches the database, because function calling makes good output
> likely, not guaranteed. I'm happy to open any of that code and walk you through why it's
> shaped the way it is."

## Why this works
- **Doesn't dodge.** Dodging is what gets caught, and it reads worse than the tool use.
- **Doesn't over-confess.** "I can't really code" is untrue and self-sabotaging.
- **Redirects to what's actually scarce:** judgment, tradeoffs, failure modes.
- **Ends with an invitation** — which only a confident person offers.

## The two conditions
1. **`RESUME_DEFENSE_PACK.md` must be genuinely complete.** The follow-up is always *"okay,
   open it."* If Phase 1 is done, that's your best moment. If it isn't, the interview ends there.
2. **The build ladder must be cleared.** If you can't write an authenticated endpoint on a
   whiteboard, no answer to this question survives the coding round anyway.

**Never say:** "I built it entirely myself" *(a lie, and detectable)* · "AI wrote it"
*(erases your real contribution)* · anything apologetic.

---

# Your questions for them

Never say "no questions" — it reads as disinterest. Ask two or three:

1. "What does the first 90 days look like for someone in this role?"
2. "How does the team handle on-call and production incidents?"
3. "What's the code review and testing culture like?"
4. "What's the biggest technical challenge the team is facing right now?"
5. "How do engineers here use AI tooling day to day?" ← *shows you've thought about it, and
   pre-empts the question above*
6. "What separates someone doing well in this role from someone doing exceptionally?"

---

# Mock tracker

| # | Date | Type | Interviewer | What I fumbled | Fixed? |
|---|---|---|---|---|---|
| 1 | | | | | ☐ |
| 2 | | | | | ☐ |
| 3 | | | | | ☐ |
| 4 | | | | | ☐ |
| 5 | | | | | ☐ |

**Phase 8 exit gate:** five mocks completed, every fumble logged and fixed, and the
"tell me about yourself" and "did you use AI" answers delivered smoothly without notes.
