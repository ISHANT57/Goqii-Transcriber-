# Interview Q&A Master

**Audience:** you, drilling for an interview. **Prerequisites:** [INTERVIEW_GUIDE.md](./INTERVIEW_GUIDE.md) (learn the concepts first — this drills them). **Reading time:** reference document, not linear.
**Related:** [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) · [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) · [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md)

**Scope note:** this set contains 44 questions with full depth (answer, deep explanation, follow-ups, tradeoffs, common mistakes, when another design is better) across 12 categories, rather than 250–300 shallower ones — every question here is answerable in genuine, repo-specific detail, at roughly 200–300 words each. At that depth, 250–300 questions would run past 150,000 words for this file alone, with real risk of the later ones repeating earlier ones in different words once the repo's genuinely distinct decision points are exhausted — this repository has roughly this many truly distinct engineering decisions worth a full-depth question, not more. If you want additional questions, the fastest way to get genuinely new (not padded) ones is to ask about a specific file or mechanism not yet covered here — [INTERVIEW_GUIDE.md](./INTERVIEW_GUIDE.md)'s self-check list and [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md)'s 50 scenarios are both good sources for more angles on the same underlying material.

Each entry:
> **Q.** question
> **A.** the answer you'd actually say
> **Why:** the reasoning underneath it
> **Follow-ups:** what an interviewer asks next
> **Tradeoffs:** what you gave up
> **Common mistakes:** how candidates get this wrong
> **Better elsewhere when:** when the alternative would actually be correct

---

## Category 1 — Architecture & System Design

**Q1. Why is there no separate worker process for background jobs?**
**A.** The API server (`apps/api`) runs the job queue's drain loop in the same Node process that serves HTTP requests — there's no `apps/worker` in the running architecture (it exists as an empty legacy folder from before a migration away from Redis/BullMQ).
**Why:** One process means one thing to deploy, monitor, and pay for, on a free-tier host. `CONCURRENCY=1` in the job runner exists specifically to bound memory so background work doesn't starve the HTTP server on a small instance.
**Follow-ups:** "What happens if a long-running job blocks the event loop?" (It doesn't block synchronously — Node's async I/O means a job `await`ing a network call yields to the event loop; a CPU-bound job would be a real problem, which is why the pipeline is I/O-bound: ASR/LLM calls, not local computation.)
**Tradeoffs:** A CPU-heavy job would compete with HTTP request handling in a way a separate process wouldn't.
**Common mistakes:** Assuming "one process" means "blocking" — Node's concurrency model is cooperative multitasking over async I/O, not true parallelism, and that distinction matters here.
**Better elsewhere when:** The workload becomes CPU-bound (e.g., local audio processing instead of calling out to an ASR vendor) — then a separate worker (or process pool) becomes necessary regardless of budget.

**Q2. Why Postgres for the job queue instead of Redis/BullMQ, which this project used before?**
**A.** No second piece of infrastructure to run — Postgres was already there (Supabase), and its `UPDATE ... WHERE status='pending'` gives a real compare-and-swap claim mechanism for free.
**Why:** BullMQ+Redis requires a paid Redis instance past free-tier limits; a `processing_jobs` table needs zero new infrastructure and happens to already be safe for multiple instances.
**Follow-ups:** "At what point would you actually switch?" (A measured claim-throughput ceiling on the Postgres table — an empirical trigger, not "if we get big.")
**Tradeoffs:** Hand-rolled retry/backoff/lease logic instead of a battle-tested library's built-in semantics (visibility timeouts, dead-letter queues).
**Common mistakes:** Assuming a database-backed queue is inherently "not real" — Postgres-as-queue is a legitimate, widely-used pattern at moderate scale, not a hack.
**Better elsewhere when:** Multiple consumer types need independent scaling, or throughput needs exceed what row-level claim/settle on one table can sustain.

**Q3. Walk me through what happens when a doctor clicks "Stop Recording."**
**A.** `finalise()` waits for any in-flight chunk uploads, retries any still-pending chunks from IndexedDB, calls `POST /finalise-audio` (assembles chunks server-side into one file, uploads it), then the response triggers navigation to the session page while transcription runs in the background job queue.
**Why:** Separating "recording is done" from "processing is done" lets the doctor move on immediately rather than waiting through ASR+LLM latency synchronously.
**Follow-ups:** "What if finalise-audio fails?" (Session stays at `audio_uploaded`/`recording`, doctor can retry via the UI; chunks remain in Storage so nothing is lost.)
**Tradeoffs:** The doctor doesn't get an instant "note ready" — there's a real wait (~19s median) before a draft appears, requiring a polling or notification UX.
**Common mistakes:** Assuming "finalise" means "transcribed" — it only means the audio is assembled and the job is enqueued.
**Better elsewhere when:** N/A for this product shape — synchronous processing would block the UI for 19+ seconds, which is worse UX for this use case.

**Q4. Why does `apps/web` never directly import from `apps/api`?**
**A.** They only share `packages/shared` — all cross-app communication is over HTTP.
**Why:** This is what makes the `/api` vs `/api/v1` versioning seam meaningful — the API can change its internal implementation freely as long as the HTTP contract holds, with no hidden compile-time coupling to enforce keeping them in lockstep.
**Follow-ups:** "What DOES `packages/shared` contain, and why is that safe to share?" (Types, Zod schemas, and provider abstractions — data shapes and pure logic, not stateful runtime code — sharing these doesn't recreate the coupling problem.)
**Tradeoffs:** Duplicated validation logic in some cases (e.g., the web client's own client-side checks alongside the API's zod validation) rather than one shared validator.
**Common mistakes:** Conflating "shares a monorepo" with "tightly coupled" — a monorepo is a build/dependency-management convenience, not automatically an architectural coupling.
**Better elsewhere when:** If the API needed to expose a non-HTTP interface (e.g., a gRPC service) to a trusted internal caller, direct imports might make sense for that specific caller — not the case here.

**Q5. What's the actual bottleneck in this system today, and how do you know?**
**A.** `CONCURRENCY=1` in the job runner and the single Render instance — both are deliberate, documented, single-process assumptions, not accidental gaps.
**Why:** Every other mechanism (state machine, provider abstractions, RLS+ownership checks) is correctness-oriented and doesn't get slower with scale; the concurrency/instance-count knobs are the two things that literally cap throughput by design.
**Follow-ups:** "Which would you raise first?" (`CONCURRENCY` — raising it stays within one process/instance, the smallest possible change; a second instance is a bigger step requiring the in-memory cache/breaker/rate-limiter to move to a shared store first.)
**Tradeoffs:** Raising `CONCURRENCY` without more RAM risks the exact memory problem the base64-regression bug (see [PERFORMANCE.md](./PERFORMANCE.md)) demonstrated — more jobs in flight means more simultaneous audio/LLM buffers.
**Common mistakes:** Assuming "add more instances" is always the first scaling lever — it's actually the more expensive/complex one here, given the coordination gaps it would expose.
**Better elsewhere when:** Once a real measured ceiling on `CONCURRENCY` is hit, a second instance becomes the right next step — see [FUTURE_SCALING.md](./FUTURE_SCALING.md).

---

## Category 2 — Reliability, Retries, Timeouts, Circuit Breakers

**Q6. Why does `LLMProvider` classify errors as transient vs. permanent instead of retrying everything the same way?**
**A.** Retrying a permanent error (bad API key, oversized input) wastes time and money without any chance of success; only transient errors (timeouts, 5xx, rate limits) benefit from a retry.
**Why:** The classification is enforced by the type system (`LLMTransientError`/`LLMPermanentError` are distinct classes) rather than a runtime string check on the error message, so a misclassification is a compile-time-visible bug, not a silent one.
**Follow-ups:** "What HTTP status code is transient in one context but would be permanent in another?" (429 rate-limit is always transient here; a 400 is usually permanent EXCEPT when it matches a context-length-exceeded message pattern — the classification isn't purely status-code-driven.)
**Tradeoffs:** Each provider's classification logic (`geminiProvider.ts`'s `classifyError`) is bespoke, hand-written judgment — more code per provider than a generic "retry all 5xx" rule.
**Common mistakes:** Writing a blanket "retry on any error" catch block — this is the exact anti-pattern this classification replaced.
**Better elsewhere when:** N/A — this classification discipline should hold at any scale; what changes with scale is monitoring how often each error type actually fires.

**Q7. Why does the circuit breaker wrap the WHOLE retry attempt, not each individual attempt?**
**A.** `generateStructured()` calls `this.breaker.execute(() => this.attemptWithRetry(opts))` — the breaker sees one success/failure per top-level call, not per internal retry.
**Why:** If the breaker counted every individual retry attempt as a separate failure, it would open after far fewer *actual* failed operations than intended (2 retries × 1 real failure = 3 counted failures) — the threshold would mean something different than documented.
**Follow-ups:** "What would happen if you inverted this — wrapped each attempt individually?" (The breaker would open 3x faster than the `LLM_CIRCUIT_FAILURE_THRESHOLD` constant implies, because internal retries would count toward the threshold.)
**Tradeoffs:** None significant — this is simply the correct granularity for what the breaker is meant to measure ("is calling this provider at all still worthwhile").
**Common mistakes:** Not thinking about what unit of work the breaker's failure count actually represents.
**Better elsewhere when:** N/A.

**Q8. Why is the LLM timeout implemented with `Promise.race` instead of the SDK's own cancellation?**
**A.** The `@google/genai` SDK doesn't expose a reliable `AbortSignal` hook, unlike the ASR providers' plain `fetch()` calls, which do.
**Why:** `withTimeout()` races the actual call against a timer promise — whichever settles first "wins," and the loser's result (if it eventually resolves) is simply discarded.
**Follow-ups:** "Does this actually stop the Gemini call from happening?" (No — the real network call may still complete in the background; only the *waiting* stops. This is a real, disclosed limitation, not a subtle bug someone should "catch" you on — you should volunteer it.)
**Tradeoffs:** Wasted background work/cost on timed-out calls that complete anyway; accepted since the alternative (waiting indefinitely) is strictly worse.
**Common mistakes:** Claiming `Promise.race` "cancels" the operation — it doesn't; conflating "stop waiting" with "stop doing" is the single most common mistake candidates make discussing this pattern.
**Better elsewhere when:** If the SDK ever adds real `AbortSignal` support, switch to it — same pattern the ASR providers already use.

**Q9. Why does the ASR retry loop use 5s/10s backoff while the LLM loop uses 3s/6s?**
**A.** Different constants tuned per provider's own expected latency/recovery profile — ASR vendors (especially GOQii Vertex, ~20-30s calls) are inherently slower-answering than Gemini Flash, so their backoff windows are longer.
**Why:** Backoff timing is a tuning knob calibrated to the specific dependency, not a universal constant — copying one value blindly to a faster provider would add unnecessary latency; copying a fast provider's value to a slow one might retry before the slow one even finished its first attempt.
**Follow-ups:** "How would you validate these constants are well-tuned?" (Measure actual provider recovery time distributions in production — not currently instrumented, a disclosed gap.)
**Tradeoffs:** Manually-tuned per-provider constants require updating if provider behavior changes, versus a single "good enough" universal constant.
**Common mistakes:** Assuming all retry/backoff constants in a codebase should be identical "for consistency" — consistency of *pattern* (transient/permanent classification, exponential backoff shape) matters more than identical numbers.
**Better elsewhere when:** A shared, dynamically-tuned backoff (e.g., adjusting based on observed provider latency) would be better at real scale with real telemetry — not justified yet at this traffic level.

**Q10. What's the actual failure mode the stuck-job reaper (`reapStuckJobs`) exists for, that `recoverOrphaned` doesn't cover?**
**A.** A hung network call inside a process that's still alive and never restarts — `recoverOrphaned()` only runs once, at boot, so it can never see a job stuck in a process that hasn't crashed.
**Why:** These are genuinely different failure modes needing genuinely different detection: "did the process restart" (boot-time check) vs. "has this specific job been running suspiciously long" (a live, periodic check).
**Follow-ups:** "Why 5 minutes for `JOB_LEASE_MS`?" (Generous headroom over the slowest real call in the pipeline — FasterWhisper's own documented 300s/5min timeout — so the reaper never fires on a merely-slow-but-healthy call.)
**Tradeoffs:** A genuinely stuck job sits unrecovered for up to 5 minutes (the poll interval plus the lease) before the reaper catches it — not instant detection.
**Common mistakes:** Assuming one recovery mechanism is "enough" without asking which specific failure mode it does and doesn't cover.
**Better elsewhere when:** A managed queue's built-in visibility timeout (SQS) provides the same guarantee without hand-rolling it — worth the switch once the operational cost of Postgres tuning exceeds a managed queue's cost.

---

## Category 3 — Concurrency & Race Conditions

**Q11. Two browser tabs edit the same clinical note. Walk me through exactly what happens.**
**A.** Both tabs load the note with the same `updated_at` token. Tab A saves first — its `UPDATE ... WHERE updated_at = $tokenA` matches, succeeds, and the row's `updated_at` is bumped by a trigger. Tab B then autosaves with the now-stale `$tokenA` — zero rows match, the server returns `409`, and the client shows "changed elsewhere, reload" and stops autosaving against that stale token.
**Why:** This is optimistic concurrency — no lock is ever held; the conflict is only detected (and only costs anything) at the moment it actually happens.
**Follow-ups:** "What happens to Tab B's unsaved edits?" (They're lost from the server's perspective unless the doctor manually reconciles before reloading — a real, disclosed UX limitation, not silently hidden.)
**Tradeoffs:** No automatic merge (unlike a CRDT) — the second writer's changes require manual re-entry.
**Common mistakes:** Assuming optimistic locking prevents data loss entirely — it prevents *silent* data loss (overwriting without anyone knowing), not all data loss.
**Better elsewhere when:** True simultaneous collaborative editing (like Google Docs) would need CRDTs/OT — a different feature this product doesn't have.

**Q12. Why does `setStatus()` read the current status before writing, instead of just writing the new status directly?**
**A.** Two reasons at once: (1) it needs the current value to validate the transition against the state machine, and (2) the subsequent write is conditioned on that exact value (`.eq("status", from)`), so a concurrent writer racing in between is detected, not silently overwritten.
**Why:** This combines state-machine validation and optimistic-concurrency protection in one mechanism — you can't validate a transition without knowing the "from" state, and once you have it, conditioning the write on it is nearly free.
**Follow-ups:** "What if the read and the write happen far apart in time — is there still a race window?" (Yes, in principle, between the read and the write — but the write's `WHERE` clause closes that exact gap: if anything changed the status in between, the write's row-match fails and the code surfaces an explicit error rather than blindly succeeding.)
**Tradeoffs:** Two round-trips (read, then conditional write) instead of one blind write — accepted since status changes are infrequent, not a hot path.
**Common mistakes:** Believing that reading-then-writing is inherently racy — it's racy *only* if the write doesn't re-check the condition; this code's write does re-check.
**Better elsewhere when:** A single atomic `UPDATE ... WHERE status = ANY(allowed_from_states) RETURNING *` could combine both in one round-trip — a legitimate micro-optimization not currently made, since two round-trips aren't a measured bottleneck.

**Q13. Why is `assertSessionTransition` a pure function with no database access?**
**A.** It only needs the "from" and "to" strings to decide legality — no I/O required, which makes it trivially unit-testable (see `sessionStateMachine.test.ts`) and impossible to get wrong due to a database connectivity issue.
**Why:** Keeping validation logic pure and separate from the I/O that reads/writes state is what allows 8 test cases to run in milliseconds with zero database setup.
**Follow-ups:** "Could this validation instead live in a Postgres `CHECK` constraint?" (Yes, and it would even be enforced against direct DB access, not just the API — but harder to unit test and to produce a good application-level error message from; this codebase chose the TypeScript version for testability and error-message quality, accepting that a direct DB write bypassing the API wouldn't be caught by it.)
**Tradeoffs:** A raw SQL `UPDATE` executed outside the application (e.g., a manual dashboard edit) would NOT be caught by this check — it only guards the API's own code paths.
**Common mistakes:** Assuming application-level validation alone is a complete guarantee — it isn't, if there's any other write path into the same table.
**Better elsewhere when:** A DB-level constraint is added as defense-in-depth for exactly the scenario above — not currently done, a legitimate future hardening step.

**Q14. What's a compare-and-swap, in your own words, and where else in this repo is the same pattern used besides the job queue?**
**A.** A single atomic operation that says "update this value, but only if it still equals what I expect" — succeed only if nobody else changed it first. Used in: job claiming (`claimNext`), session status transitions (`setStatus`/`setFailure`), and note optimistic locking (`PATCH /note`'s `updated_at` check).
**Why:** All three are the same underlying pattern (read-expected-value, conditional write) applied to three different resources — recognizing the repetition is itself a signal of a well-generalized idea, even though this repo doesn't (and arguably shouldn't) extract a single shared helper for it, since each call site's error handling and semantics differ enough to make a shared abstraction awkward.
**Follow-ups:** "Would you extract a shared `compareAndSwap()` helper?" (Reasonable judgment call either way — the three call sites' surrounding logic differs enough that forcing a shared helper might reduce clarity for a marginal DRY win; a legitimate "not worth it yet" decision, not an oversight.)
**Tradeoffs:** Three separate, slightly different implementations of the same idea, versus one shared abstraction that might not fit all three cleanly.
**Common mistakes:** Not recognizing the same pattern repeated across a codebase — a Staff-level skill is spotting this kind of recurring shape.
**Better elsewhere when:** If a fourth or fifth call site appeared needing the identical shape, extracting a shared helper would become clearly worth it.

**Q15. Why does chunk upload use `upsert` with `onConflict` instead of a plain insert?**
**A.** If the same `chunkIndex` is uploaded twice (a client retry racing itself, or a genuine duplicate), the `upsert` overwrites idempotently instead of erroring or creating a duplicate row.
**Why:** Client-side retry logic (3 attempts with backoff) means the SAME chunk could legitimately be sent more than once if a response was lost even though the server processed it — the upload must tolerate that without corrupting the assembled file.
**Follow-ups:** "What if two DIFFERENT chunks raced for the same index?" (Wouldn't happen in this design — `chunkIndex` is assigned client-side sequentially per `MediaRecorder` chunk event, so the same index always corresponds to the same audio segment, even across a retry.)
**Tradeoffs:** None significant — `upsert` is essentially free insurance here.
**Common mistakes:** Not considering that a "successful-but-response-lost" scenario looks identical to a client, and design accordingly (make the retried operation idempotent, don't just make the first attempt more reliable).
**Better elsewhere when:** N/A — this is the correct pattern regardless of scale.

---

## Category 4 — Transactions & Data Integrity

**Q16. Why is cascade delete implemented as a Postgres function instead of sequential application-level DELETEs?**
**A.** A single plpgsql function body is one implicit transaction — every statement inside commits or rolls back together; sequential app-level calls have no such guarantee and a mid-sequence failure leaves orphaned partial state.
**Why:** This is the actual, correct meaning of "ACID atomicity solved with the tool already available" — there's one database, so a function call gives full transactional guarantees with zero additional infrastructure (no 2PC coordinator, no saga).
**Follow-ups:** "What if the delete needed to touch data in TWO different databases?" (Then a single function can't help — you'd need a real distributed-transaction pattern, e.g., a saga with compensating actions. Not this system's situation.)
**Tradeoffs:** Some business logic now lives in SQL rather than entirely in TypeScript — a real, disclosed cost to "one place to read the logic."
**Common mistakes:** Reaching for a distributed-transaction pattern (saga, 2PC) when the actual problem is single-database atomicity, which a plain transaction already solves — over-engineering for a problem that doesn't exist.
**Better elsewhere when:** Data genuinely spans multiple independently-owned databases/services.

**Q17. Why does storage cleanup happen AFTER the database delete, not before or in parallel?**
**A.** If the DB delete (the atomic, correctness-critical part) fails, storage remains untouched — no problem. If storage cleanup fails AFTER a successful DB delete, the result is an orphaned blob — a minor, low-cost leak, never orphaned DB rows implying "there's still audio" when there isn't.
**Why:** The two failure directions aren't symmetric in cost: "DB row survives, storage untouched" is fully recoverable state; "DB row gone, storage leaked" is a cheap, low-priority cleanup problem. Ordering operations by which failure direction is cheaper is a general technique.
**Follow-ups:** "How would you clean up orphaned storage objects if this happened repeatedly?" (A scheduled reconciliation job comparing Storage contents against DB references — not built, a legitimate operational addition.)
**Tradeoffs:** Storage cleanup failures are currently only logged (`console.warn`), not retried or alerted on.
**Common mistakes:** Ordering multi-system operations without considering which failure mode is actually worse to end up in.
**Better elsewhere when:** N/A — this ordering principle holds regardless of scale.

**Q18. Why is `clinical_notes` versioned by inserting new rows for some edits but updated in-place for others?**
**A.** The AI-generated original and doctor-finalized versions are preserved by row-versioning (`version`, `edit_number`) — an audit trail that's never destroyed. The autosave path (`PATCH /note`) updates the LATEST row in place, for editing ergonomics, protected by the optimistic lock.
**Why:** This is a deliberate two-speed data model: append-for-audit-trail (can't be lost), update-for-active-editing (needs to feel instant, would be absurd to insert a new row on every 30-second autosave).
**Follow-ups:** "Doesn't updating in place lose the AI-generated original once a doctor starts editing?" (No — the original AI-generated row (`edit_number=1`, `version='ai_generated'`) is a SEPARATE row from the doctor-edited version; the in-place updates only ever touch the doctor's editing draft, never the original.)
**Tradeoffs:** Two different mental models for "how does an edit work" depending on which table/path you're looking at — a real cognitive cost for a new engineer, worth explicitly documenting (as this doc does).
**Common mistakes:** Assuming a "versioned" table means every single field change gets its own row — that's not what's happening here, and conflating the two models leads to confused expectations about audit-trail completeness.
**Better elsewhere when:** A stricter audit requirement (every keystroke recoverable) would need full row-versioning even for autosave — not required here; DPDP/IT-Act obligations are met by the consent log and sign-off attestation, not per-keystroke history.

---

## Category 5 — AI Pipeline (ASR + LLM)

**Q19. Why does the SOAP-generation prompt explicitly forbid the model from inferring or guessing?**
**A.** An LLM asked to "transcribe/summarize a medical consultation" will, if primed to expect one, fabricate plausible-sounding content for unclear or missing audio — a real, documented risk this codebase's own comments call out (`goqiivertex.ts`).
**Why:** For a clinical record, a fabricated symptom or medication is far worse than an honest "unclear/not mentioned" — the system prompts are written to bias toward omission over invention.
**Follow-ups:** "How would you verify the model is actually complying with this instruction?" (Not automated in this codebase — disclosed as a gap; a real implementation would need groundedness-checking, comparing generated claims against transcript spans.)
**Tradeoffs:** A stricter "never guess" instruction may produce a less complete-feeling note in genuinely ambiguous cases — an intentional tradeoff favoring safety over polish.
**Common mistakes:** Treating "the LLM returned valid JSON matching the schema" as equivalent to "the LLM's content is correct" — schema validation catches structural errors, not factual ones.
**Better elsewhere when:** N/A for a clinical-safety context — this bias should hold regardless of scale or model choice.

**Q20. Why is prescription extraction (LLM call #2) allowed to fail without failing the whole note?**
**A.** The SOAP note (call #1) is the primary clinical content; prescriptions are a secondary, extractable convenience. If call #2 fails, the note still advances to `draft` with `failure_reason` flagging the partial failure — the doctor can add prescriptions manually.
**Why:** This is a deliberate "degrade gracefully" choice — losing the whole session's progress because a secondary enrichment step failed would be a worse outcome than a note missing auto-extracted (but easily manually entered) prescriptions.
**Follow-ups:** "Why is this treated differently from a SOAP-generation failure, which DOES fail the whole pipeline?" (Because the SOAP note is the primary deliverable — there's no reasonable "partial" note; prescriptions are additive on top of an otherwise-complete note.)
**Tradeoffs:** A doctor might not notice the `failure_reason` flag and simply forget to check for missed prescriptions — a real UX risk, mitigated by the flag being visible but not force-modal.
**Common mistakes:** Treating all steps in a pipeline as equally critical when they aren't — the skill is identifying which failures should be fatal and which shouldn't, then building the code to match that judgment explicitly (not accidentally, by however the code happened to be structured).
**Better elsewhere when:** N/A — this judgment call should generalize to any multi-step pipeline with a clear primary/secondary distinction.

**Q21. Why does the mock ASR provider exist at all, and why is it dangerous?**
**A.** It exists for local development and demos without needing real vendor credentials or paying per-call. It's dangerous because `render.yaml`'s deploy blueprint defaults `ASR_PROVIDER` to `mock` — a forgotten override in production would silently serve fabricated transcripts to real doctors.
**Why:** The exact same feature (a deterministic fake) is simultaneously the right tool for one context (local dev) and a serious risk in another (production) — the mitigation isn't removing the feature, it's a loud, environment-aware warning (`config.ts`, checks `process.env.RENDER`) that doesn't hard-fail (since mock is legitimately fine in dev) but is impossible to miss on a real deploy.
**Follow-ups:** "Why not just hard-fail on `mock` always?" (Would break every local dev/CI setup that legitimately uses it — the fix has to distinguish environments, not ban the value outright.)
**Tradeoffs:** The warning is only as good as someone actually reading deploy logs — it doesn't block the deploy.
**Common mistakes:** Treating "add a safety check" as always meaning "add a hard failure" — sometimes a loud warning is the correct strength of intervention, because the alternative (hard fail) would break legitimate use cases.
**Better elsewhere when:** A dedicated "environment" concept (not just inferring from `process.env.RENDER`) with an explicit `production` flag would make this more robust — a reasonable future hardening, not done here to avoid adding a whole new config concept for one check.

**Q22. Speaker diarization sometimes swaps doctor/patient. Why is this fixed with a manual UI toggle instead of automatic detection?**
**A.** ASR providers label speakers by first-appearance order ("speaker 0," "speaker 1"), not by identity — if the patient speaks first, the whole transcript comes back inverted. Automatically detecting "who is the doctor" reliably would need voice-print matching or content-based heuristics, a much bigger investment than a one-click fix.
**Why:** This is a real product tradeoff — building perfect automatic diarization is a deep ASR-quality investment; a manual "swap doctor/patient" button costs almost nothing and fully resolves the actual problem for the doctor, who can immediately tell which speaker is which.
**Follow-ups:** "Would you ever build automatic detection?" (Only if manual correction became a measured, frequent friction point — not indicated by current usage.)
**Tradeoffs:** Requires the doctor to notice and act — a small extra step versus a fully-automatic (but much harder to build correctly) alternative.
**Common mistakes:** Assuming every ASR imperfection needs an ML-based fix rather than considering whether a cheap human-in-the-loop UI affordance solves the actual problem just as well.
**Better elsewhere when:** At high volume where manual correction becomes a measurable time cost across many doctors, investing in better automatic speaker identification would pay off.

---

## Category 6 — Security & Authentication

**Q23. The API uses a service-role key that bypasses RLS. Isn't that a security hole?**
**A.** Not by itself — it's a common, legitimate pattern for a trusted backend, AS LONG AS the application enforces ownership itself in every route, which this codebase does (`getOwnedSession`, `getOwnedPatient`, etc., checking `doctor_id === req.doctorId` and 404ing on mismatch). RLS here is defense-in-depth against *direct* client access, not the primary control.
**Why:** Understanding this distinction is the single most important security fact about the codebase — a reviewer who only checks "is RLS enabled" would miss that RLS isn't actually what's protecting THIS API's own traffic.
**Follow-ups:** "What happens if a new route forgets the ownership check?" (A real cross-doctor data leak — there's no framework-level guarantee forcing every route to remember it; this is a code-review responsibility, not an automatic one.)
**Tradeoffs:** Relies on developer discipline (and code review) rather than a structural guarantee for every single route.
**Common mistakes:** Assuming "RLS is enabled" means "authorization is handled" — RLS enabled with a service-role client making all the calls provides zero protection for the API's own traffic.
**Better elsewhere when:** A framework/ORM layer that automatically injects ownership filters into every query (removing the "must remember" risk) would be a real improvement — not built here, a legitimate future hardening.

**Q24. Why does the rate limiter decode the JWT without verifying its signature? Isn't that insecure?**
**A.** It's safe specifically because the rate limiter's decode is used ONLY for bucketing (deciding which "bucket" a request counts against), not for authentication — `requireAuth` (a separate middleware, which DOES verify the signature) still gates every actual route regardless of what the rate limiter decided.
**Why:** A forged `sub` claim would only let an attacker choose which rate-limit bucket their own requests land in — it grants no access to any data, since real authorization happens later, correctly.
**Follow-ups:** "Could you swap the middleware order so the limiter runs after real auth, avoiding this entirely?" (Yes, and it was considered — rejected as a bigger, riskier restructure of the middleware chain for a benefit (avoiding an unverified decode) that doesn't actually reduce real risk, given the decode's use is already safely scoped.)
**Tradeoffs:** A security reviewer unfamiliar with the design might flag the unverified decode as suspicious without understanding the full picture — worth proactively explaining, exactly as this Q&A does.
**Common mistakes:** Conflating "decodes a JWT" with "trusts a JWT" — decoding without verifying is fine for non-security-critical uses; using it for authorization would be a real vulnerability.
**Better elsewhere when:** If this bucketing logic were ever reused in a context where the result DID gate access, verification would become mandatory.

**Q25. Walk me through the IPv6 rate-limit bug that was actually found while writing this repo's tests.**
**A.** `express-rate-limit` v8 validates at construction time that a custom `keyGenerator` doesn't use bare `req.ip` for the IP-fallback path, because a raw IPv6 address has far more client-controllable variable bits than IPv4 — an attacker could cycle through insignificant address bits to appear as a "new" client each time, bypassing the limit entirely. The library's own validator threw this error when the test file simply imported the rate-limiter module.
**Why:** This is a genuine, not hypothetical, example of "writing a test caught a real bug" — the fix (using the library's own `ipKeyGenerator` helper, which normalizes to a fixed subnet) was straightforward once identified, but wouldn't have been found without exercising the code.
**Follow-ups:** "Why does IPv4 not have the same problem?" (IPv4 addresses are scarce enough that they're typically allocated per-household/organization, not trivially cycled by one client; IPv6's vastly larger address space per allocation makes bit-cycling practical.)
**Tradeoffs:** None — this was a strict improvement with no downside once identified.
**Common mistakes:** Assuming "it compiled and the basic test passed" means the security-relevant edge case was covered — this bug was caught by a tooling-level validator, not by writing an explicit IPv6 test case (a good argument for using well-maintained libraries that bake in this kind of domain knowledge).
**Better elsewhere when:** N/A — this fix is correct at any scale.

**Q26. Why does sign-off require a FRESH re-authentication, not just "the doctor is logged in"?**
**A.** Being logged in only proves someone authenticated at SOME point in the session's lifetime (possibly hours ago, possibly on an unlocked, unattended device); a legally-attributable signature (IT Act 2000 §5) needs proof the specific person acted at the specific moment of signing.
**Why:** `verifyReauth()` checks the re-auth token's `iat` (issued-at) claim is within `REAUTH_MAX_AGE_SECONDS` (300s) of "now" — proving the credential was JUST minted, not replayed from earlier in the session.
**Follow-ups:** "What's the actual attack this prevents?" (Someone else using an unlocked laptop to click "Sign & Finalise" on a session the actual doctor drafted — without step-up auth, the existing session token alone would be sufficient, which isn't strong enough attribution for a legal signature.)
**Tradeoffs:** Adds friction (a password/OTP re-entry) to the sign-off flow — a deliberate cost for a legally significant action, not applied to less consequential actions like autosave.
**Common mistakes:** Treating "user is authenticated" as a single binary fact rather than something with a freshness dimension that matters differently for different action severities.
**Better elsewhere when:** N/A — this pattern (step-up auth for high-stakes actions) is standard practice for legally significant actions at any scale (e.g., bank wire transfers).

**Q27. Why is a 404 returned (not a 403) when a doctor requests another doctor's session?**
**A.** `getOwnedSession()` returns 404 for both "doesn't exist" and "exists but isn't yours" — deliberately not distinguishing them.
**Why:** A 403 would confirm to an attacker that a resource with that ID exists (just not accessible to them) — information leakage. A 404 reveals nothing about whether the ID is valid at all.
**Follow-ups:** "Is there a UX cost to this?" (A legitimate user with a stale/wrong link sees "not found" rather than "you don't have permission" — slightly less informative, judged an acceptable tradeoff for the security benefit.)
**Tradeoffs:** Slightly less helpful error messages for legitimate users in edge cases, in exchange for not leaking resource existence to unauthorized requesters.
**Common mistakes:** Defaulting to 403 for "found but forbidden" without considering what that confirms to an attacker probing IDs.
**Better elsewhere when:** In a context where resource existence isn't sensitive (e.g., a public content ID), 403 vs 404 distinction may not matter and could even be more honest UX.

---

## Category 7 — API Design & Validation

**Q28. Why version the API (`/api` + `/api/v1`) when there's only ever been one client?**
**A.** To establish the seam BEFORE it's urgently needed — a future breaking change can introduce a new `/api/v2` router while `/api/v1` keeps serving the old shape, instead of breaking every deployed client simultaneously.
**Why:** Retrofitting versioning onto an API that's never had it is much harder once real clients depend on the unversioned shape in production; adding it now, while it's a zero-risk, zero-behavior-change move (both prefixes serve identical routers today), is the cheap time to do it.
**Follow-ups:** "Since `apps/web` still calls `/api` (not `/api/v1`), did this actually accomplish anything yet?" (Yes — the SERVER-side seam exists and is real/testable (`curl` either prefix today); migrating the one client to use `/api/v1` explicitly is a separate, mechanical, low-risk follow-up, not a prerequisite for the seam's value.)
**Tradeoffs:** Two mount points for every router — a small amount of redundant routing config for a benefit not yet exercised.
**Common mistakes:** Waiting until a breaking change is actually needed to add versioning — by then, it's a much bigger, riskier migration under time pressure.
**Better elsewhere when:** A header-based versioning scheme (`Accept: application/vnd.api+json;version=2`) is arguably more "RESTful" in some views — URL-prefix versioning was chosen here for simplicity of testing/curling/logging, a legitimate, common alternative choice.

**Q29. Why only 2 of ~15 write endpoints have zod request validation?**
**A.** A deliberate, disclosed scope decision — applied to the two highest-traffic/highest-value write paths (`POST /sessions`, the consent gate; `PATCH /note`, the optimistic-lock token) rather than a blanket sweep that would touch 13 other already-correct, already-battle-tested ad-hoc checks for no new bug caught.
**Why:** Every code change carries risk; rewriting 13 endpoints' validation in one pass, without a specific bug driving each one, is lower-value than doing the two that mattered most and disclosing the rest as a known, intentional gap.
**Follow-ups:** "How would you prioritize which endpoint to convert next?" (Whichever is next touched for an unrelated reason — "boy scout rule," not a dedicated validation sprint for its own sake.)
**Tradeoffs:** Inconsistent validation coverage today is real and could confuse a new engineer who doesn't know it's deliberate — mitigated by writing it down explicitly (this document, [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md)) rather than leaving it as a silent surprise.
**Common mistakes:** Silently leaving inconsistent coverage without documenting it as intentional — indistinguishable from an oversight to the next reader, unless stated.
**Better elsewhere when:** A team with more bandwidth might reasonably choose to do the full sweep in one pass — not wrong, just a different risk/effort tradeoff than made here.

**Q30. Why does `PATCH /note` accept a whitelist of fields rather than the client sending the whole note object?**
**A.** Autosave fires every 30 seconds (or on blur) with only whatever actually changed — forcing the client to always send the complete resource would be more payload for no benefit, and would make the optimistic-lock conflict story worse (any partial edit racing another partial edit would look like a full-record conflict rather than a field-level one).
**Why:** The endpoint's shape (partial update via an explicit field whitelist, `for (const key of [...] as const)`) matches the actual access pattern (frequent, small, partial saves) rather than a generic REST "PUT replaces the resource" convention that doesn't fit this UX.
**Follow-ups:** "Isn't a PATCH-with-whitelist non-standard REST?" (It's a legitimate, common pattern — `PATCH` semantically means "partial update," which this correctly is; a whitelist is simply how the schema constrains which partial updates are acceptable.)
**Tradeoffs:** The client must know exactly which fields are patchable — a coupling between client and server field names, mitigated here by both living in the same monorepo with shared types.
**Common mistakes:** Dogmatically applying "REST purity" rules without considering whether they fit the actual access pattern.
**Better elsewhere when:** A public, third-party-consumed API (not the case here — only one first-party client exists) might benefit from a stricter, more self-documenting `PUT`-based contract.

---

## Category 8 — Observability

**Q31. How does a correlation ID actually reach a log line deep inside a route handler, without being passed as a parameter?**
**A.** `AsyncLocalStorage` — `requestContext` middleware calls `runWithCorrelationId(id, next)`, which runs the rest of the request's entire async call chain "inside" that context; `logger.ts`'s `getCorrelationId()` reads it from anywhere in that chain with zero explicit threading.
**Why:** This is a Node.js primitive purpose-built for exactly this problem — implicit, per-async-context state, the same mechanism a real OpenTelemetry SDK uses internally.
**Follow-ups:** "What's a scenario where this WOULDN'T work?" (Raw callback-based code not wrapped in a Promise, registered outside the `.run()` call's continuation, can lose the context — a known, named limitation, not hit by this codebase's actual async/await-based patterns.)
**Tradeoffs:** A subtle mechanism that's harder to reason about for engineers unfamiliar with `AsyncLocalStorage`, versus explicit parameter-threading, which is more verbose but more obviously traceable.
**Common mistakes:** Assuming correlation IDs require manually passing a parameter everywhere, missing that `AsyncLocalStorage` is designed to solve exactly this without that cost.
**Better elsewhere when:** N/A — this is the standard modern approach for this exact problem, at any scale.

**Q32. Why are `/health` and `/ready` two separate endpoints instead of one?**
**A.** They answer genuinely different questions for genuinely different consumers: `/health` ("should this process be restarted?" — for Render's own restart decision) must stay cheap and unconditional; `/ready` ("can this instance serve real requests right now?" — checks Supabase reachability) is for a human or a future load balancer.
**Why:** Conflating them would mean a transient Supabase blip (2 seconds) could cause Render to kill and restart a perfectly healthy process — turning a brief blip into a full cold-start, which is strictly worse.
**Follow-ups:** "Which endpoint should a monitoring/alerting tool watch?" (`/ready` for "is something actually wrong that a human should look at"; `/health` isn't useful for alerting since it's unconditional by design.)
**Tradeoffs:** `/ready` currently has no real consumer (single instance, no load balancer) — built ahead of actual need, but cheaply, and the distinction itself already prevents a real misconfiguration risk.
**Common mistakes:** Wiring a platform's restart-decision health check to a dependency-aware endpoint — exactly the mistake this two-endpoint design avoids.
**Better elsewhere when:** N/A — this liveness/readiness distinction is standard practice (it's literally the Kubernetes model) independent of whether you actually run on Kubernetes.

**Q33. Why JSON-line structured logs instead of keeping the original `[tag] message` console format?**
**A.** JSON lines are machine-queryable — greppable by field (`correlationId`, `sessionId`, `level`) — which matters once there's any real log volume; the old format was only human-skimmable in a live terminal, with no structure a log aggregator could parse.
**Why:** Render's free tier gives stdout capture and nothing else — no APM. Structured lines are what would let any log aggregator you eventually point at that stream (Datadog, Better Stack, even `jq` over a downloaded file) actually query it, without touching a single call site later.
**Follow-ups:** "Isn't JSON harder to read in a raw terminal during local dev?" (Yes, a real, accepted cost — mitigated by most terminal log viewers/tools that can pretty-print JSON lines, and by the fact local dev rarely needs to grep at volume the way production does.)
**Tradeoffs:** Less pleasant to eyeball raw in a terminal; more valuable at any real log volume or once a real log pipeline exists.
**Common mistakes:** Optimizing logs purely for "what's nice to read while developing" without considering what's actually queryable in production.
**Better elsewhere when:** N/A — the tradeoff direction (structure > raw readability) only gets more favorable with scale, never less.

---

## Category 9 — Testing

**Q34. `apps/api` had zero tests before this pass. Why prioritize `config.ts` and `rateLimit.ts` first?**
**A.** Both are pure logic with real, checkable failure modes and no I/O dependency to fake — the highest-value, lowest-cost tests to write first. `rateLimit.ts`'s test actually caught a real, shippable bug (the IPv6 vector) during the very act of writing it.
**Why:** The philosophy followed throughout this codebase is "test the riskiest new pure logic," not "chase a coverage percentage" — these two files were the newest, most security/correctness-relevant pure logic added.
**Follow-ups:** "What would you test next, in priority order?" (The job queue's claim/settle compare-and-swap logic and the optimistic-lock conflict path — both need a database test double, a bigger lift, correctly sequenced after the cheaper wins.)
**Tradeoffs:** Broad route-level coverage is still zero — a real, named gap, not hidden by the presence of these two good tests.
**Common mistakes:** Treating "we added tests" as equivalent to "we have adequate coverage" — two well-chosen test files is a good start, not a finish line, and this doc says so explicitly.
**Better elsewhere when:** A team with more bandwidth would reasonably parallelize: pure-logic tests AND begin the integration-test harness investment simultaneously.

**Q35. Describe the fake-timers bug encountered while testing `LLMProvider`, and why the fix touched production code.**
**A.** `vi.useFakeTimers()` combined with `Promise.race` (used inside `withTimeout`) produced flaky "unhandled rejection" warnings that failed the overall test run despite every assertion passing. The fix made retry/backoff/timeout/circuit thresholds constructor-injectable, so tests use REAL timers with millisecond-scale delays instead of fighting the fake-timer/Promise.race interaction.
**Why:** This is a legitimate case of production code changing FOR testability — dependency injection instead of hardcoded module constants — not a workaround or a compromise; the production defaults are unchanged (the constants are still exported and used when no override is given).
**Follow-ups:** "Was there an alternative that DIDN'T touch production code?" (Restructuring the test to avoid `Promise.race` timing edge cases entirely with more careful fake-timer sequencing was attempted first and proved fragile; the constructor-injection approach was more robust AND happened to be a genuine design improvement, not just a test workaround.)
**Tradeoffs:** A slightly larger `LLMProvider` constructor signature (an optional options object) for a real gain in test reliability.
**Common mistakes:** Treating test flakiness as something to work around IN the test file only, missing when the actual fix belongs in the production code's design (testability as a first-class design concern, not an afterthought).
**Better elsewhere when:** N/A — this lesson (real timers with fast, injectable delays > fighting fake timers) generalizes to any retry/backoff logic under test.

---

## Category 10 — Performance

**Q36. Describe the base64 audio regression, and why it was dangerous specifically for THIS system's design.**
**A.** `processTranscribe()` was at one point changed to download the full audio file into the API process, base64-encode it (+33% size), and embed it as a `data:` URL in the JSON body sent to the ASR vendor — instead of passing a signed Storage URL the vendor fetches directly.
**Why it was dangerous specifically here:** the job runner's ENTIRE design (`CONCURRENCY=1`) rests on the assumption of "one audio buffer in flight" bounding memory on a small free-tier instance — this regression violated that assumption for every transcription, and additionally risked hitting request-body-size limits at the HTTP gateway layer for longer recordings.
**Follow-ups:** "How was this found?" (Not by a test — by reading the code with a specific question in mind: "does this respect the memory-bounding design the surrounding comments claim?" — a reminder that correctness tests don't catch NON-functional regressions like memory footprint.)
**Tradeoffs:** None — this was a straightforward bug with no competing consideration; the fix (revert to signed URL) has no downside.
**Common mistakes:** Assuming a test suite would have caught this — it wouldn't have, since the output (a correct transcript) was unchanged; only the cost/memory profile regressed.
**Better elsewhere when:** N/A.

**Q37. Why is the "~19s median" latency number used instead of the "155s average" from the same measurement?**
**A.** The mean was heavily skewed by a handful of outliers (largely from the base64 regression above, plus a few dev/test artifacts) — the median is the honest, representative statistic for typical-case performance when outliers exist and their cause isn't yet fully characterized.
**Why:** This choice — and stating explicitly why the mean was rejected — is itself a demonstration of statistical honesty that matters more in an interview than the specific number; it directly follows from this project's own prior mistake (fabricated, un-derived stats on the landing page) being corrected.
**Follow-ups:** "At what point would you also want p95/p99, not just median?" (Once there's enough real traffic that tail latency (a slow 5% of requests) matters for user experience — not yet meaningful at 17 total measured sessions.)
**Tradeoffs:** Median hides the existence of a slow tail — acceptable for a headline stat, insufficient for real production monitoring, where percentile distributions matter more.
**Common mistakes:** Reporting an average without checking whether the underlying distribution has outliers that make the average misleading.
**Better elsewhere when:** With enough real traffic, a full percentile distribution (p50/p95/p99) told alongside sample size is more informative than any single number.

---

## Category 11 — Deployment & Operations

**Q38. Why does config validation run at boot instead of relying on the deploy platform's health check to catch misconfiguration?**
**A.** A health check only reveals a problem AFTER the process has already started and (in this app's case) `/health` is unconditional — a misconfigured process would report itself healthy. Fail-fast config validation prevents the process from ever reaching `app.listen()` at all if configuration is invalid, so there's no window where a broken instance looks healthy.
**Why:** These operate at different points in the timeline — config validation is a pre-condition for starting; health checks monitor an already-started process. Relying on health checks alone would only ever catch config problems that happen to manifest as a request failure, not immediately and not comprehensively.
**Follow-ups:** "What's a config error that WOULDN'T be caught by a health check but IS caught by fail-fast validation?" (An invalid `ASR_PROVIDER` value with no corresponding vendor key — the process would start fine, `/health` would report `{ok:true}`, and the failure would only surface on the first real transcription attempt, potentially hours later.)
**Tradeoffs:** None significant — validating config at boot is close to a pure win.
**Common mistakes:** Treating health/readiness checks as sufficient for catching all classes of misconfiguration.
**Better elsewhere when:** N/A — fail-fast startup validation is correct practice regardless of scale.

**Q39. The backup script and its GitHub Action exist, but the Action can't actually run yet. Why ship it in that state?**
**A.** The script and workflow are complete and correct; what's missing is the `SUPABASE_SERVICE_ROLE_KEY` repository secret, which was deliberately NOT added on the repository owner's behalf — adding a live, powerful credential to CI secrets is a decision only the credential's owner should make explicitly.
**Why:** There's a real difference between "built the capability" and "activated it with live credentials," and conflating them (silently adding secrets) would be presumptuous and risky if done without the owner's direct action.
**Follow-ups:** "What would you tell someone reviewing this who says 'this backup system doesn't even work'?" (It's fully built and tested against the API pattern used elsewhere in the repo — activating it is a one-time, one-line secret addition, clearly documented, not a missing engineering effort.)
**Tradeoffs:** The backup capability provides zero actual protection until the secret is added — a real, disclosed gap between "built" and "operational."
**Common mistakes:** Conflating "I wrote the automation" with "the automation is running" — these are different claims, and interviews reward being precise about which one you're making.
**Better elsewhere when:** N/A — this caution about credential handling is appropriate at any scale.

**Q40. Why does `/health` NOT check database connectivity, but `/ready` does — walk through the actual risk if you got this backwards?**
**A.** If `/health` (which Render uses to decide whether to KILL and restart the process) checked Supabase and Supabase had a 2-second blip, Render would restart a perfectly healthy process — turning a transient dependency issue into an actual outage (a cold start takes longer than the blip would have).
**Why:** This is the single clearest illustration in this codebase of why liveness and readiness must be different checks with different consumers — getting them backwards actively makes reliability worse, not just "less informative."
**Follow-ups:** "Is there a real load balancer using `/ready` today?" (No — built ahead of need, since the distinction itself is cheap and prevents a real misconfiguration risk regardless of whether a load balancer exists yet.)
**Tradeoffs:** None — this is a correctly-designed pair with no real downside.
**Common mistakes:** "Make the health check smarter" sounds like an obvious improvement but can make an system LESS reliable if it's the wrong check being made smarter.
**Better elsewhere when:** N/A.

---

## Category 12 — Engineering Judgment (Staff-level / behavioral)

**Q41. Tell me about a time you found a real bug while building a safety mechanism, not while looking for bugs.**
**A.** Three real examples from this exact codebase: building the session state machine surfaced that the "abandon" endpoint had no precondition on current status, letting a signed-off session be abandoned; writing the fail-fast config validator surfaced that `render.yaml`'s blueprint defaults to `ASR_PROVIDER=mock`, a silent-fake-transcript risk; writing the rate-limiter's test surfaced an IPv6 bypass vector flagged by the library itself.
**Why this is a strong answer:** it demonstrates that rigor in BUILDING correctly (not a separate "bug hunt" phase) is itself a bug-finding technique — asking "what should the allowed transitions be?" or "what happens if this env var is wrong?" surfaces real gaps that a code review looking for "bugs" in the abstract might not.
**Follow-ups:** "Could you have found these WITHOUT building the mechanism, just by code review?" (Possible in principle, but less likely in practice — the mechanism-building process forces you to enumerate the complete state space (all transitions, all env vars, all key-generation edge cases), which a general "does this look right" review doesn't force.)
**Tradeoffs:** N/A — this is a description of a working method, not a tradeoff.
**Common mistakes:** Treating "testing"/"safety mechanisms" and "bug-finding" as separate activities rather than recognizing the former is often a more effective version of the latter.
**Better elsewhere when:** N/A.

**Q42. How do you decide what NOT to build, in a way that isn't just "keeping things simple"?**
**A.** Name the SPECIFIC problem a piece of infrastructure solves, then check whether THIS system, at its ACTUAL current measured scale, has that problem. Kafka solves multi-consumer fan-out at very high throughput; this system has one consumer and ~17 measured sessions total — not needed, and the reasoning is checkable, not a vibe.
**Why this is a strong answer:** "keep it simple" is a slogan; "here's the specific failure mode X infrastructure solves, and here's why we don't have that failure mode yet, measured" is an argument a Staff engineer can defend under scrutiny.
**Follow-ups:** "What's the actual measured trigger that would change your mind about Kafka/K8s/Redis Cluster here?" (See [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md)'s "what's deliberately NOT built" table and [FUTURE_SCALING.md](./FUTURE_SCALING.md) — each has a named, checkable trigger, not "if we get big.")
**Tradeoffs:** Requires actually knowing your system's real numbers (capacity estimate, current load) rather than reasoning in the abstract — more work up front, much stronger under interview pressure.
**Common mistakes:** Saying "we don't need Kubernetes because we're small" without being able to say what specific problem Kubernetes solves that you've confirmed you don't have.
**Better elsewhere when:** N/A — this reasoning method applies at every scale, including deciding TO adopt heavier infrastructure once the numbers say so.

**Q43. Describe the fabricated-content incident on the landing page. Why does this belong in a systems-engineering interview at all?**
**A.** The landing page claimed named-hospital partnerships (Apollo, Max, Fortis, Manipal, Medanta) that didn't exist, fabricated doctor testimonials with invented quotes/stats, and a false "ISO 27001 Certified" badge. Flagged (twice) during a review, then fixed: fabricated sections deleted, badges replaced with true claims already verifiable elsewhere in the same codebase (the append-only consent log, DPDP-ready design).
**Why this belongs here:** engineering judgment isn't only about retry logic and state machines — it includes recognizing when a claim (a stat, a certification, a testimonial) has no verifiable basis and saying so, even under pressure to make something look more impressive. The same discipline that says "median, not the misleading mean" (Q37) is the discipline that says "delete the fake customer quotes."
**Follow-ups:** "What would you have done if you'd written that page yourself, under deadline pressure?" (The honest answer: the same fix, just earlier — the specific trigger here was a direct, explicit question ("is this production ready") that prompted a full review; the lesson is to ask that question of your own work proactively, not wait to be asked.)
**Tradeoffs:** Removing the fabricated sections shrank the page's perceived "polish" (impressive-sounding stats, social proof) in exchange for everything remaining on the page being true and defensible.
**Common mistakes:** Treating marketing copy as outside an engineer's purview/responsibility — on a project you're presenting as your own engineering work, false claims anywhere in the repo undermine trust in all of it, including the genuinely good engineering.
**Better elsewhere when:** N/A — this standard (no unverifiable claims) should hold regardless of project stage or audience.

**Q44. What would you do differently if you were starting this project over, knowing what you know now?**
**A.** Build the session state machine and fail-fast config validation FIRST, before any feature work — both are cheap, and both this pass's real bugs (signed-off-session-abandonment, mock-in-prod risk) were only found once those mechanisms were built; building them earlier would have caught the underlying gaps (unchecked status transitions, unvalidated config) before they had time to accumulate other code depending on the unsafe behavior.
**Why this is a strong answer:** it's specific and shows genuine reflection, not a generic "I'd write more tests" — it identifies which TWO mechanisms, in what order, based on what they demonstrably caught.
**Follow-ups:** "What would you NOT change?" (The provider-abstraction pattern's SELECTIVE application — resisting the urge to wrap everything, e.g. not building a `DatabaseProvider` for the one-and-only Postgres client — was a good judgment call from the start, not a regret.)
**Tradeoffs:** Hindsight is easier than foresight — acknowledging that these two mechanisms were more visibly valuable AFTER seeing what they caught, not necessarily obvious to prioritize first without that hindsight.
**Common mistakes:** Giving a vague "I'd be more careful" answer instead of naming specific, falsifiable priorities.
**Better elsewhere when:** N/A.

---
**Next:** [MANAGER_PRESENTATION.md](./MANAGER_PRESENTATION.md) for the non-technical framing of this same material, or back to [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) for the 50-scenario reference these questions draw from.
