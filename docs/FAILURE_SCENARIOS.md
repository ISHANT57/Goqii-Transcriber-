# Failure Scenarios

**Audience:** engineers, SREs, interview prep for "tell me about a failure mode." **Prerequisites:** [ARCHITECTURE.md](./ARCHITECTURE.md). **Reading time:** ~30 min (reference document — not meant to be read linearly).
**Related:** [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) (the mechanisms referenced below) · [OPERATIONS.md](./OPERATIONS.md) (runbooks) · [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) (the real ones, narrated)

50 realistic failure scenarios, organized by subsystem. Scenarios marked **[REAL]** actually occurred and were found/fixed during this project's engineering passes — not hypothetical, independently more credible in an interview than a purely theoretical list. Scenarios marked **[DESIGNED-FOR]** never occurred but are explicitly what a mechanism in this codebase exists to handle.

**Column key:** Detection = how you'd know it's happening · Impact = what a doctor/patient experiences · Recovery = what happens automatically · Prevention = what stops it recurring · Current = this repo's actual mechanism · Enterprise = what a fleet-scale system adds on top.

---

## A. Recording & client-side (1–8)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 1 | Browser tab crashes mid-recording | Doctor reopens the app | Would lose the whole consultation | IndexedDB has every chunk already saved pre-upload | `RecordingPanel.tsx` saves to IDB **before** attempting upload | Same pattern; add telemetry on crash frequency |
| 2 | Network drops mid-recording | Upload requests start failing | Chunks queue locally | `uploadChunk()` retries 3x with backoff; failed chunks stay `uploaded:false` in IDB, retried on `online` event | Client-side retry + IDB persistence | Background sync API / service worker queue |
| 3 | Laptop battery dies mid-recording | N/A — process just stops | Same as #1 | Same as #1 (chunks already in IDB) | Same | N/A — client-side, same regardless of scale |
| 4 | Doctor closes tab during chunk upload | `beforeunload` fires | Risk of losing the in-flight chunk | `beforeunload` handler warns if `dirty`; IDB already has the chunk saved | `RecordingPanel.tsx` beforeunload guard | Same |
| 5 | Microphone permission revoked mid-session | `getUserMedia` throws | Recording stops silently otherwise | Error surfaced in UI ("Microphone unavailable") | try/catch around `start()` | Same |
| 6 | IndexedDB quota exceeded (very long/many sessions) | IDB write throws | New chunks fail to persist locally | **[DESIGNED-FOR, not automatically handled]** — `clearSession()` runs after successful finalise, bounding growth, but no quota-exceeded UI path exists today | Partial — bounded by cleanup, not by a quota check | Explicit quota monitoring + user-facing warning |
| 7 | `MediaRecorder` emits an empty/corrupt chunk | `e.data.size === 0` | A gap in the assembled audio | `handleData()` explicitly skips zero-size chunks | Guard clause in `RecordingPanel.tsx` | Same |
| 8 | Doctor's consultation exceeds 60 minutes | `elapsedMs >= MAX_RECORDING_MS` | Recording would grow unbounded otherwise | Auto-stop at the cap, with a warning banner at 55 min | `RECORDING_WARNING_MS`/`MAX_RECORDING_MS` in `packages/shared/src/db/types.ts` | Same — this is a deliberate product bound, not a scaling concern |

## B. Upload, finalise, storage (9–15)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 9 | Chunk upload fails repeatedly (flaky network) | 3 retry attempts all fail | `consecutiveFailuresRef` climbs | `uploadPaused` UI flag after 3 failures; chunk stays pending in IDB, retried on reconnect | `uploadChunk()` in `RecordingPanel.tsx` | Same |
| 10 | Chunks non-contiguous at finalise (one missing) | `finalise-audio` checks `0..max` for gaps | Assembly would silently skip audio | `409` with `missingIndices` returned to client | `sessions.ts` finalise-audio route | Same |
| 11 | Storage unreachable during finalise | `audioStorage.download()`/`.upload()` throws | Finalise fails | `HttpError(500)`, session stays `recording`/`audio_uploaded`, doctor can retry the action | Explicit try/catch per call | Retry with backoff on the finalise step itself (currently a single attempt) |
| 12 | Signed URL expires before ASR provider fetches it | ASR vendor gets a 403 on the audio URL | Transcription fails | `ASRTransientError` classification → provider-level retry re-signs implicitly (new signed URL each `processTranscribe` attempt) | `SIGNED_URL_TTL_SECONDS = 900` (15 min) — ample margin over typical vendor fetch time | Same |
| 13 | Assembled audio exceeds the storage size limit | Upload rejected by Storage | Finalise fails for an unusually long session | Bounded structurally: `MAX_RECORDING_MS` (60 min) × 32kbps ≈ 14.4MB, well under the 50MB bucket limit ([migration 0012](../supabase/migrations/0012_storage_size_limit.sql)) | Capacity planning, not runtime handling | Same — this is a capacity guarantee, not a failure path |
| 14 | Two chunk-index uploads race (same index twice) | Concurrent `POST /chunks` for the same `chunkIndex` | Would risk a corrupted assembled file | `upsert` with `onConflict: session_id,chunk_index` — idempotent overwrite | DB-level upsert | Same |
| 15 | Orphaned storage objects after a failed cascade delete | Manual audit / storage cost creep | Wasted storage, DPDP erasure ambiguity | DB delete (transactional RPC) runs first; storage cleanup is best-effort *after* — worst case is an orphaned blob, never orphaned DB rows | [migration 0018](../supabase/migrations/0018_transactional_deletes.sql) ordering | Scheduled storage-vs-DB reconciliation job |

## C. ASR pipeline (16–22)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 16 | ASR vendor gateway 502 (documented GOQii Vertex behavior at ~30s) | HTTP 5xx from vendor | Transcription delayed | `ASRTransientError` → 2 retries, 5s/10s backoff, then job-queue retry | `ASRProvider.transcribe()` | Same + provider fallback |
| 17 | ASR vendor auth key expired/revoked | HTTP 401/403 | Transcription fails for every session | `ASRPermanentError` — no wasted retries; session → `transcription_failed` immediately | Error classification in each provider | Alert on first permanent-auth failure (not built — see [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) gap list) |
| 18 | ASR vendor rate limit (429) | HTTP 429 | Transcription delayed under load | `ASRTransientError(RATE_LIMIT)` → retried with backoff | Same mechanism as #16 | Provider-side quota monitoring/alerting |
| 19 | Audio format rejected by vendor | HTTP 400/415/422 | Transcription fails | `ASRPermanentError(INVALID_AUDIO)` — no retry (retrying won't fix a format problem) | Classification per provider | Format validation client-side before upload |
| 20 | ASR returns no intelligible speech | Vendor-specific sentinel (e.g., GOQii Vertex returns literal `"NONE"`) | Doctor would get a fabricated or empty note otherwise | Treated as a **hard, permanent** failure — "No intelligible speech detected," not silently passed to the LLM | `goqiivertex.ts` — deliberate clinical-safety choice, documented in-code | Same — this is a correctness choice, not a scale one |
| 21 | ASR misassigns speaker order (doctor labeled as patient) | Doctor notices during review | Confusing transcript, but not silently wrong data | "Swap doctor / patient" one-click fix in `ReviewEditor.tsx` | Manual correction UI, not automatic detection | Voice-print-based speaker ID (a real ASR-quality investment, not a resilience pattern) |
| 22 | `ASR_PROVIDER=mock` accidentally active in production **[REAL — the exact footgun `render.yaml`'s blueprint default creates]** | Loud boot-time warning if `process.env.RENDER` is set | **Silently fabricated transcripts served to real doctors** | Fail-fast config (`config.ts`) prints an impossible-to-miss warning; doesn't hard-fail because mock is legitimate for local dev | `loadConfig()` — see [PRODUCTION_ENGINEERING.md §8](./PRODUCTION_ENGINEERING.md) | A staging/production environment flag that *does* hard-fail on `mock` |

## D. LLM / note generation (23–30)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 23 | Gemini 503 during a traffic burst **[REAL — the exact bug this pass fixed]** | HTTP 5xx from Gemini SDK | Before the fix: session stuck `note_failed`, needed a manual doctor retry, for a 2-second blip | `LLMTransientError` → 2 retries (3s/6s) → job-queue retry (3 attempts, backoff) — fully self-healing now | `geminiProvider.ts`, `LLMProvider.ts` | Same + a second LLM vendor fallback |
| 24 | Gemini API key invalid/rotated | HTTP 401/403 | All note generation fails | `LLMPermanentError(AUTH_FAILURE)` — immediate, no wasted retries | Classification in `geminiProvider.ts` | Key-rotation runbook + alert on first occurrence |
| 25 | Transcript exceeds Gemini's context window (very long consultation) | HTTP 400/413 matching a context-length message | Note generation fails for that session | `LLMPermanentError(CONTEXT_LENGTH_EXCEEDED)` | Same file | Chunked/summarized transcript pre-processing for long sessions |
| 26 | Model returns free text instead of calling the tool | `result.args == null` | Would silently produce no structured note | One retry with an explicit "you must call the function" instruction; then `NoteFailedError` if still no tool call | `generateValidated()` in `processor.ts` | Same |
| 27 | Model's tool-call args fail zod validation twice | `schema.safeParse` fails both attempts | Would silently corrupt the DB with malformed data otherwise | Terminal `NoteFailedError` with the validation errors attached — never written to the DB | `generateValidated()` | Same |
| 28 | Model hallucinates content not present in the transcript | Not automatically detectable at the infra layer | Clinically dangerous (fabricated symptoms/meds) | Mitigated at the **prompt** layer — system prompts explicitly forbid inference/invention (see `SOAP_SYSTEM_PROMPT`, and the ASR-side sentinel in #20) — this is a prompt-engineering/product-safety control, not a retry pattern | Documented, not infrastructurally enforced | Automated groundedness-checking (compare generated claims against transcript spans) |
| 29 | Circuit breaker opens on a real but short-lived blip (false positive) | Subsequent calls fail fast with `CircuitOpenError` even though the provider recovered seconds later | A few requests fail slightly earlier than strictly necessary during the `resetTimeoutMs` window | Half-open probe after 30s automatically re-tests and closes on success | `CircuitBreaker.getState()` | Same — this is an inherent, accepted tradeoff of any breaker, not a bug |
| 30 | Prescription extraction (call 2) fails, but the SOAP note (call 1) succeeded | Inner try/catch around the prescriptions-only step | Doctor gets a valid note with no auto-extracted Rx, must add manually | Explicitly **non-fatal** — note advances to `draft` regardless, `failure_reason` flags the partial failure | `processGenerateNote()`'s prescriptions block | Same — deliberate degrade-gracefully design |

## E. Job queue & concurrency (31–38)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 31 | API process crashes mid-job | Job row stuck `running` | Session appears stuck | `recoverOrphaned()` resets all `running` → `pending` at next boot | `jobs.ts` | Same, though a fleet would use a broker's native visibility timeout instead |
| 32 | Render restarts the instance (deploy) while jobs are active | Same as #31 | Same as #31 | Same as #31 | Same | Blue/green deploy avoids this entirely (old instance drains before new one takes traffic) |
| 33 | A job hangs on a network call that never resolves (process stays alive) **[DESIGNED-FOR — the gap `recoverOrphaned()` alone can't cover]** | Job `running` longer than `JOB_LEASE_MS` (5 min) | Session appears stuck, `recoverOrphaned()` wouldn't help (process never restarted) | `reapStuckJobs()` — runs every 10s poll, resets leases older than 5 min | `jobs.ts` — added this pass | Same pattern; a broker's visibility timeout is the managed equivalent |
| 34 | Two processes try to claim the same pending job | Concurrent `claimNext()` calls | Would double-process a session without a guard | `UPDATE ... WHERE status='pending'` — a real compare-and-swap; the loser gets 0 rows affected | `claimNext()` in `jobs.ts` | Same — already correct for >1 instance |
| 35 | A job keeps failing and retrying without ever settling | `attempts` climbs toward `max_attempts` | Doctor sees "processing" indefinitely if not bounded | Bounded: `max_attempts=3`, backoff capped at 60s, then marked `failed` permanently | `settle()` in `jobs.ts` | Dead-letter queue for manual inspection of permanently-failed jobs |
| 36 | Job exhausts all retries | `job.attempts >= job.max_attempts` | Session must reach a doctor-visible terminal state | `forceSessionFailureFromCurrentStatus()` — the **only** place a session is forced into a terminal failure status, precisely so earlier retries don't flash a scary state | `settle()`'s `else` branch | Same + paging a human via a real `NotificationProvider` |
| 37 | Two browser tabs edit the same note concurrently | `updated_at` mismatch on `UPDATE` | Would silently clobber one tab's edits otherwise | `409 Conflict`, client shown "changed elsewhere, reload" | Optimistic lock, [migration 0017](../supabase/migrations/0017_notes_optimistic_locking.sql) | Same at any scale — this is a correctness pattern |
| 38 | A manual retry races an in-flight job for the same session | Session status doesn't match the expected `from` state | Would risk an illegal/overlapping transition | `assertSessionTransition()` + compare-and-swap write reject the race | `sessionStateMachine.ts` + `processor.ts`'s `setStatus` | Same |

## F. Database & data integrity (39–44)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 39 | Cascade delete fails partway through | Postgres function raises inside the transaction | Would leave orphaned partial state with separate calls | Whole function rolls back atomically — either fully deleted or fully intact | [migration 0018](../supabase/migrations/0018_transactional_deletes.sql) | Same at any scale — single-database ACID |
| 40 | A migration is applied out of order | Schema mismatch errors at runtime | App fails unpredictably | Prevention, not recovery: migrations are numbered and additive-only, documented to apply in order | Convention + `ALL_MIGRATIONS.sql` combined file | A migration framework (e.g. `sqitch`, Supabase CLI's own tracking) enforcing order |
| 41 | An RLS policy is misconfigured, risking cross-doctor data leak | Would only matter for **direct** client access — the API's service-role key bypasses RLS entirely | Low current risk (app-enforced ownership is the real gate) but RLS is defense-in-depth | Ownership checks in every route (`getOwnedSession`, etc.) are the *primary* control; RLS is a second, independent layer | [migration 0010](../supabase/migrations/0010_rls.sql) + every route's ownership check | Regular RLS policy audits/tests |
| 42 | An attempt to `UPDATE`/`DELETE` a `consent_log` row | Trigger fires | Would undermine the entire audit-trail guarantee | Postgres trigger raises an exception unconditionally — append-only is a DB-level invariant, not an application convention | `consent_log_immutable()` trigger, [migration 0009](../supabase/migrations/0009_consent_log.sql) | Same — this is correct at any scale |
| 43 | Optimistic-lock false positive (legitimate single-writer save rejected) | Would show as an unexpected 409 | Doctor confused by a conflict that wasn't really concurrent | Not observed as a real issue — `updated_at` is a DB-server timestamp, not client-clock-dependent, so clock skew isn't a factor | DB-generated token, not client-generated | N/A |
| 44 | A retried "transcribe" job inserts a duplicate transcript | Would create two `transcripts` rows for one session | Confusing history, wasted ASR cost | Idempotency guard: `processTranscribe` checks for an existing transcript *before* re-transcribing, resumes at note generation instead | `processor.ts` — pre-existing, verified during the audit | Same |

## G. Auth, security, rate limiting (45–48)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 45 | A stolen/leaked JWT is reused | Not detectable from the token alone (short-lived by design) | Unauthorized access until expiry | JWT expiry bounds the window; `requireAuth` verifies signature + expiry every request | `authToken.ts` | Token revocation list / short-lived tokens + refresh rotation |
| 46 | Rate-limit bypass via IPv6 address cycling **[REAL — caught by writing the test]** | `express-rate-limit`'s own construction-time validator flagged it | An attacker could exceed the 600/min or 20/min budget by varying insignificant IPv6 bits | Fixed with the library's `ipKeyGenerator` helper, which normalizes to a fixed subnet | `rateLimit.ts` | Same — this fix is correct at any scale |
| 47 | A doctor (or client bug) tries to abandon a signed-off session **[REAL — found while building the state machine]** | `canTransitionSession(current, "abandoned")` returns false | Would silently undo a legally-attributable sign-off | `409`, transition rejected | `sessions.ts` abandon route + `sessionStateMachine.ts` | Same |
| 48 | A re-authentication token is replayed at sign-off | `iat` claim older than `REAUTH_MAX_AGE_SECONDS` (300s) | Would let a stale re-auth proof stand in for a fresh one | Rejected — "re-authentication has expired" | `verifyReauth()` in `sessions.ts` | Same |

## H. Deployment, operations, frontend (49–50, plus the two most instructive real ones)

| # | Failure | Detection | Impact | Recovery | Current implementation | Enterprise addition |
|---|---|---|---|---|---|---|
| 49 | `NEXT_PUBLIC_API_URL` set with a trailing slash **[REAL]** | Browser console: `Failed to load resource: 404` on every API call, double-slash visible in the URL | Entire app broken in production (every API call 404s) | `getApiUrl()` now strips a trailing slash from the env var at the source, regardless of how it's set | `apps/web/src/lib/api.ts` | Same fix; a CI check validating deployed env vars would catch it earlier |
| 50 | The landing page contains fabricated customer testimonials and a false ISO 27001 certification claim **[REAL — found and fixed during this project's own review]** | Manual review, prompted by a direct question ("is this production ready") | Reputational and legal risk (false association with named real hospitals, a false formal-certification claim) — the single thing most likely to make a technical reviewer distrust everything else in the codebase | Fabricated sections deleted outright; badges replaced with true, verifiable claims | `apps/web/src/app/page.tsx` | A content-review checklist as part of any pre-launch process — "does every claim on this page have a real source" |

---

## Lessons that generalize across all 50

1. **Real bugs were found by building the safety mechanism, not by staring at the code.** #22 (mock-in-prod), #47 (abandon-a-signed-off-session), and #46 (IPv6 bypass) were all discovered *while implementing* the fail-fast config check, the state machine, and the rate-limit test, respectively — not by a separate bug hunt. This is a repeatable interview point: rigor in *building* the mechanism finds bugs a code review alone wouldn't.
2. **The most dangerous failures are silent ones.** #22 (fake transcripts), #37 (silently clobbered edits), #39 (partial delete) — none of these crash anything; they corrupt data quietly. Every fix above converts a silent failure into either a loud one (a 409, a boot-time warning) or an automatically-recovered one.
3. **"Non-fatal" is a deliberate design choice, not an oversight, when used correctly.** #30 (prescription extraction failing shouldn't block the SOAP note) is the right instinct; #22 (mock ASR should never be silently non-fatal in production) is the wrong place to apply it. The skill is telling these apart.

---
**Next:** [SECURITY.md](./SECURITY.md) for the security-specific deep dive, or [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) for how the real ones above were actually found, in order.
