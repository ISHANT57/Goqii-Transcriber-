# Resume Defense Pack — Part 1: Gooqi Health Transcriber

**Roadmap Phase 1.** Six claims, each grounded in the actual code in this repo — file
and line references included so you can read the real thing, not a summary of it.

**How to use each claim:**
1. Read the code at the reference. Actually open it.
2. Read "How it really works" and check it against what you just read.
3. Say the **60-second answer** out loud, unaided, recorded.
4. Work through the follow-ups until none of them surprise you.
5. Do the **break-it drill**. Ten minutes each. This is what converts a bullet into a story.

> **Three things in here contradict what people assume about this system.** They're marked
> **⚠ CORRECTION**. Two of them contradict my own earlier roadmap questions — I wrote those
> from the README before reading the code. The code is the truth.

---

## CLAIM 1 — Durable Postgres-backed job queue

> *"Engineered a durable Postgres-backed job queue, replacing a Redis/BullMQ architecture
> and eliminating a separate worker process and Redis add-on; jobs survive process restarts,
> retry transient failures with exponential backoff, and recover both crashed-process
> orphans and hung-but-alive jobs."*

**Code:** [supabase/migrations/0015_processing_jobs.sql](../supabase/migrations/0015_processing_jobs.sql) · [apps/api/src/lib/jobs.ts](../apps/api/src/lib/jobs.ts)

### How it really works

The table carries `status` (`pending`/`running`/`done`/`failed`), `attempts`, `max_attempts`
(default 3), `run_after`, `locked_at`, and `last_error`. One partial index covers the hot path:

```sql
CREATE INDEX idx_processing_jobs_claim ON processing_jobs (run_after) WHERE status = 'pending';
```

**⚠ CORRECTION — it does NOT use `FOR UPDATE SKIP LOCKED`.** My roadmap asked you that
question; it was the wrong question. The real mechanism is a **compare-and-swap**
([jobs.ts:136-169](../apps/api/src/lib/jobs.ts#L136-L169)): select the oldest due `pending` row,
then

```sql
UPDATE processing_jobs SET status='running', locked_at=now(), attempts=attempts+1
WHERE id = $1 AND status = 'pending'   -- ← the guard that makes it safe
```

If two workers pick the same candidate, Postgres serialises the two UPDATEs at row level;
the first flips `status`, so the second's `WHERE status='pending'` matches zero rows and it
gets back `null`. **The `AND status = 'pending'` is the entire concurrency control.** Know
this sentence cold.

**Three recovery paths, not one:**

| Path | Trigger | Code |
|---|---|---|
| Retry with backoff | Job threw, attempts remain | `settle()` — [jobs.ts:172](../apps/api/src/lib/jobs.ts#L172) |
| Orphan recovery | Process restart — resets *all* `running` rows at boot | `recoverOrphaned()` — [jobs.ts:279](../apps/api/src/lib/jobs.ts#L279) |
| Stuck-job reaping | Hung call in a *live* process, lease expired | `reapStuckJobs()` — [jobs.ts:297](../apps/api/src/lib/jobs.ts#L297) |

Backoff here **is** exponential and capped: `Math.min(MAX_BACKOFF_SECONDS, 5 * 2 ** (attempts - 1))`.

### The 60-second answer

> "Originally transcription ran as a fire-and-forget `setTimeout` in the request handler.
> On Render's free tier the instance spins down when idle — so a deploy or an idle
> spin-down mid-job lost the work silently and stranded the session in a transient status
> forever. I moved it to a `processing_jobs` table in Postgres. A worker claims a job with
> a conditional update — `WHERE id = ? AND status = 'pending'` — so if two workers race,
> Postgres serialises the updates and only one gets the row. Failures reschedule with
> exponential backoff up to three attempts. There are two separate recovery paths: at boot
> we reset every row still marked `running`, because on a single instance those must be
> orphans from a crash; and on every poll tick we reap rows whose lease has expired, which
> catches a job hung on a network call inside a process that never actually died. I chose
> Postgres over BullMQ because it removed a Redis dependency and a whole second process,
> and at our volume the database was nowhere near a bottleneck."

### Follow-ups

**"Why not BullMQ or SQS?"**
Redis is another moving part, another failure mode, and on Render a paid add-on. The job
rate is low — a handful per consultation. Postgres was already in the stack for everything
else, and putting the queue there means a job and its session update are visible in one
place. **The honest tradeoff:** it doesn't scale to high throughput — every claim is a
query, and polling costs a round trip even when idle. At thousands of jobs/second I'd move
to a real broker.

**"How do you know a job won't run twice?"**
Say plainly: **you don't, fully.** At-least-once, not exactly-once. If a worker completes
the work then crashes before `settle()` writes `done`, the row stays `running`, gets
reclaimed at boot, and the work re-runs. That's why the processors need to be idempotent —
and being able to name which ones are and aren't is the senior answer.

**"What if the job is still running when the lease expires?"**
It gets reclaimed and re-run **while the original is still executing.** Two copies, briefly.
The lease is a heuristic, not a guarantee. Mitigation is idempotent processors; a fencing
token would be the real fix.

**"Why a partial index?"**
The claim query only ever looks at `status = 'pending'`. Indexing only those rows keeps the
index small — done and failed rows accumulate forever but never enter it.

**"Polling — why not `LISTEN`/`NOTIFY`?"**
`kickRunner()` is called directly from the request handler, so the common path has no polling
delay at all. The timer exists only so backoff-scheduled retries eventually fire. `NOTIFY`
would need a persistent connection and wouldn't help delayed retries.

### Break-it drill
Start a session, then kill the API mid-transcription. Restart. Watch `recoverOrphaned()`
reclaim the row and the job complete. **Then** do it again but kill it *after* the work
finishes and *before* `settle()` — and watch the duplicate run. Now you've seen at-least-once
with your own eyes.

---

## CLAIM 2 — Swappable ASR provider abstraction + circuit breaker

> *"Designed a swappable ASR provider abstraction (Sarvam, Deepgram, AssemblyAI, Google
> Chirp, faster-whisper) selected by one environment variable with zero code change; every
> provider inherits automatic retry/backoff/timeout and circuit breaking from a shared
> abstract base class."*

**Code:** [packages/shared/src/asr/ASRProvider.ts](../packages/shared/src/asr/ASRProvider.ts) · [asr/factory.ts](../packages/shared/src/asr/factory.ts) · [asr/errors.ts](../packages/shared/src/asr/errors.ts) · [resilience/circuitBreaker.ts](../packages/shared/src/resilience/circuitBreaker.ts)

### How it really works

Template Method pattern. Subclasses implement only `doTranscribe()`, `getName()`,
`getHealthCheck()`. The base class's public `transcribe()` wraps it with retry and timing.

**The error taxonomy is what makes the retry correct** — this is the part worth leading with:

- `ASRTransientError` → retry (timeout, 429, 5xx)
- `ASRPermanentError` → **re-throw immediately, never retry** (401, bad format, policy)
- anything else → wrapped and surfaced without retry

Retrying a 401 forever is the classic bug this prevents.

**⚠ CORRECTION — the ASR backoff is linear, not exponential.** The code is
`(attempt + 1) * ASR_BACKOFF_BASE_MS` → 5s, 10s. The class doc-comment says "exponential."
With only two retries the two formulas produce identical delays, so it has never mattered —
but if an interviewer reads the code and the comment, **you should be the one who points out
the mismatch.** (The *job queue's* backoff is genuinely exponential. Don't mix them up.)

**⚠ Retry amplification — the strongest thing you can say about this system.** There are two
independent retry layers: the ASR base class retries up to 3 attempts internally, and the job
queue retries the whole job up to 3 times. Worst case that's **9 calls to a struggling
upstream** for one job, and ~45s of internal waiting inside a single job attempt. The circuit
breaker is what stops that turning into a stampede across queued jobs. Volunteering this
unprompted reads as genuinely senior.

**Circuit breaker** ([circuitBreaker.ts](../packages/shared/src/resilience/circuitBreaker.ts)):
three states, lazy `open → half_open` transition on read (no timer to manage), reset on
success, and a failed probe while `half_open` re-opens immediately without waiting for the
threshold.

### The 60-second answer

> "Every provider extends an abstract `ASRProvider` and implements one method,
> `doTranscribe`. The base class owns retry, timing and error classification, so a new
> provider is one file and an env var — no route or job code changes. The key design
> decision is the error taxonomy: providers must throw `ASRTransientError` for retriable
> conditions and `ASRPermanentError` for things like a 401 or an unsupported format, which
> re-throw immediately. Without that split you burn retries on errors that will never
> succeed. On top of that there's a circuit breaker: after N consecutive failures it opens
> and subsequent calls fail fast without a network call, so a provider outage doesn't make
> every queued job independently rediscover that it's down. One caveat I'd flag — the
> breaker's state is in-process, which is correct for our single instance but would need to
> be shared, or accepted as per-instance, on a multi-instance deployment."

### Follow-ups

**"Three states — walk me through them."**
`closed`: calls pass, count consecutive failures. At the threshold → `open`. `open`: fail
fast, no call attempted, until `resetTimeoutMs` elapses. Then `half_open`: one probe allowed.
Probe succeeds → `closed` and counter resets. Probe fails → straight back to `open`.

**"Why do you need a breaker if you already have retries?"**
Different problems. Retry fixes a *transient blip in one call*. The breaker fixes *a sustained
outage across many calls* — without it, every job pays full retry latency to rediscover the
same outage. Retry protects the request; the breaker protects the system.

**"Your breaker state is in memory. What breaks?"**
With N instances you get N independent breakers, so up to N× the probe traffic to a down
upstream, and a restart resets state to `closed`. For one instance it's correct. Fixes:
Redis-backed shared state, or accept per-instance breakers (many production systems do
exactly that deliberately).

**"Why consecutive failures rather than a failure rate?"**
Simpler, and adequate at low volume. A rate over a sliding window is better under mixed
traffic — a 50% error rate never trips a consecutive-failure counter. That's the upgrade path.

### Break-it drill
Point `SARVAM_API_KEY` at garbage and queue three jobs. Watch the first burn its retries and
the rest fail instantly once the breaker opens. Then fix the key and watch the half-open probe
close it.

---

## CLAIM 3 — Gemini function-calling + Zod validation

> *"Implemented AI note generation as a two-call Google Gemini function-calling flow,
> validated server-side with Zod before any database write and retried once on schema
> failure — no unvalidated LLM output reaches Postgres."*

**Code:** [packages/shared/src/llm/LLMProvider.ts](../packages/shared/src/llm/LLMProvider.ts) · [llm/tools.ts](../packages/shared/src/llm/tools.ts) · [llm/prompts.ts](../packages/shared/src/llm/prompts.ts) · [schemas/](../packages/shared/src/schemas)

### The 60-second answer

> "The transcript goes to Gemini with a tool schema describing the SOAP note structure, so
> the model returns a structured function call rather than prose I'd have to parse. It's two
> calls because the note and the prescriptions are separate concerns with separate schemas —
> one call doing both produced worse output and made partial failure impossible to handle.
> Then the critical part: the response is validated with Zod server-side *before* any
> database write. Function calling makes well-formed output *likely*, not *guaranteed* — the
> model can still emit a missing field or a wrong enum. On a validation failure I retry once
> with the error fed back, and if it fails again the job fails loudly rather than writing
> something malformed. In a clinical system a silently wrong note is far worse than a
> visibly failed one."

### Follow-ups

**"Why validate if you're already using function calling?"**
The tool schema is an instruction to the model, not an enforced contract. Providers can and
do return structurally valid JSON that violates the schema semantically. Zod is the
enforcement boundary; the tool schema is a strong hint.

**"Why one retry, not three?"**
A schema violation is usually the model misreading the prompt, not a transient blip — a
second identical attempt rarely helps, and each retry costs a full LLM call. The job queue
retries on top anyway, so the effective budget is larger than one.

**"Same prompt on the retry?"**
Know your actual answer — read the code. The strong design is feeding the validation error
back so the model can correct itself; a bare identical retry is mostly wasted spend.

**"What if it produces plausible but clinically wrong content?"**
The honest answer, and it's the right one: **validation catches shape, not truth.** That's
precisely why the workflow requires doctor review and explicit sign-off. The system is
designed as a drafting tool with a human gate, not an autonomous clinician.

### Break-it drill
Add a required field to the Zod schema that the prompt never mentions. Watch validation fail,
the retry fire, and the job fail cleanly with nothing written.

---

## CLAIM 4 — RLS, step-up re-auth, append-only consent log

> *"Hardened for Indian healthcare compliance: step-up re-authentication on note sign-off
> (IT Act 2000 §5) with an IP/user-agent audit trail, an append-only consent log enforced by
> a database trigger the service-role key cannot edit, and Postgres Row-Level Security
> across 21 migrations."*

**Code:** [0009_consent_log.sql](../supabase/migrations/0009_consent_log.sql) · [0010_rls.sql](../supabase/migrations/0010_rls.sql) · [0013_signoff_attestation.sql](../supabase/migrations/0013_signoff_attestation.sql) · [packages/shared/src/signoff.ts](../packages/shared/src/signoff.ts)

### How it really works

**RLS** — policies scope every table to the owning doctor via `auth.uid()`:
```sql
CREATE POLICY sessions_select_own ON sessions FOR SELECT USING (doctor_id = auth.uid());
```

**⚠ The nuance you must volunteer:** the API uses the Supabase **service-role key, which
bypasses RLS entirely.** So RLS is *defence-in-depth* protecting direct client access, not
the primary authorization mechanism — the API's own checks are. Your migration comment says
exactly this. **Claiming RLS is your main authorization control would be caught instantly.**

**Consent log** — a `BEFORE UPDATE OR DELETE` trigger that unconditionally raises. This is
the one control the service-role key genuinely cannot bypass, because it's enforced by the
database engine rather than by a permission the key holds.

**Sign-off attestation** — `signoff_method`, `signoff_ip`, `signoff_user_agent` on `sessions`,
so a finalised note carries a verifiable attestation rather than a bare button click.

### The 60-second answer

> "Three layers. RLS scopes every table to the owning doctor through `auth.uid()` — though
> I'd flag that our API runs on the service-role key which bypasses RLS, so those policies
> are defence-in-depth for direct client access rather than the primary control. Consent is
> a hard gate written to an append-only log, and 'append-only' is enforced by a trigger that
> raises on any UPDATE or DELETE — that's deliberately at the database layer, because a
> policy the service-role key can bypass would be worthless for an audit trail. And
> finalising a note requires fresh re-authentication, not just a valid session, with the
> method, IP and user-agent recorded. That's IT Act 2000 §5 — for an electronic record to be
> attributable to a person you need evidence *that person* signed it, and a session cookie
> from three hours ago isn't that."

### Follow-ups

**"What is step-up auth and why isn't a session enough?"**
Session proves someone authenticated at some point. Step-up proves *the human is present now*.
A doctor's unlocked laptop is the threat model — sign-off is legally attributable, so it needs
a fresh proof.

**"How does RLS actually work?"**
Postgres appends the policy's `USING` clause to every query on that table for non-bypassing
roles. `USING` filters reads; `WITH CHECK` validates writes. Table owners and `BYPASSRLS`
roles skip it — which is exactly why the service-role key sails through.

**"Why a trigger instead of revoking UPDATE/DELETE permission?"**
Permissions are attached to roles, and the service-role key has broad rights. A trigger is
unconditional — it fires for every caller regardless of privilege. For an audit log that
distinction is the whole point.

**"Can the trigger be dropped?"**
Yes — by anyone who can run DDL. It stops application-level tampering, not a compromised
database superuser. Say so; overclaiming here is worse than the limitation.

### Break-it drill
Open the Supabase SQL editor (service role) and try `UPDATE consent_log SET consent_text='x'`.
Read the exception. Then try the same on `sessions` and watch it succeed — now you can
articulate exactly what each layer does and doesn't protect.

---

## CLAIM 5 — Crash-safe recording

> *"Shipped crash-safe recording (30-second MediaRecorder chunks persisted to IndexedDB
> before chunked upload, with retry/backoff, session-resume and WakeLock)."*

**Code:** `apps/web` — recording components + `idb-keyval`

### The 60-second answer

> "A consultation can run twenty minutes and audio only exists in the browser until it's
> uploaded — so anything that kills the tab loses irreplaceable clinical data. MediaRecorder
> emits 30-second chunks; each one is written to IndexedDB *before* any upload is attempted,
> so the durable copy exists first. Upload happens per chunk with retry and backoff. On
> reload, unuploaded chunks are still in IndexedDB and the user gets a resume banner.
> WakeLock stops the screen sleeping mid-consultation, and we flush on tab-hide because
> mobile browsers suspend background tabs aggressively. 30 seconds is the tradeoff: smaller
> chunks mean less worst-case loss but more requests and more overhead."

### Follow-ups

**"Why IndexedDB over localStorage?"**
localStorage is synchronous, string-only, ~5MB. Audio blobs are binary and much larger.
IndexedDB is async and stores Blobs natively.

**"Worst-case data loss?"**
Up to one chunk — whatever MediaRecorder is holding but hasn't emitted. Bounded by chunk
duration. That's *why* the duration is a deliberate choice.

**"What if the same chunk uploads twice?"**
Chunks are indexed by session and sequence, so a duplicate overwrites rather than appends.
Know the actual mechanism from the code.

**"Why not stream over a WebSocket?"**
Lower latency, but you lose the durable local copy — a dropped connection mid-consultation
loses everything not yet sent. Chunked upload with local persistence is the more robust
choice when the data is irreplaceable.

### Break-it drill
Record for a minute, then kill the tab. Reopen and confirm the resume banner and that the
audio survives. Then do it in airplane mode and watch the retries drain when connectivity
returns.

---

## CLAIM 6 — Testing and CI

> *"96 unit tests (Vitest), Playwright E2E, Sentry, rate limiting, and GitHub Actions CI
> running lint → typecheck → test → build on every PR."*

**Code:** 13 test files, 96 cases · `.github/workflows/ci.yml` · [docs/TESTING_STRATEGY.md](../docs/TESTING_STRATEGY.md)

### The 60-second answer — lead with the gap

> "96 unit tests across 13 files, covering the pieces where a bug is silent and expensive:
> the session state machine, the circuit breaker, sign-off validation, WER metrics, the Zod
> schemas, and the LLM retry/timeout logic. CI runs lint, typecheck, test and build on every
> PR. I'll flag the gap up front — there are **no route-level integration tests**. The unit
> tests cover the logic inside the handlers but nothing exercises a real HTTP request end to
> end through auth, validation and the database. That's the first thing I'd add, and it's
> documented honestly in our testing strategy doc rather than papered over."

**Why lead with the gap:** an interviewer probing test coverage is usually looking for
whether you know what you *didn't* test. Volunteering it converts a weakness into evidence of
judgment. Waiting to be caught does the opposite.

### Follow-ups

**"Why test the circuit breaker and not the routes?"**
Priority under time pressure. The breaker is pure logic with tricky state transitions, high
bug probability, trivial to test. Routes need more scaffolding. It was a deliberate
cost/benefit call, not an oversight — and the wrong long-term answer.

**"How would you test the queue?"**
Concurrency: two workers, one job, assert exactly one claim succeeds. Crash recovery: insert
a `running` row with an old `locked_at`, run the reaper, assert it's reclaimed. Backoff:
assert `run_after` moves by the expected interval per attempt.

**"What's WER and why test it?"**
Word Error Rate — `(substitutions + insertions + deletions) / reference words`. It's how you
compare ASR providers objectively. Testing the metric matters because a silently wrong
quality metric is worse than none.

---

# Self-check before you call Phase 1 done

For all six, unaided and recorded:

- [ ] 60-second explanation with no notes
- [ ] Name one rejected alternative and why
- [ ] Name one failure mode and how you'd detect it
- [ ] State one honest limitation without being asked
- [ ] Break-it drill actually performed

**The five things you must volunteer before being asked** — each converts a weakness into
evidence of judgment:

1. The queue is **at-least-once**, not exactly-once — processors must be idempotent
2. **RLS is bypassed** by the service-role key; it's defence-in-depth, not primary authz
3. The **circuit breaker is in-process** — correct for one instance, not for many
4. **No route-level integration tests** exist
5. **Retry amplification**: two retry layers stack to ~9 upstream calls worst case

---

# Next: Part 2

Covering the remaining 10 claims — CareNexus (3), CampusAgent (3), CampusBrain (3),
GitaBot (1).

**One caveat on Part 2 that doesn't apply here.** Every answer above is grounded in code I
read in this repo. I don't have those four repos locally, so Part 2 will be built from their
READMEs and design docs — which means **you must verify each answer against your actual
code before trusting it.** Exactly the kind of drift that produced the two ⚠ CORRECTIONs in
this document, where the README said one thing and the implementation did another.

If you'd rather I read those repos properly first, clone them locally and I'll ground Part 2
the same way.
