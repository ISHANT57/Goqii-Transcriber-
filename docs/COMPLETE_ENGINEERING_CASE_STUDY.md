# The Complete Engineering Case Study
### Gooqi Health Transcriber — Production Engineering, End to End

This is the entire `docs/` knowledge base combined into one file, in reading order, for anyone who wants it as a single document (or the accompanying PDF, `COMPLETE_ENGINEERING_CASE_STUDY.pdf`).

## Table of Contents

1. [Project Overview](#project-overview)
2. [Architecture](#architecture)
3. [System Design](#system-design)
4. [Production Engineering](#production-engineering)
5. [MVP vs. Production](#mvp-vs-production-where-this-repository-sits)
6. [Design Decisions](#design-decisions)
7. [Failure Scenarios](#failure-scenarios)
8. [Security](#security)
9. [Performance](#performance)
10. [Operations](#operations)
11. [Testing Strategy](#testing-strategy)
12. [Interview Guide](#interview-guide-every-concept-taught-from-zero)
13. [Interview Q&A Master](#interview-qa-master)
14. [Manager Presentation](#manager-presentation)
15. [Learning Journey](#learning-journey)
16. [Future Scaling](#future-scaling-1-user-1000000-users)
17. [Glossary](#glossary)

---



# Project Overview

**Audience:** anyone, first document to read. **Prerequisites:** none. **Reading time:** ~12 min.
**Related:** [ARCHITECTURE.md](#architecture) (how it's built) · [GLOSSARY.md](#glossary) (terms) · [MASTER_INDEX.md](./MASTER_INDEX.md)

---

## 1. The business problem

Indian outpatient consultations average 2–5 minutes. In that window the doctor simultaneously examines, diagnoses, prescribes, and writes notes — by hand, in a paper register or a fragmented EMR. The consequence, straight from this project's own PRD (`PRD.md`):

- Notes are incomplete, illegible, or reconstructed from memory after the patient leaves.
- Prescriptions are error-prone — dosage and duration frequently missing.
- No structured data means no audit trail, no continuity of care, no way to learn from history.
- The doctor is mentally overloaded; note-writing is pure overhead on top of clinical judgment.

Existing dictation tools assume American/British English. Real Indian clinical speech mixes English, Hindi, and Hinglish **within a single sentence** ("Rajesh ji, main aapko subah khali pet Pantocid likh raha hoon") — generic ASR word-error rates collapse on this. That gap is the reason this product exists, not a generic "AI note-taker" pitch.

## 2. Product vision

Record the consultation → transcribe it accurately across English/Hindi/Hinglish → generate a structured SOAP note and prescription → doctor reviews and signs off in under 60 seconds → patient gets a plain-language summary. Turn a 5-minute write-up into a fast review, not eliminate the doctor's judgment.

## 3. User journey (as implemented today)

```mermaid
flowchart LR
    A[Doctor logs in] --> B["New Session:\npatient name + consent"]
    B --> C[Record consultation\naudio, chunked]
    C --> D[Finalise audio]
    D --> E[Transcription\nASR provider]
    E --> F[SOAP + Rx generation\nGemini]
    F --> G[Doctor reviews\n& edits draft]
    G --> H[Sign off\nstep-up re-auth]
    H --> I[Visit summary\ngenerated for patient]
    I --> J[Patient history\nsearchable, analytics]
```

Every arrow above is a real, traceable code path — see [ARCHITECTURE.md §Recording lifecycle / Queue lifecycle](#architecture) for the exact files and functions.

## 4. Functional requirements (delivered)

| # | Requirement | Where implemented |
|---|---|---|
| F1 | Doctor auth (email/password + OTP) | Supabase Auth, `apps/web/src/app/login` |
| F2 | Hard consent gate before recording | `POST /api/sessions`, [migration 0009](../supabase/migrations/0009_consent_log.sql) |
| F3 | Crash-safe chunked audio recording | `apps/web/src/components/recording/RecordingPanel.tsx` |
| F4 | Speaker-labelled transcription, swappable provider | `packages/shared/src/asr/*` |
| F5 | Structured SOAP note + prescription extraction | `apps/api/src/lib/processor.ts`, Gemini via `LLMProvider` |
| F6 | Doctor review, edit, autosave | `apps/web/src/components/review/ReviewEditor.tsx` |
| F7 | Attributable digital sign-off | `POST /sessions/:id/signoff`, step-up re-auth |
| F8 | Plain-language patient visit summary | `processGenerateSummary`, `visit_summaries` table |
| F9 | Patient directory + visit history | `apps/api/src/routes/patients.ts` |
| F10 | Follow-up reminders | `GET /api/reminders`, `clinical_notes.follow_up_date` |
| F11 | Allergy/prescription safety warning | `apps/web/src/lib/drugSafety.ts` (advisory, never blocking) |
| F12 | Practice analytics (visits/week, top diagnoses, top drugs) | `apps/api/src/routes/analytics.ts` |
| F13 | Note templates ("macros") | `apps/api/src/routes/templates.ts` |
| F14 | DPDP data erasure (audio-only) | `POST /sessions/:id/erase-audio` |
| F15 | Hard delete (full cascade) | `POST /sessions/:id` DELETE, transactional RPC |

## 5. Non-functional requirements

| Category | Requirement | Status |
|---|---|---|
| Reliability | Transcription/note generation survives a transient provider failure without manual intervention | ✅ retry + backoff + circuit breaker at both the provider and job-queue layer ([PRODUCTION_ENGINEERING.md](#production-engineering)) |
| Durability | A crashed/restarted API process must not silently lose queued work | ✅ Postgres-backed durable queue, orphan recovery, stuck-job reaper |
| Security | No cross-doctor data leakage | ✅ ownership checks in every route + RLS defense-in-depth ([SECURITY.md](#security)) |
| Compliance | Consent auditable and immutable | ✅ append-only `consent_log` (DB trigger) |
| Availability | — | ⚠️ single Render instance, cold starts after 15 min idle — **not** production-scale HA (see [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits)) |
| Observability | Trace one request/session across logs | ✅ correlation IDs + structured JSON logs (added this pass) |
| Test coverage | Business-critical logic is tested | ⚠️ pure-logic unit tests exist (state machine, circuit breaker, retry classification); **no route-level integration tests** — honest gap, see [TESTING_STRATEGY.md](#testing-strategy) |

## 6. Technology stack

| Layer | Choice | Why (one line — full reasoning in [DESIGN_DECISIONS.md](#design-decisions)) |
|---|---|---|
| Frontend | Next.js 15 (App Router), Tailwind, Radix primitives | SSR + client islands where needed; PWA via `serwist` |
| Backend | Express (Node 22), TypeScript | Simple, one process, easy to reason about for this scale |
| Database | Supabase Postgres | Free tier, RLS, Storage, Auth all bundled — no separate services to run |
| Auth | Supabase Auth (GoTrue), verified locally via JWKS | Removes a network round-trip per request |
| AI — ASR | Pluggable (`ASR_PROVIDER` env var): mock, AssemblyAI, Sarvam, Deepgram, Google Chirp, FasterWhisper, GOQii Vertex | Indian-language accuracy is the differentiator; must be swappable to bake off vendors |
| AI — LLM | Google Gemini 2.5 Flash, forced function-calling | Structured output (not free text) validated server-side with zod |
| Job queue | Postgres table (`processing_jobs`), no Redis | Free-tier appropriate; see [DESIGN_DECISIONS.md](#design-decisions) |
| Deployment | Render (API, free) + Vercel (web) | $0/month baseline |
| Monorepo | pnpm workspaces + Turborepo | Shared types/logic between API and web via `packages/shared` |

## 7. Folder structure

```
apps/
  web/              Next.js 15 — auth, recording, review, sign-off, history, analytics
  api/               Express REST API — sessions, chunked upload, job queue, note generation
  worker/            EMPTY — legacy from a pre-migration architecture (see note below)
packages/
  shared/            @gooqi/shared — ASR/LLM provider abstractions, resilience primitives,
                     cache/storage/queue/notification interfaces, Zod schemas, DB types
supabase/
  migrations/        0001–0018, applied in order (see ARCHITECTURE.md §Data lifecycle)
scripts/
  preflight.mjs      Verifies env + connectivity before `pnpm dev`
  backup.mjs         Manual DB export (see OPERATIONS.md)
docs/                This knowledge base
```

> **Documentation debt note:** the top-level `README.md` still describes an *earlier* architecture (`apps/worker`, BullMQ, Redis, Railway deployment). That migration happened (commit `30a4a9a "feat: migrate backend to in-process async tasks for Render free tier (no Redis/Worker)"`) but the README was never updated. `apps/worker/` is now an empty directory. **This documentation set (`docs/`) reflects verified current code, not the stale README.** Treat any conflict between `README.md` and `docs/` as: `docs/` wins. (Tracked as a fix — see [OPERATIONS.md](#operations).)

## 8. Architecture overview (one paragraph — full detail in ARCHITECTURE.md)

A doctor's browser talks to two independent deployments: the Next.js web app (Vercel) and the Express API (Render). The API is a **single process** that both serves HTTP requests and runs a background job loop in the same event loop — there is no separate worker process. Audio is chunked client-side, uploaded to Supabase Storage, assembled server-side, and handed to a swappable ASR provider; the resulting transcript goes through a two-call Gemini pipeline (SOAP note, then prescription extraction) behind a retry/circuit-breaker-wrapped `LLMProvider`. Every session's lifecycle is governed by an explicit, enforced state machine. See [ARCHITECTURE.md](#architecture) for the full request/recording/queue/storage/AI/data/error/recovery lifecycles.

## 9. Current capabilities vs. known limitations

**Capable of, today:**
- End-to-end consultation capture → structured note → sign-off → patient summary, for one doctor at a time, at real (if modest) scale.
- Surviving individual failures gracefully: a dropped connection mid-recording, a transient ASR/LLM outage, a process restart mid-job.
- Demonstrating (see [PRODUCTION_ENGINEERING.md](#production-engineering)) the *engineering patterns* production systems use, implemented with free-tier-appropriate tools.

**Known limitations (see [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits) and [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for the full evolution path):**
- Single instance, single region — no high availability.
- No route-level integration test suite.
- No APM/error-tracking service (structured logs to stdout only).
- Free-tier backup is a manual script + manual-dispatch GitHub Action, not automated PITR.
- `CONCURRENCY = 1` in the job runner — one background job processed at a time by design.

## 10. Roadmap (from the product's own `ProductRoadmapSection` on the landing page — real, not aspirational marketing)

| Status | Feature |
|---|---|
| Released | Offline/crash-safe recording with local sandbox sync |
| Released | Multi-speaker diarization |
| In progress | ICD-10/SNOMED coding suggestions |
| In progress | Native mobile app |
| Planned | HL7/FHIR EMR integration (Epic, Cerner, Athenahealth) |
| Planned | Regional Indian language expansion (Tamil, Telugu, Bengali, Marathi) |
| Future vision | Hospital operations analytics dashboard |
| Future vision | Wearable ambient mic integration |

---
**Next:** [ARCHITECTURE.md](#architecture) — how all of this is actually built.

---


# Architecture

**Audience:** engineers joining the project, reviewers. **Prerequisites:** [PROJECT_OVERVIEW.md](#project-overview). **Reading time:** ~25 min.
**Related:** [SYSTEM_DESIGN.md](#system-design) (diagrams-first companion) · [PRODUCTION_ENGINEERING.md](#production-engineering) (why each piece is built this way) · [GLOSSARY.md](#glossary)

---

## 1. High-Level Design

```mermaid
flowchart TB
    subgraph Browser
        WEB[Next.js web app\nVercel]
    end
    subgraph Render["Render (single instance, free tier)"]
        API[Express API\napps/api]
        JOBS["In-process job runner\n(same event loop as API)"]
        API <-.shares process.-> JOBS
    end
    subgraph Supabase["Supabase (free tier)"]
        PG[(Postgres\n+ RLS)]
        AUTH[Auth / GoTrue]
        STORE[(Storage\nsession-audio bucket)]
    end
    subgraph External["External AI providers"]
        ASR[ASR provider\nswappable]
        GEM[Gemini 2.5 Flash]
    end

    WEB -- HTTPS + JWT --> API
    WEB -- direct auth calls --> AUTH
    API -- service-role key\n(bypasses RLS) --> PG
    API -- signed URLs / uploads --> STORE
    API -- verify JWT locally via JWKS --> AUTH
    JOBS -- transcribe() --> ASR
    JOBS -- generateStructured() --> GEM
```

**The one fact that explains most of this system's design tradeoffs:** there is no separate worker process. `apps/api` is a single Node process that serves HTTP requests *and* runs the durable job queue's drain loop, in the same event loop. This is why `CONCURRENCY = 1` in the job runner (bounding memory on one small instance), why the job queue is Postgres-backed instead of Redis-backed (no second service to run), and why several resilience patterns (circuit breakers, in-memory cache) correctly assume "exactly one process" rather than needing distributed coordination. See [DESIGN_DECISIONS.md](#design-decisions) for the full reasoning.

## 2. Low-Level Design — module map

```mermaid
flowchart TB
    subgraph "apps/api/src"
        IDX[index.ts\nboot, middleware, routing]
        CFG[lib/config.ts\nfail-fast env validation]
        subgraph routes
            RSESS[routes/sessions.ts]
            RPAT[routes/patients.ts]
            RDOC[routes/doctor.ts]
            RREM[routes/reminders.ts]
            RANA[routes/analytics.ts]
            RTPL[routes/templates.ts]
        end
        subgraph lib
            PROC[lib/processor.ts\nthe 3 pipeline stages]
            JOBS[lib/jobs.ts\nqueue runner]
            QUEUE[lib/queue.ts\nenqueue facade]
            GEMP[lib/geminiProvider.ts]
            STOR[lib/storageProvider.ts]
            DEL[lib/deletion.ts]
            AUTHT[lib/authToken.ts]
            LOG[lib/logger.ts]
        end
        subgraph middleware
            MAUTH[middleware/auth.ts]
            MRATE[middleware/rateLimit.ts]
            MVAL[middleware/validate.ts]
            MCTX[middleware/requestContext.ts]
            MERR[middleware/error.ts]
        end
    end
    subgraph "packages/shared/src"
        ASRP[asr/ASRProvider.ts + 7 providers]
        LLMP[llm/LLMProvider.ts]
        RES[resilience/circuitBreaker.ts, withTimeout.ts]
        SM[sessionStateMachine.ts]
        CACHE[cache/CacheProvider.ts]
        SP[storage/StorageProvider.ts]
        QP[queue/QueueProvider.ts]
        NP[notifications/NotificationProvider.ts]
    end

    IDX --> CFG
    IDX --> routes
    IDX --> middleware
    RSESS --> PROC
    RSESS --> DEL
    PROC --> ASRP
    PROC --> GEMP
    GEMP --> LLMP
    PROC --> SM
    PROC --> STOR
    STOR --> SP
    JOBS --> PROC
    JOBS --> QP
    QUEUE --> JOBS
    LLMP --> RES
    ASRP --> RES
```

## 3. Folder responsibilities

| Path | Responsibility | Notes |
|---|---|---|
| `apps/web` | All doctor-facing UI: auth, recording, review/edit, sign-off, patient directory, analytics, landing page | Next.js App Router; `src/lib/api.ts` is the one place that talks to the API |
| `apps/api` | The entire backend: HTTP routes, auth verification, the AI pipeline, the job queue, storage | One process (see §1) |
| `apps/worker` | **Empty.** Legacy from before the Redis/BullMQ → Postgres-queue migration | Do not add code here without first checking if `apps/api/src/lib/jobs.ts` already covers it |
| `packages/shared` | Everything both `api` and `web` (or `api` alone, but reusable) need to agree on: provider abstractions, DB row types, Zod schemas, resilience primitives | Built to `dist/` via `tsc`; both apps import the compiled output |
| `supabase/migrations` | The entire schema, in order, 0001→0018 | Never edit an applied migration — add a new one (see [OPERATIONS.md](#operations)) |
| `scripts/` | Operational tooling that isn't part of the running app | `preflight.mjs` (env/connectivity check), `backup.mjs` (manual DB export) |

## 4. Dependency graph (what depends on what, and why it matters)

```mermaid
flowchart LR
    web["apps/web"] --> shared["packages/shared"]
    api["apps/api"] --> shared
    web -. "HTTP only\n(no direct import)" .-> api
```

**Why this matters:** `apps/web` and `apps/api` never import each other's code — they only share `packages/shared`. This is what makes the `/api/v1` versioning seam meaningful (§8 in [PRODUCTION_ENGINEERING.md](#production-engineering)): the API can evolve independently of the web app as long as the HTTP contract holds, because there's no hidden compile-time coupling.

## 5. Application startup sequence

```mermaid
sequenceDiagram
    participant OS as Process start
    participant ENV as lib/env.ts
    participant CFG as lib/config.ts
    participant EXP as Express app
    participant JR as Job runner

    OS->>ENV: import "./lib/env.js" (must be first)
    ENV->>ENV: walk up to 6 dirs, load .env
    OS->>CFG: loadConfig()
    CFG->>CFG: zod-validate every env var
    alt invalid config
        CFG->>OS: console.error + process.exit(1)
    else valid
        CFG-->>OS: return validated AppConfig
    end
    OS->>EXP: build app (helmet, cors, requestContext, rate limiters)
    OS->>EXP: mount routers at /api AND /api/v1
    OS->>EXP: app.listen(port)
    EXP->>JR: startJobRunner() [fire-and-forget, non-fatal if it fails]
    JR->>JR: recoverOrphaned() — reset any "running" jobs to "pending"
    JR->>JR: kickRunner() — drain any pending jobs immediately
    JR->>JR: setInterval(reapStuckJobs + kickRunner, 10s)
```

**Key property:** if `loadConfig()` fails, the process **never reaches `app.listen()`** — Render's health check has nothing to report on, so the deploy visibly fails instead of silently starting broken. See [PRODUCTION_ENGINEERING.md §6](#production-engineering) and [FAILURE_SCENARIOS.md](#failure-scenarios) for what this specifically prevents.

## 6. Request lifecycle (a typical authenticated API call)

```mermaid
sequenceDiagram
    participant C as Client (web app)
    participant RC as requestContext MW
    participant RL as rateLimit MW
    participant AUTH as requireAuth MW
    participant VAL as validateBody MW
    participant R as Route handler
    participant DB as Supabase Postgres

    C->>RC: HTTP request (+ optional x-correlation-id)
    RC->>RC: mint/reuse correlation ID, AsyncLocalStorage.run()
    RC->>RL: next()
    RL->>RL: doctorOrIpKey() — decode JWT sub (unverified) or fall back to IP
    RL->>AUTH: next() [if under budget]
    AUTH->>AUTH: verifyAccessToken() — local JWKS verify, network fallback
    AUTH->>AUTH: ensureDoctor() — idempotent upsert, cached in-process
    AUTH->>VAL: next() [req.doctorId now set]
    VAL->>VAL: zod schema.safeParse(req.body)
    VAL->>R: next() [req.body now typed/validated]
    R->>DB: ownership-scoped query (service-role key, app-enforced ownership)
    DB-->>R: rows
    R-->>C: JSON response (+ x-correlation-id header)
```

Every log line emitted anywhere in this chain (including inside `R`) automatically carries the same correlation ID with no manual threading — see `apps/api/src/lib/logger.ts`.

## 7. Recording lifecycle (client-side)

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> recording: Start Recording
    recording --> paused: Pause
    paused --> recording: Resume
    recording --> stopping: Stop
    paused --> stopping: Stop
    stopping --> stopped: finalise() complete
    stopped --> [*]

    note right of recording
        Every 30s (CHUNK_TIMESLICE_MS):
        MediaRecorder emits a chunk
        -> saved to IndexedDB FIRST
        -> then uploaded (retry x3, backoff)
        -> left pending in IDB if upload fails
    end note
```

**Crash safety:** because each chunk is written to IndexedDB *before* the network upload is even attempted, a tab crash, refresh, or lost connection never loses audio — `CrashRecoveryBanner.tsx` detects pending chunks on load and resumes upload. This is client-side durability, the recording-time analog of the server-side job queue's durability.

## 8. Queue lifecycle (the durable background job system)

```mermaid
sequenceDiagram
    participant Route as sessions.ts route
    participant Q as queue.ts (enqueueOrRun)
    participant J as jobs.ts (postgresQueueProvider)
    participant PG as processing_jobs table
    participant Runner as drain() loop
    participant Proc as processor.ts

    Route->>Q: enqueueTranscription(sessionId)
    Q->>J: postgresQueueProvider.enqueue("transcribe", sessionId, {})
    J->>PG: INSERT ... status='pending'
    J->>Runner: kickRunner() [fire-and-forget]
    Runner->>PG: claimNext() — UPDATE ... WHERE status='pending' (compare-and-swap)
    PG-->>Runner: claimed job row (or null if lost the race)
    Runner->>Proc: runJob() -> processTranscribe(sessionId)
    alt success
        Proc-->>Runner: resolves
        Runner->>PG: settle(job, null) -> status='done'
    else transient failure (exhausts internal retries)
        Proc-->>Runner: throws
        Runner->>PG: settle(job, err) -> status='pending', run_after = now+backoff
        Note over Runner,PG: retried up to max_attempts (3), exponential backoff capped at 60s
    else exhausted after max_attempts
        Runner->>PG: status='failed'
        Runner->>Proc: forceSessionFailureFromCurrentStatus() — NOW mark session failed
        Runner->>Runner: notifications.notify() — ConsoleNotificationProvider
    end
```

**Crash/hang recovery, two independent mechanisms:**
1. `recoverOrphaned()` — runs once at boot, resets every `running` row to `pending` (catches: process crashed/restarted mid-job).
2. `reapStuckJobs()` — runs every poll tick (10s), resets any `running` row older than `JOB_LEASE_MS` (5 min) (catches: process alive but a call hung — a case `recoverOrphaned()` can't see).

Full reasoning: [PRODUCTION_ENGINEERING.md §2](#production-engineering).

## 9. Storage lifecycle

```mermaid
flowchart LR
    A["MediaRecorder chunk\n(client)"] -->|multer memoryStorage| B["POST /chunks\naudioStorage.upload()"]
    B --> C["Supabase Storage\nsessions/id/chunks/N.webm"]
    D["POST /finalise-audio"] -->|audioStorage.download x N, parallel| C
    D -->|Buffer.concat, byte-order preserved| E["assembled audio.webm"]
    E -->|audioStorage.upload| C
    F["processTranscribe"] -->|audioStorage.getSignedUrl, 15min TTL| C
    F -->|hands signed URL to| G[ASR provider]
    H["DELETE session /\nerase-audio"] -->|audioStorage.remove, best-effort| C
```

All storage access goes through `StorageProvider` (`packages/shared/src/storage/StorageProvider.ts`), implemented by `SupabaseStorageProvider` — see [DESIGN_DECISIONS.md](#design-decisions) for why this abstraction exists despite having only one implementation.

## 10. AI lifecycle (transcription + note generation)

```mermaid
sequenceDiagram
    participant P as processor.ts
    participant ASR as ASRProvider (transcribe())
    participant LLM as LLMProvider (generateStructured())
    participant Gem as Gemini SDK

    P->>ASR: transcribe(signedUrl, options)
    Note over ASR: internal retry (2x, 5s/10s backoff)\non ASRTransientError only
    ASR-->>P: turns[], languageDetected, confidence
    P->>P: persist transcripts row, status -> generating_note
    P->>LLM: generateStructured(SOAP_TOOL, transcript)
    Note over LLM: circuit breaker wraps a bounded retry\n(2x, 3s/6s backoff) + 30s timeout
    LLM->>Gem: forced function-call (toolConfig.mode="ANY")
    Gem-->>LLM: function-call args or truncation flag
    LLM-->>P: {args, truncated}
    P->>P: zod-validate args; one retry with error feedback to the model
    alt validation fails twice, or truncated
        P->>P: NoteFailedError (terminal) -> status=note_failed
    else valid
        P->>P: persist clinical_notes row
        P->>LLM: generateStructured(PRESCRIPTION_TOOL, plan text) [best-effort, non-fatal]
        P->>P: status -> draft
    end
```

Full error-classification table (transient vs. permanent, per provider) is in [PRODUCTION_ENGINEERING.md §1](#production-engineering).

## 11. Data lifecycle (schema evolution, 0001 → 0018)

```mermaid
flowchart TB
    M1["0001 doctors"] --> M2["0002 patients"] --> M3["0003 sessions\n+ session_status enum"]
    M3 --> M4["0004 audio_chunks"] --> M5["0005 transcripts"] --> M6["0006 clinical_notes"]
    M6 --> M7["0007 prescriptions"] --> M8["0008 visit_summaries"] --> M9["0009 consent_log\n+ append-only trigger"]
    M9 --> M10["0010 RLS on every table"] --> M11["0011 storage bucket + policies"]
    M11 --> M12["0012 storage size limit (50MB)"] --> M13["0013 signoff_method/ip/user_agent"]
    M13 --> M14["0014 detach consent_log FKs\n(survive cascade delete)"] --> M15["0015 processing_jobs\n(durable queue)"]
    M15 --> M16["0016 follow_up_date +\nnote_templates"] --> M17["0017 clinical_notes.updated_at\n+ optimistic-lock trigger"]
    M17 --> M18["0018 delete_session_cascade() +\nerase_session_audio() RPCs"]
```

Each migration is additive (`ADD COLUMN`, `CREATE TABLE`) — none rewrite prior data, which is why they're safe to re-run in order on a fresh project. See [OPERATIONS.md](#operations) for the actual deploy procedure.

## 12. Error lifecycle

```mermaid
flowchart TB
    E[Error thrown anywhere] --> T{What kind?}
    T -->|HttpError| H[errorMiddleware: status code + safe message]
    T -->|MulterError| MU[errorMiddleware: 413 or 400]
    T -->|ASRPermanentError / LLMPermanentError| PERM["Caught at provider boundary\nmarked terminal immediately\n(no point retrying)"]
    T -->|ASRTransientError / LLMTransientError\n(retries exhausted)| TRANS["Propagates to job queue\nretried up to 3x with backoff"]
    T -->|InvalidSessionTransitionError| SM["Illegal state transition\nrejected before any write"]
    T -->|Anything else| GEN["errorMiddleware: logged in full server-side,\nclient sees generic 500\n(never leaks internals)"]
```

`errorMiddleware` (`apps/api/src/middleware/error.ts`) is the single place every unhandled error in an Express route lands — it deliberately never echoes raw error details to the client (a PHI-handling API leaking table/column names to any authenticated caller is its own vulnerability class).

## 13. Recovery lifecycle (what happens after something goes wrong)

| Failure | Detected by | Recovered by |
|---|---|---|
| API process crashes mid-job | Next boot's `recoverOrphaned()` | Job reset to `pending`, re-run from the top (idempotency guard in `processTranscribe` skips re-transcription if a transcript already exists) |
| A call hangs (network stall) inside a live process | `reapStuckJobs()`, every 10s poll | Job reset to `pending` after `JOB_LEASE_MS` (5 min) |
| Transient ASR/LLM failure | Provider's own retry loop, then job-queue retry | Self-heals; session status untouched until genuinely exhausted |
| Job permanently exhausts retries | `settle()`'s `else` branch | `forceSessionFailureFromCurrentStatus()` — session forced into a doctor-visible terminal status *only now*, plus a notification |
| Concurrent edit to the same note (two tabs) | `updated_at` mismatch on `UPDATE` | `409 Conflict` to the client; doctor reloads |
| Concurrent status transition race | `.eq("status", from)` guard matching 0 rows | Explicit error, not silent overwrite |
| Client loses connection mid-recording | IndexedDB has unsent chunks on reload | `CrashRecoveryBanner` resumes upload |

---
**Next:** [SYSTEM_DESIGN.md](#system-design) for the diagram-first companion view, or [PRODUCTION_ENGINEERING.md](#production-engineering) for why each of these mechanisms exists.

---


# System Design

**Audience:** system-design interview prep, engineers wanting the "if I designed this from scratch" view. **Prerequisites:** [ARCHITECTURE.md](#architecture). **Reading time:** ~20 min.
**Related:** [ARCHITECTURE.md](#architecture) (lifecycle diagrams — read first, this doc doesn't repeat them) · [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) (the 1 → 1M user walkthrough this doc's §7 only summarizes) · [INTERVIEW_GUIDE.md](#interview-guide-every-concept-taught-from-zero)

This document answers the system-design-interview framing directly: requirements → capacity estimate → API → data model → component diagram → bottlenecks → scaling. If you were asked "design a clinical transcription tool" in an interview, this is the walkthrough.

---

## 1. Requirements (functional + non-functional, ranked)

**Functional (must-have):** record audio → transcribe (multi-language) → generate structured note → doctor edits → doctor signs off → patient gets a summary.

**Non-functional, ranked by what actually drives the design:**
1. **Never silently lose a consultation.** (Drives: chunked recording + IndexedDB, durable job queue.)
2. **Never let one doctor see another's data.** (Drives: ownership checks + RLS.)
3. **A finalized note is legally attributable and immutable.** (Drives: step-up re-auth, append-only consent log, state-machine terminal states.)
4. **Handle transient AI-provider failures without human intervention.** (Drives: retry/backoff/circuit-breaker at two layers.)
5. **Run for $0/month at current scale.** (Drives: nearly every "why not Redis/Kafka/K8s" decision — see [DESIGN_DECISIONS.md](#design-decisions).)

Notice #5 is a real, explicit constraint, not an excuse — it's ranked *after* correctness/security/compliance, not instead of them.

## 2. Back-of-envelope capacity estimate

This grounds every "why not X at this scale" argument in the rest of the docs with actual numbers, not hand-waving.

| Quantity | Estimate | Basis |
|---|---|---|
| Consultation length | 2–15 min (avg ~5) | PRD problem statement |
| Audio bitrate | 32 kbps mono | `RecordingPanel.tsx` — deliberately low; ample for speech ASR |
| Audio size per session | ~1.2 MB (5 min) | 32kbps × 300s / 8 |
| Max recording length | 60 min (`MAX_RECORDING_MS`) | hard client-side cap |
| Max audio size | ~14.4 MB (60 min @ 32kbps) | bucket `file_size_limit` set to 50MB — generous headroom, [migration 0012](../supabase/migrations/0012_storage_size_limit.sql) |
| Chunk size | ~120 KB (30s @ 32kbps) | `CHUNK_TIMESLICE_MS` |
| Sessions/day, one doctor, busy OPD | ~20–35 | PRD persona (18–35 patients/day) |
| LLM calls per session | 2–3 (SOAP, prescriptions, summary) | `processor.ts` |
| Note-generation latency (measured, real) | median ~19s | see [PERFORMANCE.md](#performance) |
| Current real data volume (this deployment) | 17 sessions total | measured during the production-readiness audit — i.e., this is dev/test scale, not production traffic |

**What this estimate tells you:** at even 50 doctors × 30 sessions/day, that's ~1,500 sessions/day, ~1,500 × 2.5 = 3,750 LLM calls/day — nowhere near a scale that needs anything beyond what's built. The free-tier architecture isn't under-engineered for the load it actually has; see [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for exactly where it *would* start to strain.

## 3. API design

Full endpoint list (base path `/api` and `/api/v1`, both currently equivalent — see [DESIGN_DECISIONS.md](#design-decisions) on versioning):

| Method | Path | Purpose | Rate limit tier |
|---|---|---|---|
| POST | `/sessions` | Create patient + session, hard consent gate | standard |
| GET | `/sessions` | List doctor's sessions (batched note enrichment, no N+1) | standard |
| GET | `/sessions/:id` | One session | standard |
| PATCH | `/sessions/:id` | Status transition (abandon only) — state-machine-guarded | standard |
| DELETE | `/sessions/:id` | Hard delete, transactional cascade | standard |
| POST | `/sessions/:id/erase-audio` | DPDP audio-only erasure, transactional | standard |
| POST | `/sessions/:id/chunks` | Upload one audio chunk (multer, 10MB cap) | standard |
| GET | `/sessions/:id/chunks/acknowledged` | Crash-recovery delta | standard |
| POST | `/sessions/:id/finalise-audio` | Assemble chunks, enqueue transcription | **AI tier (20/min)** |
| GET | `/sessions/:id/transcript` | Latest transcript | standard |
| PATCH | `/sessions/:id/transcript` | Doctor-edited transcript version | standard |
| POST | `/sessions/:id/retry` | Re-enqueue after `transcription_failed`/`note_failed` | **AI tier** |
| GET | `/sessions/:id/note` | Note + prescriptions + summary | standard |
| PATCH | `/sessions/:id/note` | Autosave — zod-validated, optimistic-lock-guarded | standard |
| POST | `/sessions/:id/signoff` | Finalise — step-up re-auth required | **AI tier** (triggers summary) |
| PATCH | `/sessions/:id/summary` | Doctor-edited summary | standard |
| POST | `/sessions/:id/summary/regenerate` | Re-run summary generation | **AI tier** |
| GET/POST/PATCH/DELETE | `/patients*` | Patient directory + history | standard |
| GET/PATCH | `/doctor/me` | Doctor profile | standard |
| GET | `/reminders` | Follow-ups due soon/overdue | standard |
| GET | `/analytics` | Visits/week, top diagnoses, top drugs (60s cached) | standard |
| GET/POST/DELETE | `/templates*` | Note templates | standard |
| GET | `/health` | Liveness (unconditional) | none |
| GET | `/ready` | Readiness (checks Supabase reachability) | none |

**Design choice worth defending in an interview:** why is `PATCH /sessions/:id/note` a partial update with a whitelist of fields rather than a full-resource `PUT`? Because the client autosaves every 30s with whatever changed — forcing a full `PUT` would mean the client always has to send the entire note even for a one-field edit, and would make the optimistic-lock conflict story worse (any concurrent partial edit would look like a full-record conflict).

## 4. Data model (ER diagram)

```mermaid
erDiagram
    doctors ||--o{ patients : owns
    doctors ||--o{ sessions : owns
    patients ||--o{ sessions : has
    sessions ||--o{ audio_chunks : has
    sessions ||--o{ transcripts : has
    sessions ||--o{ clinical_notes : has
    sessions ||--o{ prescriptions : has
    sessions ||--o{ visit_summaries : has
    sessions ||--o{ consent_log : "audited by"
    clinical_notes ||--o{ prescriptions : "extracted into"
    doctors ||--o{ note_templates : owns
    sessions ||--o{ processing_jobs : "tracked by"

    sessions {
        uuid id PK
        uuid doctor_id FK
        uuid patient_id FK
        enum status "9-state machine"
        text audio_url
        timestamptz consent_timestamp
        timestamptz finalised_at
        text signoff_method
    }
    clinical_notes {
        uuid id PK
        uuid session_id FK
        text version "ai_generated | doctor_edited"
        int edit_number
        text chief_complaint
        text primary_diagnosis
        date follow_up_date
        timestamptz updated_at "optimistic-lock token"
    }
    consent_log {
        uuid id PK
        uuid session_id FK
        text consent_text
        text consent_version
        note "append-only: UPDATE/DELETE trigger-blocked"
    }
    processing_jobs {
        uuid id PK
        uuid session_id FK
        text type "transcribe|generate_note|generate_summary"
        text status "pending|running|done|failed"
        int attempts
        timestamptz run_after "backoff schedule"
    }
```

**Notable modeling decision:** `clinical_notes` and `transcripts` are **versioned by row**, not by column history — every edit inserts a new row (`version`, `edit_number`), never overwrites in a way that destroys the AI-generated original. The *exception* is the autosave path (`PATCH /note`), which does update the latest row in place for editing ergonomics, guarded by the optimistic lock. This is a deliberate two-speed model: append-for-audit-trail, update-for-active-editing.

## 5. Component diagram (who calls whom, and through what abstraction)

```mermaid
flowchart TB
    subgraph "Concrete implementations (apps/api)"
        Gemini["GeminiLLMProvider"]
        SupaStore["SupabaseStorageProvider"]
        PgQueue["postgresQueueProvider"]
        ConsoleNotif["ConsoleNotificationProvider"]
        MemCache["InMemoryCacheProvider"]
    end
    subgraph "Interfaces (packages/shared)"
        ILLM["LLMProvider"]
        IStore["StorageProvider"]
        IQueue["QueueProvider"]
        INotif["NotificationProvider"]
        ICache["CacheProvider"]
    end
    subgraph Callers
        Processor[processor.ts]
        Analytics[analytics.ts route]
        JobsTs[jobs.ts settle()]
    end

    Processor --> ILLM
    Processor --> IStore
    Analytics --> ICache
    JobsTs --> IQueue
    JobsTs --> INotif
    Gemini -.implements.-> ILLM
    SupaStore -.implements.-> IStore
    PgQueue -.implements.-> IQueue
    ConsoleNotif -.implements.-> INotif
    MemCache -.implements.-> ICache
```

Every caller depends on the interface (top box), never the concrete class directly (bottom box) — this is what makes each one swappable without touching the caller. See [DESIGN_DECISIONS.md](#design-decisions) for why each interface exists and what it would take to add a second implementation.

## 6. Bottleneck analysis (where would this actually break first?)

| Bottleneck | Where | Symptom at scale | Fix (see FUTURE_SCALING.md for detail) |
|---|---|---|---|
| `CONCURRENCY = 1` | `jobs.ts` | Job backlog grows if arrival rate > 1 job's processing time | Raise `CONCURRENCY` (still one process, more parallel `claimNext()` slots) before adding a second instance |
| Single Render instance | `render.yaml` | Cold starts after idle; one instance = one outage domain | Paid tier, then horizontal scale — but job queue's compare-and-swap claim already supports multiple instances safely, unlike naive in-memory queues |
| In-memory rate limiter / cache / circuit breaker | `rateLimit.ts`, `CacheProvider`, `circuitBreaker.ts` | Each additional instance has its own state — not incorrect, just less effective (redundant recompute, independently-discovered outages) | Shared Redis-backed store once >1 instance |
| `multer.memoryStorage()` | `sessions.ts` chunk upload | Each concurrent upload holds up to 10MB in process RAM | Stream to disk/storage directly, or cap concurrent uploads, before RAM becomes the limit |
| Gemini/ASR provider's own rate limits | External | 429s trigger the transient-retry path, then circuit breaker | Provider-level fallback (a second `LLMProvider` implementation), not infrastructure |

## 7. Scaling discussion (summary — full walkthrough in FUTURE_SCALING.md)

The honest answer to "how does this scale" is: **this system's current bottlenecks are almost all single-process assumptions, not fundamentally wrong architecture.** The durable-queue's claim/settle pattern, the state machine, the provider abstractions, and the RLS-based authorization all continue to work correctly with more than one instance — they just don't yet *coordinate* across instances (shared cache, shared rate-limit budget, shared circuit-breaker state). That coordination gap is exactly the list in §6, and exactly what [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) walks through tier by tier, from 1 user to 1,000,000.

---
**Next:** [DESIGN_DECISIONS.md](#design-decisions) for why each abstraction/pattern was chosen over the alternatives, or [PRODUCTION_ENGINEERING.md](#production-engineering) for the implementation-level detail.

---


# Production Engineering

**Audience:** engineers, reviewers evaluating engineering judgment. **Prerequisites:** [ARCHITECTURE.md](#architecture). **Reading time:** ~35 min.
**Related:** [DESIGN_DECISIONS.md](#design-decisions) (the *why choose this over that* companion — read together, not duplicated here) · [FAILURE_SCENARIOS.md](#failure-scenarios) (what each pattern below actually prevents, dramatized) · [TESTING_STRATEGY.md](#testing-strategy)

This is the canonical, most detailed record of every production-engineering pattern implemented in this repository — superseding the shorter version that previously lived at the repo root (`PRODUCTION_ENGINEERING.md`, now a pointer to this file). Every entry follows the same ten-field structure so any pattern can be defended the same way in an interview or a design review.

**The stance throughout:** build the same architecture a real production system would use; implement it with tools that cost nothing; keep every interface swappable for enterprise infrastructure later, without touching business logic. See [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits) for how this compares to a typical MVP, and [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for when each free-tier choice below would actually need to change.

---

## 1. LLM resilience: `LLMProvider` + circuit breaker + retry/backoff/timeout

| Field | Detail |
|---|---|
| **Problem** | `apps/api` called Gemini through one hardcoded function with no retry, no timeout, no transient/permanent error distinction. |
| **Failure scenario** | A transient Gemini 503 during a traffic burst. Before the fix: `processGenerateNote`'s catch marked the session `note_failed` and never re-threw in a retryable way — a doctor had to notice and manually click Retry for a 2-second blip. |
| **Business impact** | Doctors abandon a tool that requires babysitting every AI call. A note stuck at "failed" during a busy OPD session is a workflow-breaking interruption, not a minor bug. |
| **Implementation** | `packages/shared/src/llm/{LLMProvider,errors}.ts` (abstract class, `LLMTransientError`/`LLMPermanentError`) + `apps/api/src/lib/geminiProvider.ts` (`GeminiLLMProvider`, classifies raw SDK errors). Timeout via `withTimeout()` (`Promise.race`, since the `@google/genai` SDK has no reliable `AbortSignal` hook). Circuit breaker wraps the whole retry attempt. |
| **Tradeoffs** | Retry adds latency to the failure path (up to ~9s of backoff before giving up on one call) in exchange for not needing a human. Circuit breaker trades a short window of "fails fast even though it might have recovered" for protecting a struggling dependency from pile-on load. |
| **Alternatives considered** | (a) No retry, just alert — rejected, defeats the purpose of an automated pipeline. (b) Retry without a circuit breaker — rejected, would let every queued job independently re-discover a real outage, multiplying load on a struggling Gemini endpoint. (c) A generic HTTP retry library — rejected in favor of mirroring the already-correct `ASRProvider` pattern for consistency. |
| **Why chosen** | Matches a pattern already proven correct in this codebase (`ASRProvider`). Minimal new concepts to review. |
| **Testing** | `packages/shared/src/llm/LLMProvider.test.ts` — a scripted fake provider verifies: success-first-try, permanent-error-no-retry, transient-error-retries-then-succeeds, exhausted-retries-rejects, and the circuit opening after `LLM_CIRCUIT_FAILURE_THRESHOLD` whole calls. Uses real timers with millisecond delays (constructor-injectable), not fake timers — see [TESTING_STRATEGY.md](#testing-strategy) for why. |
| **Operational impact** | Structured log lines (`logger.warn`/`error`) at every retry and circuit state change; correlation ID ties them to the originating request. |
| **Future scaling** | Add a second `LLMProvider` implementation (Anthropic/OpenAI) with a fallback wrapper trying provider B when A's breaker is open. Move breaker state to Redis once >1 instance runs (see [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users)). |

## 2. ASR resilience (pre-existing, verified during this pass)

| Field | Detail |
|---|---|
| **Problem** | Same class of problem as #1, but for speech-to-text — 7 swappable vendor integrations, wildly different failure modes. |
| **Failure scenario** | An ASR vendor's gateway returns a 502 at ~30s (documented behavior of the GOQii Vertex provider specifically). |
| **Business impact** | Transcription is the product's core differentiator (PRD: Indian-language accuracy is "the single hardest technical problem"); it cannot be fragile. |
| **Implementation** | `packages/shared/src/asr/ASRProvider.ts` — abstract `transcribe()` wraps each subclass's `doTranscribe()` with 2 retries, 5s/10s backoff, on `ASRTransientError` only. `ASRPermanentError` (bad audio, auth failure) never retries. |
| **Tradeoffs** | Same shape as #1 — latency-for-resilience tradeoff, accepted because the alternative (silent transcription failure) is worse. |
| **Alternatives** | None seriously considered — this predates the current engineering pass and was verified correct, not built new. |
| **Why chosen** | It was already right; became the template `LLMProvider` copied. |
| **Testing** | No dedicated test file for `ASRProvider` itself found during the audit — a real gap, not claimed to be covered. See [TESTING_STRATEGY.md](#testing-strategy). |
| **Operational impact** | `providerName` stamped on every result for observability of which vendor actually served a given transcription. |
| **Future scaling** | A/B testing two ASR vendors simultaneously (bake-off) is structurally easy — swap `createASRProvider()`'s env-driven selection for a percentage split. |

## 3. Durable job queue + `QueueProvider` + worker recovery

| Field | Detail |
|---|---|
| **Problem** | Async work (transcribe, generate note, generate summary) needs to survive process restarts and retry transient failures, without a second service (worker + broker) to run. |
| **Failure scenario** | Render's free tier can restart an instance at any time (deploy, OOM, idle spin-down). A `setTimeout`-based fire-and-forget job in flight at that moment is silently lost — a consultation the doctor thinks is "processing" simply never finishes, with no error shown. |
| **Business impact** | Silent data loss on a clinical record is the worst possible failure mode for this product — worse than a visible error. |
| **Implementation** | `processing_jobs` table ([migration 0015](../supabase/migrations/0015_processing_jobs.sql)); `apps/api/src/lib/jobs.ts` — `claimNext()` (compare-and-swap claim), `settle()` (backoff on failure, `forceSessionFailureFromCurrentStatus()` on exhaustion), `recoverOrphaned()` (boot-time), `reapStuckJobs()` (10s-interval lease sweep). `QueueProvider` interface in `packages/shared/src/queue/QueueProvider.ts`; `queue.ts` depends on the interface, not `jobs.ts` internals. |
| **Tradeoffs** | A dedicated broker (SQS, BullMQ+Redis) has higher throughput ceilings and built-in visibility-timeout semantics; a Postgres table requires hand-rolling claim/settle/lease logic. Accepted the extra code for zero extra infrastructure. |
| **Alternatives** | BullMQ+Redis — this is literally what the codebase used *before* this session's predecessor migration (see `apps/worker`, now empty, and the stale `README.md`); moved away from specifically to drop a paid/managed Redis dependency on the free tier. Also considered: no queue at all (direct in-request processing) — rejected, ties up the HTTP response for the full ASR+LLM latency. |
| **Why chosen** | Zero new infrastructure; Postgres was already paid for (free tier) and running. |
| **Testing** | No dedicated `jobs.ts` unit test — claim/settle logic is verified by code reading + the audit (compare-and-swap correctness confirmed), not automated. Real gap, see [TESTING_STRATEGY.md](#testing-strategy). |
| **Operational impact** | Every settle/reap event is a structured log line; a stuck job leaves a visible warning even before a human investigates. |
| **Future scaling** | The claim/settle pattern is already safe for >1 instance (the `.eq("status", "pending")` update is a real compare-and-swap) — adding a second Render instance would work *today* without a queue rewrite. A broker becomes worth it only past a measured Postgres claim-throughput ceiling. |

## 4. Explicit session state machine

| Field | Detail |
|---|---|
| **Problem** | `sessions.status` transitions were bare string-literal `.update()` calls with no shared source of truth for which transitions are legal — despite `db/types.ts`'s own comment referencing "the PRD §7.3 state machine" that was designed but never enforced. |
| **Failure scenario (real, found during this pass, not hypothetical)** | `PATCH /sessions/:id` (abandon) had **no precondition on current status** — a session already digitally signed off (`final`, with an IT Act 2000 §5 re-authentication attestation) could be marked "abandoned." |
| **Business impact** | A finalized, legally-attributable clinical record silently becoming "abandoned" is a compliance and integrity failure, not a UX bug. |
| **Implementation** | `packages/shared/src/sessionStateMachine.ts` — `ALLOWED_TRANSITIONS` table, `canTransitionSession()`/`assertSessionTransition()`. Wired into `processor.ts`'s `setStatus`/`setFailure` (read-current, validate, compare-and-swap write) and `sessions.ts`'s abandon endpoint. |
| **Tradeoffs** | An extra read-before-write on every status change (two round-trips instead of one) — accepted because status changes are infrequent per session (a handful over its lifetime), not a hot path. |
| **Alternatives** | A DB-level `CHECK` constraint or trigger enforcing transitions — would push the same logic into SQL, harder to unit-test and to give a good error message from. A full workflow engine (Temporal, Step Functions) — rejected as solving a different problem (orchestrating steps across independently-deployed services), which this isn't. |
| **Why chosen** | Pure TypeScript, unit-testable, one source of truth shared by both the processor and the routes. |
| **Testing** | `packages/shared/src/sessionStateMachine.test.ts` — 8 tests, explicitly including "treats `final` as terminal — the bug this module was built to catch." |
| **Operational impact** | An illegal transition now throws a typed, loggable `InvalidSessionTransitionError` instead of silently succeeding. |
| **Future scaling** | Unchanged at any scale — this is a correctness pattern, not a throughput one. |

## 5. Optimistic locking

| Field | Detail |
|---|---|
| **Problem** | Two concerns, one mechanism: (a) status writes racing a concurrent job/request, (b) note edits from two browser tabs silently clobbering each other (autosave every 30s, no version check). |
| **Failure scenario** | A doctor has the review page open in two tabs (common — dictation review in one, Rx tab in another); tab A's edit is silently overwritten by tab B's next autosave, with no warning. |
| **Business impact** | Silently losing a doctor's edits to a clinical note is a trust-destroying bug, and potentially a patient-safety one if the lost edit was a corrected dosage. |
| **Implementation** | `clinical_notes.updated_at`, bumped by a DB trigger on every `UPDATE` ([migration 0017](../supabase/migrations/0017_notes_optimistic_locking.sql)). Client echoes back `expected_updated_at`; server's `UPDATE ... WHERE updated_at = $expected` — zero rows matched → `409 Conflict`. Same pattern (read-current, compare-and-swap write) reused for session status transitions (#4). |
| **Tradeoffs** | Optimistic (not pessimistic/locking) concurrency means a real conflict surfaces as "reload and redo one save," not a seamless merge — acceptable because conflicts are rare at this usage pattern (occasional two-tab editing, not simultaneous multi-user collaborative editing). |
| **Alternatives** | Pessimistic locks (row-level `SELECT ... FOR UPDATE` held across a user's edit session) — rejected, adds real complexity (lock acquisition, timeout, deadlock handling) to solve a problem that's rare here. Operational Transform / CRDT (Google-Docs-style live merge) — rejected as solving a problem (simultaneous collaborative editing) this product doesn't have. |
| **Why chosen** | Simplest mechanism that correctly detects the actual failure mode (rare, sequential conflicts), no new infrastructure. |
| **Testing** | Covered by code path review during this pass; no dedicated automated test for the 409 path — see [TESTING_STRATEGY.md](#testing-strategy). |
| **Operational impact** | `ReviewEditor.tsx` shows a clear "changed elsewhere — reload" toast and stops autosaving against a stale token (rather than retrying the same conflict every 30s). |
| **Future scaling** | Scales fine as-is; would only be replaced by pessimistic locks or CRDTs if the product added real-time multi-user collaborative editing, a different feature entirely. |

## 6. Transactional cascade delete

| Field | Detail |
|---|---|
| **Problem** | Deleting a session issued 5+ separate Supabase REST calls (one `DELETE` per child table), no transaction wrapping any of them. |
| **Failure scenario** | A network blip between deleting `clinical_notes` and `transcripts` leaves orphaned partial state — a session record that's half-deleted, neither fully gone nor fully intact. |
| **Business impact** | Partial deletion under DPDP erasure obligations is worse than no deletion — it can't be verified as complete, and it corrupts referential integrity for any remaining rows. |
| **Implementation** | `delete_session_cascade(uuid)` / `erase_session_audio(uuid)` Postgres functions ([migration 0018](../supabase/migrations/0018_transactional_deletes.sql)) — a single plpgsql function body is one implicit transaction. `apps/api/src/lib/deletion.ts` calls them via `supabase.rpc()`, storage cleanup running *after* (best-effort) so a storage failure never leaves orphaned DB rows. |
| **Tradeoffs** | Business logic now partially lives in SQL (the function body) rather than entirely in TypeScript — a real cost to "one place to read the logic," accepted because atomicity requires it. |
| **Alternatives** | A distributed-transaction/saga pattern — rejected as solving a problem (data spread across independently-owned databases) that doesn't exist here; there's one database. Application-level manual rollback (try/catch + compensating deletes) — rejected, strictly worse than a real transaction and more code. |
| **Why chosen** | Correct, minimal, uses exactly the tool already available (Postgres functions), no new infrastructure. |
| **Testing** | Verified by manual review of the migration + call sites; no automated integration test exercises the actual rollback behavior (would require a DB test double) — see [TESTING_STRATEGY.md](#testing-strategy). |
| **Operational impact** | A failed cascade now surfaces as one clear `HttpError(500, ...)` instead of a partially-successful sequence of individually-logged failures. |
| **Future scaling** | Unchanged — this is correct at any scale as long as there's one database; only relevant to revisit if session data ever spans multiple independently-owned databases. |

## 7. Provider abstractions: `StorageProvider`, `CacheProvider`, `NotificationProvider`

| Field | Detail |
|---|---|
| **Problem** | Direct `supabase.storage.from(bucket)` calls scattered across 3 files; `GET /api/analytics` recomputing full aggregations on every request; a permanently-failed job having no alerting path at all. |
| **Failure scenario** | (Storage) a future move to S3 would require a grep-and-replace across `processor.ts`, `sessions.ts`, `deletion.ts`. (Cache) a doctor with years of history refreshing the analytics dashboard repeatedly pays full recompute cost every time. (Notification) a permanently-failed transcription job leaves the doctor with only a stale "processing" spinner until they happen to check back. |
| **Business impact** | Low urgency individually — these are "keep the door open cheaply" patterns, honestly scoped as such (see below), not fixes for an active production incident. |
| **Implementation** | `packages/shared/src/{storage,cache,notifications}/*.ts` (interfaces) + `apps/api/src/lib/storageProvider.ts` (`SupabaseStorageProvider`) / `analytics.ts` (`InMemoryCacheProvider`, 60s TTL) / `jobs.ts` (`ConsoleNotificationProvider`, wired into the permanent-failure branch of `settle()`). |
| **Tradeoffs** | `StorageProvider` and `NotificationProvider` have exactly one real implementation each today — the abstraction cost (an extra interface + indirection) has no current payoff beyond "cheap insurance." Honest framing, not oversold. |
| **Alternatives** | Do nothing (keep direct calls) — reasonable for `StorageProvider`/`NotificationProvider` given today's actual need; chosen to build them anyway since the marginal cost was small and the pattern is genuinely useful once a second implementation exists. |
| **Why chosen** | `CacheProvider` solves a real, current problem (analytics recompute cost); `StorageProvider`/`NotificationProvider` are lower-value but consistent with the "provider abstraction" pattern used throughout, and cheap. |
| **Testing** | `packages/shared/src/cache/CacheProvider.test.ts` — TTL expiry, delete, miss. No tests for `StorageProvider`/`NotificationProvider` (thin wrappers, lower risk). |
| **Operational impact** | Analytics cache means a doctor's dashboard can be up to 60s stale — an acceptable tradeoff, disclosed here rather than silently assumed. |
| **Future scaling** | `CacheProvider` → Redis/Upstash once >1 instance (each would otherwise cache independently — a graceful, not incorrect, degradation). `NotificationProvider` → Twilio/SendGrid/WhatsApp Business API when there's an actual need to page a doctor. |

## 8. Fail-fast configuration validation

| Field | Detail |
|---|---|
| **Problem** | Missing `SUPABASE_URL`/`KEY` only logged a `console.warn` (the old code's own comment claimed "fail fast at boot" while not exiting); `GEMINI_API_KEY` was checked lazily on the *first real LLM call*. |
| **Failure scenario** | A fresh deploy with a typo'd env var passes `/health`, accepts traffic, and fails per-request in production — the worst possible time to discover it. **Concrete, specific instance:** `render.yaml`'s blueprint default is `ASR_PROVIDER=mock` — a forgotten override serves deterministic **fake transcripts** to real doctors with zero error. |
| **Business impact** | Silently fabricated clinical transcripts served to real doctors is a patient-safety-adjacent failure, not a mere inconvenience. |
| **Implementation** | `apps/api/src/lib/config.ts` — a zod schema validates every env var at the very top of `index.ts`; `process.exit(1)` with a clear per-variable message on failure. Provider-specific keys cross-checked against the selected `ASR_PROVIDER`. A loud (non-fatal — mock is legitimate for local dev) warning fires if `ASR_PROVIDER=mock` and `process.env.RENDER` looks set. |
| **Tradeoffs** | None significant — this is close to a pure win: a few extra milliseconds at boot in exchange for catching an entire class of misconfiguration before it can affect traffic. |
| **Alternatives** | A config *service* with rotation/central secrets — rejected as solving a fleet-of-services problem this single-process app doesn't have. |
| **Why chosen** | zod was already a dependency; the pattern (schema + exit) is the complete, right-sized solution for one process reading its own env once at boot. |
| **Testing** | `apps/api/src/lib/config.test.ts` — 9 tests: minimal-valid-env, missing/malformed required vars, unknown `ASR_PROVIDER`, per-provider missing-key detection (including a provider needing *two* keys). |
| **Operational impact** | A misconfigured deploy now fails the Render deploy visibly instead of starting "successfully." |
| **Future scaling** | Unchanged in principle; would gain a central secrets manager only if this became one of many services needing coordinated rotation. |

## 9. Observability: structured logging, correlation IDs, health/readiness

| Field | Detail |
|---|---|
| **Problem** | 25+ raw `console.log`/`console.error` calls with ad-hoc `[tag]` prefixes, no way to correlate one request's (or its background job's) log lines; `/health` returned `{ok:true}` unconditionally regardless of actual dependency health. |
| **Failure scenario** | A doctor reports "my note generation failed" — without a correlation ID, finding the relevant lines means grepping by approximate timestamp. Without a readiness check, Render keeps routing traffic to an instance fully cut off from Supabase. |
| **Business impact** | Slow incident diagnosis directly extends downtime; routing traffic to a broken instance extends a partial outage into a full one. |
| **Implementation** | `apps/api/src/lib/logger.ts` (`AsyncLocalStorage`-propagated correlation ID, JSON-line output) + `apps/api/src/middleware/requestContext.ts` (mints/reuses `x-correlation-id`). `processor.ts`'s `log`/`logError` and `jobs.ts`'s console calls route through it. `GET /health` (liveness, unconditional — used by Render's restart decision) split from new `GET /ready` (checks Supabase reachability — for a human or future load balancer). |
| **Tradeoffs** | JSON lines are less human-skimmable in a raw terminal than the old `[tag]` prefixes — accepted because they're machine-queryable, which matters more once there's any log volume. |
| **Alternatives** | A full logging library (pino/winston) — deferred, not rejected; the hand-rolled logger's shape (`logger.info(msg, meta)`) is designed to be a drop-in swap later without touching call sites. An APM (Sentry/Datadog) — same: deferred, not built, honestly disclosed as a gap. |
| **Why chosen** | Zero new dependencies (native `crypto.randomUUID()` + `AsyncLocalStorage`, both Node built-ins), matches Render's stdout-only free-tier logging reality. |
| **Testing** | Not unit-tested directly (logging output isn't typically unit-tested); correctness verified by code review and manual log inspection. |
| **Operational impact** | Every log line is now `grep`-able by correlation ID; `/ready` gives a genuine dependency-health signal distinct from "is the process alive." |
| **Future scaling** | Swap `logger`'s internals for pino + an OpenTelemetry exporter to a real APM — every call site (`logger.info(msg, meta)`) stays identical. |

## 10. API design: versioning + request validation

| Field | Detail |
|---|---|
| **Problem** | No API version seam at all; zod (already a dependency, used internally for LLM output validation) was never used to validate *incoming* request bodies. |
| **Failure scenario** | A future breaking response-shape change would have no migration path — every deployed web-app build would break simultaneously. Malformed request bodies were caught by scattered, inconsistent ad-hoc `if (typeof x !== ...)` checks. |
| **Business impact** | Low urgency today (one first-party client, `apps/web`) — this is preparing the seam before it's urgently needed, not fixing an active problem. |
| **Implementation** | Every router mounted at both `/api` (compatibility alias) and `/api/v1` (canonical) in `index.ts`. `apps/api/src/middleware/validate.ts` (`validateBody(schema)`) applied to `POST /sessions` (consent gate expressed IN the schema) and `PATCH /sessions/:id/note` (optimistic-lock token required in the schema). |
| **Tradeoffs** | Only 2 of ~15 write endpoints have zod validation — the rest keep their existing (already-correct) ad-hoc checks. A deliberate, disclosed partial application, not an oversight. |
| **Alternatives** | Versioning via a request header instead of a URL prefix — rejected, URL-prefix versioning is simpler to test (`curl` directly) and more visible in logs/routing. |
| **Why chosen** | Lowest-risk way to establish the seam (zero behavior change for existing clients) and demonstrate the validation pattern where it matters most (the two highest-traffic write paths). |
| **Testing** | Covered incidentally by the routes' own existing test coverage gaps (none) — see [TESTING_STRATEGY.md](#testing-strategy); the zod schemas themselves are simple enough to be low-risk. |
| **Operational impact** | Invalid request bodies now return a structured `400` with a list of exactly which field failed, instead of a possibly-confusing downstream error. |
| **Future scaling** | Migrate `apps/web`'s API client from `/api` to `/api/v1` (mechanical, low-risk follow-up); extend zod validation to remaining endpoints as they're touched. |

## 11. Rate limiting

| Field | Detail |
|---|---|
| **Problem** | One global limiter keyed by `req.ip` (express-rate-limit's default) — the code's own original comment acknowledged "multiple doctors can share one clinic NAT IP," meaning the 600 req/min budget was shared across an entire clinic, and applied identically to a 4-second status poll and to an endpoint triggering a billed Gemini/ASR call. |
| **Failure scenario** | (a) Doctors behind one router throttling each other on a limit meant for one user. (b) A client hammering `finalise-audio`/`retry`/`signoff` at the same budget as a cheap read, running up real API-provider cost with no separate ceiling. |
| **Business impact** | (a) is a false-positive availability bug for legitimate users; (b) is a direct, uncapped cost-exposure risk. |
| **Implementation** | `apps/api/src/middleware/rateLimit.ts` — `doctorOrIpKey()` decodes the JWT's `sub` claim *without verifying its signature* (bucketing only; `requireAuth` still authenticates separately) to key by likely identity, falling back to IP. A separate `aiLimiter` (20/min) applies to the four AI-triggering routes; `apiLimiter` (600/min) covers everything else. |
| **Tradeoffs** | An unverified JWT decode for keying is a deliberate, disclosed non-security use — it must never be mistaken for authentication. |
| **Alternatives** | Per-doctor limiting requiring auth to run *before* the limiter (reordering middleware) — rejected as a bigger, riskier restructure for the same outcome the JWT-peek achieves safely. |
| **Why chosen** | Achieves per-identity bucketing without reordering the middleware chain. |
| **Testing** | `apps/api/src/middleware/rateLimit.test.ts` — 6 tests. **Caught a real bug while writing them:** `express-rate-limit` v8 flags naive `req.ip` usage in a custom `keyGenerator` as an IPv6 bypass vector (cycling insignificant address bits to dodge the limit) — fixed with the library's own `ipKeyGenerator` helper. |
| **Operational impact** | AI-triggering routes now have a visibly separate, tighter budget in any rate-limit-exceeded logs. |
| **Future scaling** | express-rate-limit's default store is in-memory (correct for one instance); multiple instances need the library's Redis store so limits are enforced fleet-wide. |

---

## Cross-cutting summary table

| Pattern | Layer | New in this pass? | Test coverage | Scaling trigger |
|---|---|---|---|---|
| LLM retry/backoff/circuit-breaker | AI | ✅ new | ✅ 5 tests | 2nd LLM vendor fallback |
| ASR retry/backoff | AI | Pre-existing, verified | ⚠️ none found | Vendor bake-off |
| Durable job queue | Queue | Pre-existing + reaper added | ⚠️ none | Postgres claim throughput ceiling |
| Session state machine | Data integrity | ✅ new | ✅ 8 tests | N/A — correctness pattern |
| Optimistic locking | Data integrity | ✅ new | ⚠️ none automated | N/A |
| Transactional delete | Data integrity | ✅ new | ⚠️ none automated | N/A — until multi-DB |
| Storage/Cache/Notification providers | Abstraction | ✅ new | ✅ Cache only | 2nd implementation of each |
| Fail-fast config | Startup | ✅ new | ✅ 9 tests | Secrets manager (fleet) |
| Structured logging + correlation IDs | Observability | ✅ new | N/A (not unit-testable) | pino + APM |
| Health/readiness split | Observability | ✅ new | N/A | Load-balancer readiness gating |
| API versioning + validation | API design | ✅ new | ⚠️ partial | Full client migration to v1 |
| Rate limiting (per-doctor + AI tier) | Security/cost | ✅ new | ✅ 6 tests | Redis-backed store (fleet) |

**Honest gaps, stated plainly (see [TESTING_STRATEGY.md](#testing-strategy) for the full testing-gap discussion):** the job queue, ASR provider, optimistic-lock conflict path, and transactional-delete rollback all lack automated tests — each would need either a Postgres test double or a real integration-test harness (`supertest` + a test database), which is a genuinely larger lift deliberately not rushed into this pass.

## What's deliberately NOT built, and why

| Not built | Why |
|---|---|
| Kubernetes | One process, one Render instance — nothing to orchestrate. |
| Kafka | The queue's actual requirements (durability, retry, per-session ordering) are fully met by a Postgres table at this scale. |
| Redis Cluster | No Redis at all yet — plain Redis (not a cluster) is the first step if a second instance is ever added. |
| Multi-region | Single-region matches a single-country user base with no latency complaint driving it. |
| A config/secrets service | One process, one env read at boot — a zod schema + exit is the complete solution. |

---
**Next:** [DESIGN_DECISIONS.md](#design-decisions) for the alternatives-comparison view of each pattern above, or [FAILURE_SCENARIOS.md](#failure-scenarios) for the failure-mode-first view.

---


# MVP vs. Production: Where This Repository Sits

**Audience:** anyone assessing engineering maturity — managers, interviewers, the author. **Prerequisites:** [PRODUCTION_ENGINEERING.md](#production-engineering). **Reading time:** ~15 min.
**Related:** [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) (what changes as usage grows) · [DESIGN_DECISIONS.md](#design-decisions)

The single most useful thing this document does: it places this repository on a five-point spectrum, honestly, dimension by dimension, instead of a single "is it production ready?" verdict (which doesn't answer the right question — see the closing section).

## The five tiers

| Tier | What it means |
|---|---|
| **Typical CRUD project** | A tutorial-grade app: forms → database, no error handling beyond try/catch-and-log, no tests |
| **Typical student project** | Adds some structure (MVC, maybe an ORM), still no resilience thinking, "it works on my machine" |
| **Startup MVP** | Ships fast to validate a market; deliberately skips reliability work to move quickly, usually with a stated "fix later" list |
| **This repository** | Free-tier infrastructure, but production-grade *patterns* deliberately applied — see below |
| **Enterprise production** | Real infrastructure to match: multi-instance, managed queues, paid observability, 24/7 on-call |

## The comparison

| Dimension | CRUD project | Student project | Startup MVP | **This repository** | Enterprise production |
|---|---|---|---|---|---|
| **Architecture** | Single file, no layers | MVC, tight coupling | Monolith, some services split off under pressure | Monorepo, provider-abstraction seams, single deployable API process | Multi-service, independently deployable, service mesh |
| **Reliability** | None — first error crashes or corrupts | try/catch around obvious spots | "Mostly works," manual restarts | Retry+backoff+circuit-breaker at 2 layers (ASR, LLM), durable queue with crash/hang recovery | Multi-region failover, chaos engineering |
| **Observability** | `console.log` | Maybe a log file | Basic logs, no correlation | Structured JSON logs + correlation IDs (`AsyncLocalStorage`), liveness/readiness split | Full APM (Datadog/Honeycomb), distributed tracing, SLO dashboards |
| **Logging** | Ad-hoc prints | Ad-hoc prints | `[tag] message` strings | Structured, JSON-lines, correlation-ID-tagged | Centralized log pipeline, structured + sampled + retained per policy |
| **Retries** | None | None | Maybe one `try` with a manual re-click | Automatic, transient/permanent classified, exponential backoff, bounded | Same pattern + provider-level fallback + jittered backoff at scale |
| **Timeouts** | None (hangs forever) | None | Framework default (often none) | Explicit per-call timeout (`withTimeout`, `AbortSignal`) | Same + per-hop timeout budgets across a service mesh |
| **Circuit breakers** | Unknown concept | Unknown concept | Not built (no time) | Built, generic, reused across ASR and LLM providers | Same + shared/distributed breaker state (Redis) across instances |
| **State machines** | Implicit, unchecked status strings | Same | Same, "we'll add validation later" | Explicit, enforced, tested (`sessionStateMachine.ts`) — **caught a real compliance bug** | Same + often modeled in a workflow engine for cross-service steps |
| **Concurrency** | Unaware of the concept | Unaware | Race conditions accepted as "unlikely" | Compare-and-swap on every status/lock-token write; `CONCURRENCY=1` job runner is a deliberate, documented bound | Distributed locks, optimistic concurrency at scale, partitioned work queues |
| **Transactions** | Multi-step writes with no wrapping | Same | Same, "we haven't seen it break yet" | Single-database operations wrapped in Postgres functions (real ACID atomicity) | Same + saga pattern / distributed transactions across services |
| **Queues** | None — synchronous only | None | `setTimeout`, fire-and-forget | Durable Postgres-backed queue: retry, backoff, crash recovery, stuck-job reaper | Managed broker (SQS/Kafka), dead-letter queues, consumer groups |
| **Storage** | Direct DB blobs or local disk | Local disk | Direct cloud SDK calls, scattered | `StorageProvider` interface, one implementation, swap-ready | CDN-fronted, multi-region replicated object storage |
| **Testing** | None | Maybe one test file, never run | "We'll add tests after launch" | Unit tests on the riskiest new pure logic (circuit breaker, state machine, retry classification, config, rate-limit keying) — **honestly, no integration tests yet** | Unit + integration + contract + load + chaos testing, CI-gated |
| **Security** | Plaintext secrets, no auth checks | Basic auth, no ownership checks | Auth present, ownership checks inconsistent | JWT verified locally (JWKS), RLS defense-in-depth, ownership enforced in every route, rate limiting, consent audit trail, step-up re-auth for signoff | Same + WAF, pen-testing, SOC2/ISO audit, secrets manager with rotation |
| **Deployment** | Manual FTP/SSH | Manual | Push-to-deploy, no gate | CI (lint/typecheck/test/build) gates every merge; fail-fast config validation gates every boot | Blue/green or canary deploys, automated rollback, multi-region |
| **Operations** | None | None | "Ping me if it's down" | Manual backup script + on-demand GitHub Action, preflight script, health/readiness endpoints | 24/7 on-call, automated PITR backups, runbooks, incident postmortems |
| **Scalability** | Untested | Untested | "We'll deal with it if we get there" | Single-instance-correct patterns that don't *break* at >1 instance, just don't yet *coordinate* (see [SYSTEM_DESIGN.md §6](#system-design)) | Horizontal autoscaling, load-balanced, multi-region |
| **Engineering judgement** | Not yet developed | Learning fundamentals | Deliberately deferred for speed — often undocumented as such | **Explicitly reasoned** — every simplification states why, whether it's reasonable, and how it evolves (this entire doc set) | Assumed baseline; judgment shows up in *which* enterprise tool, not *whether* to build resilience at all |

## The one distinction that matters most

A **startup MVP** and **this repository** can look similar from the outside (both run on cheap infrastructure, both are single-instance) — the difference is *why* and *whether it's disclosed*:

- An MVP skips retry logic because there's no time, and usually doesn't say so.
- This repository's job queue, circuit breakers, and state machine exist *specifically because* those failure modes were identified as real risks for a clinical-data product — and where something genuinely was simplified (in-memory rate limiter, no route-level integration tests, manual backups), it's stated explicitly, with the reasoning, in [PRODUCTION_ENGINEERING.md](#production-engineering) and [TESTING_STRATEGY.md](#testing-strategy).

**The honest answer to "is this production ready?"** is not a single yes/no — it's tier-by-tier, exactly like the table above. Safe to run for one doctor today; not safe to run for 10,000 doctors without the evolution steps in [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users). Both statements are true at once, and a reviewer who understands that distinction is the audience this whole documentation set is written for.

---
**Next:** [DESIGN_DECISIONS.md](#design-decisions) — the reasoning behind each specific choice in the table above.

---


# Design Decisions

**Audience:** anyone asking "why this and not that." **Prerequisites:** [PRODUCTION_ENGINEERING.md](#production-engineering) (this doc doesn't re-explain *what* each pattern does — only *why it was chosen over the alternatives*). **Reading time:** ~20 min.
**Related:** [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits) · [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) (when a decision below would flip)

Each entry is a lightweight ADR (Architecture Decision Record): Context → Decision → Alternatives (compared, not just listed) → Consequences → Enterprise evolution trigger.

---

### ADR-1: Why a `QueueProvider` interface (and Postgres, not Redis/SQS, behind it)

- **Context:** async work (transcribe, generate note, generate summary) must survive process restarts and retry transient failures, on a $0/month budget.
- **Decision:** one interface (`enqueue(type, sessionId, payload)`), one implementation (`postgresQueueProvider` in `jobs.ts`), backed by a `processing_jobs` table.
- **Alternatives compared:**

  | Option | Durability | New infra | Fits this app's scale |
  |---|---|---|---|
  | `setTimeout` fire-and-forget (original) | ❌ lost on restart | none | No — the actual bug this replaced |
  | BullMQ + Redis (what this repo used *before*) | ✅ | Redis (paid past free-tier limits) | Over-provisioned for current load |
  | **Postgres table (chosen)** | ✅ | none — already have Postgres | ✅ |
  | AWS SQS | ✅ | AWS account, IAM, cost | Over-provisioned |
- **Consequences:** hand-rolled claim/settle/lease logic (more code to review than "just call BullMQ") in exchange for zero new infrastructure. The compare-and-swap claim (`UPDATE ... WHERE status='pending'`) happens to already be safe for >1 instance — a benefit not originally required but validated during the production-readiness audit.
- **Enterprise evolution trigger:** a *measured* Postgres claim-throughput ceiling (not "we might scale someday") — see [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users).

### ADR-2: Why an `LLMProvider` abstraction (mirroring `ASRProvider` exactly)

- **Context:** Gemini was called through one hardcoded function with no retry/timeout/circuit-breaker, while the ASR side already had all three, correctly.
- **Decision:** build `LLMProvider` as a structural mirror of the already-proven `ASRProvider` — same transient/permanent error split, same retry/backoff shape, same circuit-breaker wrap.
- **Alternatives compared:**

  | Option | Consistency with existing code | Effort |
  |---|---|---|
  | Patch the existing function with ad-hoc retry | Low — a one-off pattern to learn | Low |
  | **Mirror `ASRProvider`'s abstract-class pattern (chosen)** | High — one mental model for both AI integrations | Medium |
  | Pull in a generic retry library (e.g. `p-retry`) | Medium — solves retry, not the transient/permanent classification or circuit breaking | Low, but incomplete |
- **Consequences:** a reviewer who understands `ASRProvider` understands `LLMProvider` for free. The cost is a small amount of duplication between the two abstract classes (both have their own `withTimeout`+retry+breaker wiring) rather than one shared generic base — judged acceptable because forcing a shared abstract base across two genuinely different call shapes (`transcribe(url, opts)` vs `generateStructured(opts)`) would add generic-type complexity for a two-user benefit.
- **Enterprise evolution trigger:** a second LLM vendor (Anthropic/OpenAI) — write a second `LLMProvider` subclass, add a fallback wrapper.

### ADR-3: Why a `CacheProvider` (and why in-memory, not Redis, today)

- **Context:** `GET /api/analytics` recomputes three full aggregations over a doctor's entire history on every request.
- **Decision:** a 4-method interface (`get`/`set`/`delete`), one implementation (`InMemoryCacheProvider`, a `Map` with TTL), 60s TTL on the analytics response.
- **Alternatives compared:**

  | Option | Correct for 1 instance | Correct for >1 instance | New infra |
  |---|---|---|---|
  | No cache | ✅ (just slower) | ✅ | none |
  | **In-memory `Map` (chosen)** | ✅ | ⚠️ each instance caches independently (redundant work, not wrong results) | none |
  | Redis/Upstash | ✅ | ✅ | a paid/managed service |
- **Consequences:** this is explicitly *not* a simplified stand-in for "real" caching — for exactly one process, a `Map` with TTL **is** the correct solution, not a corner cut. It stops being sufficient only past one instance.
- **Enterprise evolution trigger:** a second Render instance.

### ADR-4: Why a `StorageProvider` interface with only one implementation

- **Context:** `supabase.storage.from(bucket)` calls were scattered directly across `processor.ts`, `sessions.ts`, `deletion.ts`.
- **Decision:** wrap them in a 4-method interface (`upload`/`download`/`remove`/`getSignedUrl`), one implementation (`SupabaseStorageProvider`).
- **Alternatives compared:** leave the direct calls (lower abstraction cost, but a future storage migration — e.g. to S3 — becomes a grep-and-replace across 3 files) vs. build the interface now (small cost today, and storage is judged the piece of infrastructure *most* likely to actually change in a real deployment).
- **Consequences:** honestly disclosed as "keeping the door open cheaply," not solving a problem that exists yet — there's no second implementation planned.
- **Enterprise evolution trigger:** an actual decision to move off Supabase Storage (e.g., cost, or needing a CDN in front of audio).

### ADR-5: Why circuit breakers (generic, shared, not ad-hoc per provider)

- **Context:** retry alone means every queued job independently re-discovers a real outage, multiplying load on an already-struggling dependency.
- **Decision:** one generic `CircuitBreaker` class (closed/open/half-open), reused by `LLMProvider` (and structurally available to `ASRProvider`, though not yet wired there — see [PRODUCTION_ENGINEERING.md](#production-engineering) for what's actually wired vs. available).
- **Alternatives compared:** a library (e.g. `opossum`) vs. hand-rolled — hand-rolled chosen because the actual requirement (3 states, a failure threshold, a reset timeout) is genuinely small, and a hand-rolled version is fully readable/testable in one file rather than a dependency with its own surface area to learn.
- **Consequences:** in-process state — correct for exactly one process; the fair cost is per-instance breakers not agreeing once there's more than one.
- **Enterprise evolution trigger:** >1 instance calling the same upstream → shared breaker state (Redis).

### ADR-6: Why retries are classified (transient vs. permanent), not blanket

- **Context:** a naive "retry everything N times" would waste 3 attempts retrying a 401 (bad credentials) that will never succeed, delaying the doctor-visible failure state for no benefit.
- **Decision:** every provider error is thrown as either a `*TransientError` (retry) or `*PermanentError` (fail immediately) — enforced by the type system, not a runtime string check.
- **Alternatives compared:** HTTP-status-code-based blanket rules (retry all 5xx, fail all 4xx) — close to what's actually implemented, but with explicit exceptions (429 rate-limit is a 4xx yet transient; a 400 matching a context-length message is permanent) that a blanket rule would get wrong.
- **Consequences:** each provider's `classifyError`/`doTranscribe` implementation carries the judgment calls (see `geminiProvider.ts`, `goqiivertex.ts`) — more code per provider, but correctness that a blanket rule can't achieve.
- **Enterprise evolution trigger:** none — this pattern doesn't change with scale, only with adding new providers (each needs its own classification).

### ADR-7: Why timeouts are enforced generically (`withTimeout`/`Promise.race`), not per-SDK

- **Context:** the `@google/genai` SDK exposes no reliable `AbortSignal` hook, unlike the ASR providers' plain `fetch()` calls (which pass `AbortSignal.timeout(...)` directly).
- **Decision:** a generic `withTimeout(promise, ms, onTimeout)` helper using `Promise.race`, usable regardless of whether the underlying call supports cancellation.
- **Alternatives compared:** wait for the SDK to add abort support (not controllable) vs. `Promise.race` (works today, at the cost of not actually cancelling the underlying in-flight call — it just stops *waiting* for it).
- **Consequences:** a timed-out Gemini call may still complete in the background after this app has moved on — wasted work, not a correctness bug (the result is simply discarded).
- **Enterprise evolution trigger:** none directly; would revisit only if wasted background API calls became a measurable cost concern.

### ADR-8: Why an explicit session state machine (not implicit status strings)

- **Context:** `sessions.status` transitions were unchecked string literals; a real bug (session abandonment with no status precondition) was found by building this.
- **Decision:** a pure-function transition table (`ALLOWED_TRANSITIONS`), checked before every write.
- **Alternatives compared:** a DB `CHECK` constraint/trigger (pushes the same logic into SQL — harder to unit test, worse error messages) vs. a full workflow engine like Temporal (solves cross-service orchestration, a problem this single-process app doesn't have) vs. **a plain TypeScript pure function (chosen)**.
- **Consequences:** an extra read-before-write on every status change — two round-trips instead of one, judged acceptable since status changes are infrequent per session.
- **Enterprise evolution trigger:** if session processing ever spans independently-deployed services, revisit as a real workflow/orchestration problem.

### ADR-9: Why optimistic locking (not pessimistic locks, not CRDTs)

- **Context:** concurrent note edits (two tabs) needed *some* conflict handling; conflicts are rare, not constant.
- **Decision:** a `updated_at` version token, client echoes it back, server conditions the write on it matching.
- **Alternatives compared:** pessimistic locks (`SELECT ... FOR UPDATE` held across an editing session) — real complexity (acquisition, timeout, deadlock) for a rare-conflict workload; CRDTs/OT (Google-Docs-style live merge) — solves simultaneous collaborative editing, a feature this product doesn't have.
- **Consequences:** a real conflict surfaces as "reload and redo one save," not a seamless merge — an acceptable UX cost given how rarely it should actually fire.
- **Enterprise evolution trigger:** the product adding real-time multi-user collaborative note editing (a different feature, not a scaling trigger).

### ADR-10: Why transactional cascade delete via Postgres functions (not app-level orchestration)

- **Context:** 5+ separate `DELETE` calls with no transaction wrapping risked partial deletion on a mid-sequence failure.
- **Decision:** `delete_session_cascade(uuid)` / `erase_session_audio(uuid)` — plpgsql functions, each one implicit transaction.
- **Alternatives compared:** application-level try/catch with manual compensating deletes (strictly worse than a real transaction, more code, still not atomic) vs. a distributed-transaction/saga pattern (solves multi-database atomicity, a problem that doesn't exist with one database) vs. **a single Postgres function (chosen)**.
- **Consequences:** some business logic now lives in SQL rather than entirely in TypeScript — a real, disclosed cost to "one place to read the logic."
- **Enterprise evolution trigger:** session data ever spanning multiple independently-owned databases (not anticipated).

### ADR-11: Why correlation IDs via `AsyncLocalStorage` (not manual threading or a header-only convention)

- **Context:** one request's log lines (across middleware, route handler, and any background job it kicked off) needed a shared identifier with zero call-site plumbing.
- **Decision:** `AsyncLocalStorage.run(correlationId, next)` at the top of the middleware chain; `logger.*` reads it automatically.
- **Alternatives compared:** passing a `correlationId` parameter through every function call (correct, but a large, invasive diff touching every function signature) vs. **`AsyncLocalStorage` (chosen)** — zero signature changes, works across the whole async chain automatically.
- **Consequences:** a small, well-known Node gotcha — `AsyncLocalStorage` context can be lost across certain non-standard async patterns (raw callbacks not wrapped in a Promise) — not hit in this codebase's actual call patterns, but worth knowing.
- **Enterprise evolution trigger:** none — this is the same mechanism a real OpenTelemetry SDK uses internally.

### ADR-12: Why structured (JSON-line) logging over the existing `[tag]` console prefixes

- **Context:** free-tier hosting (Render) gives stdout capture and nothing else — no APM.
- **Decision:** every log call emits one JSON object (`timestamp`, `level`, `message`, `correlationId`, `...meta`).
- **Alternatives compared:** a full library (pino/winston) now vs. a hand-rolled shim now with the *same call-site shape* a real library would have (chosen) — deferring the library choice without deferring the discipline of structured logging.
- **Consequences:** less human-skimmable in a raw terminal than the old prefixes; fully machine-queryable, which matters more as log volume grows.
- **Enterprise evolution trigger:** any real log volume or the addition of an APM — swap `logger.ts`'s internals only.

### ADR-13: Why a separate `/ready` endpoint (not making `/health` dependency-aware)

- **Context:** `/health` returning `{ok:true}` unconditionally meant Render couldn't tell "process alive" from "process actually able to serve requests" — but making `/health` itself dependency-aware would risk Render restart-looping a healthy process during a transient Supabase blip.
- **Decision:** keep `/health` cheap and unconditional (liveness — "should this process be killed and restarted"); add `/ready` (readiness — "should traffic be sent here right now"), which actually checks Supabase.
- **Alternatives compared:** one endpoint doing both jobs (simpler, but conflates two different consumers' questions) vs. **two endpoints (chosen)**, matching the standard Kubernetes liveness/readiness distinction even though this app doesn't run on Kubernetes — the distinction is useful independent of the orchestrator.
- **Consequences:** `/ready` currently has no consumer (single instance, no load balancer) — built ahead of need, cheaply, because the distinction itself prevents a real misconfiguration (wiring Render's health check to a dependency-aware endpoint).
- **Enterprise evolution trigger:** a load balancer in front of >1 instance would start actually calling `/ready`.

### ADR-14: Why zod request validation on 2 endpoints, not all of them

- **Context:** zod was already a dependency (validating LLM tool-call output); nothing validated *incoming* request bodies with it.
- **Decision:** apply `validateBody(schema)` to the two highest-traffic write paths (`POST /sessions`, `PATCH /note`) — not a blanket sweep.
- **Alternatives compared:** validate everything now (higher risk of touching 13 other already-correct, already-tested-by-usage endpoints in one pass) vs. **validate the two highest-value endpoints, leave the rest as a disclosed follow-up (chosen)**.
- **Consequences:** inconsistent validation coverage today — an honest, stated gap, not an oversight.
- **Enterprise evolution trigger:** none needed — this is a mechanical follow-up whenever the remaining endpoints are next touched.

### ADR-15: Why "provider abstraction" as the repeated pattern, applied selectively

- **Context:** across ADR-1 through ADR-4, the same shape recurs: interface + one implementation. Applying it *everywhere* (e.g., wrapping the Supabase Postgres client itself in a `DatabaseProvider`) would be premature abstraction with zero payoff.
- **Decision:** apply the pattern only where at least one of these is true: (a) a second implementation is plausible in this product's near future (ASR vendors — explicitly, per the PRD, a bake-off is expected), or (b) the current implementation is genuinely likely to change (Storage → S3), or (c) it solves a real current problem (Cache).
- **Where it was deliberately NOT applied:** the Postgres client itself (`supabase` singleton) — no plausible second database vendor in this product's roadmap; abstracting it would be pure speculation.
- **Consequences:** a consistent, teachable pattern across the codebase, without becoming a rule applied mechanically everywhere.
- **Enterprise evolution trigger:** N/A — this is a judgment call re-applied fresh each time a new integration point appears.

---
**Next:** [FAILURE_SCENARIOS.md](#failure-scenarios) — what happens when these decisions are put under real failure conditions.

---


# Failure Scenarios

**Audience:** engineers, SREs, interview prep for "tell me about a failure mode." **Prerequisites:** [ARCHITECTURE.md](#architecture). **Reading time:** ~30 min (reference document — not meant to be read linearly).
**Related:** [PRODUCTION_ENGINEERING.md](#production-engineering) (the mechanisms referenced below) · [OPERATIONS.md](#operations) (runbooks) · [LEARNING_JOURNEY.md](#learning-journey) (the real ones, narrated)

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
| 17 | ASR vendor auth key expired/revoked | HTTP 401/403 | Transcription fails for every session | `ASRPermanentError` — no wasted retries; session → `transcription_failed` immediately | Error classification in each provider | Alert on first permanent-auth failure (not built — see [PRODUCTION_ENGINEERING.md](#production-engineering) gap list) |
| 18 | ASR vendor rate limit (429) | HTTP 429 | Transcription delayed under load | `ASRTransientError(RATE_LIMIT)` → retried with backoff | Same mechanism as #16 | Provider-side quota monitoring/alerting |
| 19 | Audio format rejected by vendor | HTTP 400/415/422 | Transcription fails | `ASRPermanentError(INVALID_AUDIO)` — no retry (retrying won't fix a format problem) | Classification per provider | Format validation client-side before upload |
| 20 | ASR returns no intelligible speech | Vendor-specific sentinel (e.g., GOQii Vertex returns literal `"NONE"`) | Doctor would get a fabricated or empty note otherwise | Treated as a **hard, permanent** failure — "No intelligible speech detected," not silently passed to the LLM | `goqiivertex.ts` — deliberate clinical-safety choice, documented in-code | Same — this is a correctness choice, not a scale one |
| 21 | ASR misassigns speaker order (doctor labeled as patient) | Doctor notices during review | Confusing transcript, but not silently wrong data | "Swap doctor / patient" one-click fix in `ReviewEditor.tsx` | Manual correction UI, not automatic detection | Voice-print-based speaker ID (a real ASR-quality investment, not a resilience pattern) |
| 22 | `ASR_PROVIDER=mock` accidentally active in production **[REAL — the exact footgun `render.yaml`'s blueprint default creates]** | Loud boot-time warning if `process.env.RENDER` is set | **Silently fabricated transcripts served to real doctors** | Fail-fast config (`config.ts`) prints an impossible-to-miss warning; doesn't hard-fail because mock is legitimate for local dev | `loadConfig()` — see [PRODUCTION_ENGINEERING.md §8](#production-engineering) | A staging/production environment flag that *does* hard-fail on `mock` |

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
**Next:** [SECURITY.md](#security) for the security-specific deep dive, or [LEARNING_JOURNEY.md](#learning-journey) for how the real ones above were actually found, in order.

---


# Security

**Audience:** security reviewers, engineers. **Prerequisites:** [ARCHITECTURE.md](#architecture). **Reading time:** ~18 min.
**Related:** [FAILURE_SCENARIOS.md §G](#failure-scenarios) (security failure modes) · [DESIGN_DECISIONS.md](#design-decisions) · `docs/compliance/DPDP_CHECKLIST.md`, `docs/legal/DPA_TEMPLATE.md` (compliance-specific, pre-existing)

This document uses this repository as the running example for every security control discussed — no generic OWASP-101 content without a direct tie to actual code.

## 1. Threat model (who, and what they want)

| Actor | Capability | What they'd want |
|---|---|---|
| Unauthenticated internet client | Can hit any public endpoint | Enumerate/scrape data, abuse AI-triggering endpoints to run up cost |
| A doctor (authenticated, legitimate) | Valid JWT for their own account | Accidentally or maliciously access another doctor's patients |
| A malicious insider with DB access | Direct Postgres access (bypasses the API entirely) | Tamper with consent records, alter a signed-off note |
| A client-side attacker (XSS, compromised browser extension) | Runs JS in a doctor's authenticated session | Exfiltrate a session token, act as that doctor |

## 2. Authentication

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as requireAuth middleware
    participant JWKS as Supabase JWKS endpoint
    participant Net as Supabase Auth (network)

    C->>MW: Authorization: Bearer <jwt>
    MW->>MW: decodeProtectedHeader() — read alg
    alt asymmetric (ES256/RS256 — current default)
        MW->>JWKS: jwtVerify() using cached public key
    else legacy HS256
        MW->>MW: jwtVerify() using SUPABASE_JWT_SECRET
    end
    alt local verification succeeds
        MW-->>C: req.doctorId set, continue
    else no local verifier / verification throws
        MW->>Net: supabase.auth.getUser(jwt) [authoritative fallback]
        Net-->>MW: user or error
    end
```

**Why local verification, and why the fallback matters:** the hot path (4s status polling + chunk uploads during an active recording) previously called Supabase's GoTrue over the network on *every single request*. Verifying the JWT signature locally against the cached JWKS public key removes that round-trip — a real latency win. The network fallback exists so a misconfiguration (missing `SUPABASE_JWT_SECRET`, a JWKS fetch blip) **degrades to the old, slower-but-correct behavior rather than locking doctors out or accepting an invalid token**. `apps/api/src/lib/authToken.ts`.

**A subtlety worth defending in an interview:** what if local verification *throws* (not just "no verifier configured")? The code deliberately treats that as ambiguous — "could be a genuinely bad token OR a transient JWKS fetch issue" — and defers to the network check rather than guessing, because a false rejection (denying a legitimate doctor) and a false acceptance (accepting a forged token) are not symmetric risks; when unsure, fall back to the source of truth.

## 3. Authorization

**The single most important security fact about this codebase:** the API uses Supabase's **service-role key** for all database access — a credential that **bypasses Row Level Security entirely**. This means:

- RLS policies ([migration 0010](../supabase/migrations/0010_rls.sql)) are **defense-in-depth**, not the primary authorization control. They protect against a *direct* client using the anon/authenticated key — not against a bug in the API's own ownership checks.
- The **actual** authorization boundary is application code: every route that touches a specific resource fetches it scoped by `doctor_id = req.doctorId`, and 404s (not 403s — deliberately not revealing "this exists but isn't yours") if it doesn't match. See `getOwnedSession()`, `getOwnedPatient()` in the route files.

```mermaid
flowchart TB
    Req[Incoming request] --> Auth[requireAuth: verify JWT, set req.doctorId]
    Auth --> Route[Route handler]
    Route --> Own["getOwnedSession(req, id):\nSELECT * WHERE id=? \n then check row.doctor_id === req.doctorId"]
    Own -->|mismatch or missing| NotFound[404 — never reveals existence]
    Own -->|match| Proceed[Proceed with service-role query]
```

**Why this matters for a reviewer to understand:** if you only checked "is RLS enabled," you'd miss that RLS is *not actually enforced* for this API's own traffic — the real control is the `doctor_id` equality check repeated in every route. This is a legitimate, common pattern (service-role backends bypass RLS by design), but it means **every new route must remember the ownership check** — there's no framework-level guarantee. This is the kind of thing a code reviewer should specifically look for on every new endpoint.

## 4. Consent & attestation (the compliance-critical security controls)

| Control | Mechanism | Why it's a security control, not just compliance |
|---|---|---|
| **Hard consent gate** | `POST /sessions` rejects unless `consent.agreed === true` — enforced in the zod schema itself, not a separate check | Prevents a client bug from ever creating a session without recorded consent |
| **Immutable consent audit log** | `consent_log` table, `UPDATE`/`DELETE` blocked by a Postgres trigger unconditionally ([migration 0009](../supabase/migrations/0009_consent_log.sql)) | Even a compromised service-role key or a rogue admin **cannot** edit consent history — the DB itself refuses |
| **Attributable sign-off** | `POST /signoff` requires a **fresh** re-authentication (password/OTP within `REAUTH_MAX_AGE_SECONDS=300`), recorded with method/IP/user-agent | Prevents "someone left their laptop unlocked" from producing a legally-attributed signature; the `iat` claim proves the re-auth was *just now*, not a replayed old token |
| **Terminal state enforcement** | `final`/`abandoned` have zero outgoing transitions in the state machine | A signed-off record cannot be un-signed or abandoned by any code path, including future bugs — enforced structurally, not by convention |

## 5. Input validation & injection surface

| Surface | Control |
|---|---|
| Request bodies (2 endpoints) | zod schema validation (`validateBody`) — see [DESIGN_DECISIONS.md ADR-14](#design-decisions) for why not all endpoints yet |
| SQL injection | Not directly possible via the Supabase JS client (parameterized under the hood); the two Postgres *functions* (migration 0018) take a single typed `uuid` parameter, no string concatenation |
| File upload | `multer.memoryStorage()`, 10MB cap, `contentType` from the client is trusted for storage metadata only (not executed) |
| XSS | React's default JSX escaping; no `dangerouslySetInnerHTML` in the reviewed components |

## 6. Rate limiting as a security control

Covered in depth in [PRODUCTION_ENGINEERING.md §11](#production-engineering) and [DESIGN_DECISIONS.md ADR-?](#design-decisions) — the security-relevant summary: `doctorOrIpKey()` buckets by a JWT's `sub` claim **without verifying it**, which is safe *only* because `requireAuth` (which does verify) still gates the actual route. The real security bug this pass caught: `express-rate-limit` v8 flagging bare `req.ip` as an IPv6 rate-limit bypass vector, fixed with the library's `ipKeyGenerator` helper (see [FAILURE_SCENARIOS.md #46](#failure-scenarios)).

## 7. Transport & headers

- `helmet()` — baseline headers (HSTS, `X-Content-Type-Options`, frameguard).
- CORS locked to a single configured origin (`WEB_ORIGIN`), not a wildcard.
- `app.set("trust proxy", 1)` — trusts exactly one upstream proxy (Render's), so `req.ip` and the rate limiter see the real client address, not the proxy's — misconfiguring this (trusting more hops than actually exist) is a common rate-limit-bypass mistake, avoided here by setting the exact hop count rather than `true`.

## 8. Secrets handling

| Secret | Where it lives | Never exposed to |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Render env var, `.env` locally (gitignored) | The browser — only `NEXT_PUBLIC_*`-prefixed vars reach the client bundle |
| `GEMINI_API_KEY` | Same | Same |
| ASR vendor keys | Same | Same |
| `.env` files | Gitignored (`.gitignore`) | Version control |

**Gap, disclosed:** no secrets *rotation* mechanism or manager (Vault, AWS Secrets Manager) — a single-developer, free-tier project reasonably relies on manual rotation via the hosting platform's dashboard. See [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for when this changes.

## 9. What's NOT built, and why that's a reasonable call today

| Not built | Why reasonable at this scale | When it stops being reasonable |
|---|---|---|
| WAF | Free-tier hosting, low traffic, no history of attack | Real attack traffic observed, or a compliance requirement mandates it |
| Third-party penetration test | Cost, and no paying customers/regulatory trigger yet | Before any real clinical pilot with paying customers |
| SOC2/ISO 27001 audit | Same — and this project's own landing page previously (falsely) claimed ISO 27001 before this was corrected (see [LEARNING_JOURNEY.md](#learning-journey)) | Enterprise customer contracts requiring it |
| Secrets manager with rotation | One process, one developer | A team/fleet needing coordinated rotation |
| Full audit logging of every read (not just consent/signoff) | Cost/complexity disproportionate to current risk | A compliance regime requiring full access logs |

---
**Next:** [PERFORMANCE.md](#performance), or [FAILURE_SCENARIOS.md §G](#failure-scenarios) for security failure modes specifically.

---


# Performance

**Audience:** engineers. **Prerequisites:** [ARCHITECTURE.md](#architecture). **Reading time:** ~15 min.
**Related:** [SYSTEM_DESIGN.md §2, §6](#system-design) (capacity estimate, bottlenecks) · [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) · [FAILURE_SCENARIOS.md](#failure-scenarios)

Every number in this document is either measured from this repository's own data or directly traceable to a specific code decision — no invented benchmarks (this project has, in fact, previously had a fabricated performance claim on its own landing page — "97.8% Transcription Accuracy," "12,482 Visits processed" — removed during a prior pass; see [LEARNING_JOURNEY.md](#learning-journey). This document is the discipline of not repeating that mistake.)

## 1. The one real, measured number

**Median time from end-of-recording to a structured draft note: ~19 seconds** (17 real sessions, median 19.1s). The **mean** was 155s, heavily skewed by a handful of outliers from a regression (see §2) — the lesson embedded in this project's own history: **median, not mean, is the honest statistic when outliers exist and you don't yet know why.**

## 2. A real performance regression, found and fixed

**The bug:** `processTranscribe()` was, at one point in this project's history, changed from fetching a *signed URL* (letting the ASR vendor stream the audio directly from Supabase Storage) to **downloading the entire audio file into the API process, base64-encoding it, and embedding it as a `data:` URL inside the JSON request body** sent to the ASR vendor.

**Why this was catastrophic, concretely:**
- Base64 encoding adds ~33% to payload size.
- The API process now buffers the full audio file in memory per transcription — directly fighting the job runner's `CONCURRENCY=1` design, whose entire point is bounding memory to "one audio buffer in flight" on a small instance.
- Many HTTP gateways cap request body size well under what a base64-encoded 60-minute recording would produce — a likely source of `413`/timeout errors under real load.

**The fix:** reverted to `audioStorage.getSignedUrl()` — the ASR vendor fetches the audio directly from Storage; the API process only ever holds a URL string, never the audio bytes, for this path. (Chunk assembly at finalise-time *does* buffer chunks in memory — see §5 — but that's a bounded, one-time-per-session operation, not a per-transcription-attempt one.)

**The lesson for an interview:** this wasn't caught by a test — it was caught by *reading the code with a specific question in mind* ("does this respect the memory-bounding design the comments claim?"). Automated tests catch regressions in behavior; this was a regression in a *non-functional* property (memory footprint) that produced correct output, just expensively — exactly the kind of bug that slips through a test suite focused on correctness alone.

## 3. N+1 query elimination (pre-existing, verified)

`GET /api/sessions` and `GET /api/patients/:id/sessions` batch note-enrichment into **one query** for all sessions rather than one query per session:

```mermaid
flowchart LR
    subgraph "Before (N+1)"
        S1[Session 1] --> Q1[Query note]
        S2[Session 2] --> Q2[Query note]
        S3[Session N] --> Q3[Query note]
    end
    subgraph "After (batched)"
        A[All session IDs] --> OneQ["ONE query:\nWHERE session_id IN (...)"]
        OneQ --> Map["Map in memory,\nhighest edit_number wins"]
    end
```

`getLatestNotesBySession()` in `apps/api/src/routes/sessions.ts` — fetches all candidate rows in one round-trip, then resolves "latest per session" in application memory rather than N round-trips.

## 4. Caching

`GET /api/analytics` — 60s in-memory TTL cache (`InMemoryCacheProvider`), keyed per-doctor. Full reasoning in [PRODUCTION_ENGINEERING.md §7](#production-engineering) and [DESIGN_DECISIONS.md ADR-3](#design-decisions) — the short version: this is genuinely the complete solution for one process, not a placeholder.

No HTTP-layer caching (no `Cache-Control` headers) anywhere else — correctly absent, since every other response is per-doctor authenticated data that must never be cached by a shared proxy/CDN.

## 5. Memory footprint decisions

| Decision | Where | Why |
|---|---|---|
| `CONCURRENCY = 1` in the job runner | `jobs.ts` | Bounds the API process to one ASR/LLM buffer in flight at a time — the load-bearing assumption behind the whole single-process, free-tier design |
| `multer.memoryStorage()`, 10MB cap | `sessions.ts` chunk upload | Chunks are small (~120KB at 30s/32kbps) — the 10MB cap is generous headroom, not a tight bound; disclosed in [PRODUCTION_ENGINEERING.md §6 bottleneck table](#system-design) as a scaling watch-item for concurrent multi-doctor uploads |
| 32kbps recording bitrate | `RecordingPanel.tsx` | Deliberately low — ample for speech ASR, caps a 60-minute recording at ~14.4MB instead of the ~50-60MB a default browser bitrate would produce |
| Parallel chunk download at finalise | `sessions.ts` | Turns N serial Storage round-trips into one wall-clock round-trip (`Promise.all`) — a real latency win, safe because `Promise.all` preserves array order and the chunks are already sorted |

## 6. Frontend performance

| Technique | Where | Effect |
|---|---|---|
| Code-splitting via `next/dynamic` | `ReviewEditor`/`ReadOnlyView` | Smaller initial route JS — these components (rich editors) aren't needed until a session is opened |
| Adaptive polling (exponential backoff 3s→30s, pauses when tab hidden) | `usePolling.ts` hook | Replaced a fixed 4s-forever poll — less server load, less battery drain, especially once a doctor leaves the tab in the background |
| Landing-page bundle reduction | `apps/web/src/app/page.tsx` | Removing the fabricated customer-stories section (see [LEARNING_JOURNEY.md](#learning-journey)) incidentally shrank the homepage bundle from 28.7kB to 26.1kB — an honest side-effect, not the reason it was removed |

## 7. Latency budget, per pipeline stage (from measured/documented sources)

| Stage | Typical latency | Source |
|---|---|---|
| Chunk upload (per 30s chunk) | Sub-second on a normal connection | 120KB payload |
| Finalise (chunk assembly) | Parallelized download + one upload | `Promise.all` in `sessions.ts` |
| ASR transcription | ~20s typical, up to ~30s before a gateway 502 (GOQii Vertex-documented behavior) | Provider-specific, see `goqiivertex.ts` comment |
| LLM note generation (SOAP) | Part of the ~19s median end-to-end | `LLM_TIMEOUT_MS = 30_000` ceiling |
| LLM prescription extraction | Best-effort, non-fatal if slow/failing | Doesn't block note availability |

## 8. What's NOT measured/optimized, disclosed

- No load testing has been performed — all numbers above are from real but small-scale usage (dev/test-level traffic), not simulated concurrent load.
- No frontend performance budget/monitoring (Lighthouse CI, Web Vitals tracking) is wired up.
- Database query performance hasn't been profiled with `EXPLAIN ANALYZE` — indexes exist on foreign keys and hot-path columns (see migrations) but haven't been validated against a realistic data volume.

---
**Next:** [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for what changes as real load appears, or [OPERATIONS.md](#operations) for day-to-day operational concerns.

---


# Operations

**Audience:** whoever runs this in production (today: the solo maintainer). **Prerequisites:** [ARCHITECTURE.md](#architecture). **Reading time:** ~15 min.
**Related:** [PRODUCTION_ENGINEERING.md §11 backup](#production-engineering) · [FAILURE_SCENARIOS.md](#failure-scenarios) (what these runbooks respond to)

## 1. Deployment topology

```mermaid
flowchart LR
    Dev[Developer pushes to main] --> CI["GitHub Actions CI\nlint -> typecheck -> test -> build"]
    CI -->|on success| Render["Render auto-deploy\napps/api"]
    CI -->|on success| Vercel["Vercel auto-deploy\napps/web"]
    Render --> RenderHealth["healthCheckPath: /health"]
```

| Component | Host | Plan | Notes |
|---|---|---|---|
| API (`apps/api`) | Render | Free | Single instance, region `singapore`, sleeps after 15 min idle |
| Web (`apps/web`) | Vercel | Free | |
| Database/Auth/Storage | Supabase | Free | No PITR on free tier |
| CI | GitHub Actions | Free | `.github/workflows/ci.yml` |
| Backup | GitHub Actions (manual) | Free | `.github/workflows/backup.yml`, `workflow_dispatch` only |

## 2. Deploying a change

1. Push to `main` (or merge a PR) — CI runs `lint → typecheck → test → build` across all 3 workspaces.
2. Render and Vercel auto-deploy on a green `main` (assuming their own git integration is configured — verify in each platform's dashboard, not tracked in this repo).
3. **New migrations require a manual step**: Supabase migrations are **not** applied automatically by CI or by either platform's deploy. Apply via the Supabase Dashboard SQL editor (paste the new migration file) or `supabase db push` — see `README.md` §3 for the mechanics (that part of the README is still accurate).
4. After any deploy touching `apps/api`, hit `GET /health` (liveness) and `GET /ready` (readiness — actually checks Supabase) to confirm.

## 3. Runbook: applying a new database migration

```mermaid
flowchart TB
    A[Write new migration: NNNN_description.sql] --> B[Test locally against a dev Supabase project]
    B --> C{Additive only?\nADD COLUMN / CREATE TABLE}
    C -->|Yes| D[Apply to production via SQL editor or supabase db push]
    C -->|No — modifies/drops existing data| E["STOP: write a backward-compatible\nmigration instead, or run scripts/backup.mjs first"]
    D --> F[Rebuild packages/shared: pnpm --filter @gooqi/shared build]
    F --> G[Deploy apps/api]
```

**Why additive-only matters here specifically:** every migration in this repo (0001→0018) is `ADD COLUMN`/`CREATE TABLE`/`CREATE FUNCTION` — none rewrite or drop existing data. This is what makes them safe to re-run in order on a fresh project (`ALL_MIGRATIONS.sql`) and safe to apply to a live database without a maintenance window.

## 4. Runbook: manual backup

```bash
pnpm backup   # runs scripts/backup.mjs
```

Exports `doctors`, `patients`, `sessions`, `consent_log`, `transcripts`, `clinical_notes`, `prescriptions`, `visit_summaries` to `backups/<timestamp>/*.json`. Deliberately excludes `processing_jobs` (transient) and `audio_chunks` (just storage paths, not the audio itself).

**Before you can run this via GitHub Actions** (`.github/workflows/backup.yml`, `workflow_dispatch`-only): add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as repository secrets (Settings → Secrets and variables → Actions). This was **deliberately not done automatically** during the engineering pass that built this — adding a live service-role credential to CI is a decision for the repository owner to make explicitly, not something to do silently on their behalf.

**Restore procedure:** not automated (free-tier scope) — re-insert the JSON via the Supabase Dashboard's table editor or a small script using the same REST API pattern as `backup.mjs`, in FK-safe order (`doctors` → `patients` → `sessions` → everything else).

## 5. Runbook: preflight check (before `pnpm dev`, or diagnosing "it's not working")

```bash
pnpm preflight
```

Checks: required env vars present, Supabase reachable (and schema applied — hits `/rest/v1/doctors`), Gemini key valid. **Note:** as of this documentation pass, `scripts/preflight.mjs` was corrected to remove a stale `REDIS_URL` check that would have falsely failed a correctly-configured deployment (Redis was removed from the architecture; the check wasn't updated at the time) — see [LEARNING_JOURNEY.md](#learning-journey).

## 6. Runbook: diagnosing a stuck session

1. Check the session's `status` (`GET /api/sessions/:id`) and `failure_reason`.
2. If `transcription_failed` or `note_failed` — the doctor has a **Retry** button in the UI (`POST /sessions/:id/retry`); check server logs (grep by the session's correlation ID if you have one from a client-reported error) for the underlying cause.
3. If stuck in an in-progress status (`transcribing`, `generating_note`) for an unusually long time:
   - Check `processing_jobs` for that `session_id` — is there a `running` row older than 5 minutes? `reapStuckJobs()` should have already recovered it (runs every 10s); if not, check whether the job runner itself is alive (`startJobRunner()` failing silently is logged but non-fatal to the API's HTTP serving).
   - Check `/ready` — if Supabase itself is unreachable, everything downstream stalls.
4. If genuinely stuck with no job row at all — the job never got enqueued; check `enqueueOrRun()`'s fallback path (`queue.ts`) for a `JobsTableMissingError` log line (would mean migration 0015 somehow isn't applied).

## 7. Monitoring today vs. what's missing

| Have | Don't have (disclosed gap) |
|---|---|
| Structured JSON logs to stdout | Centralized log aggregation/search |
| Correlation IDs per request | Distributed tracing across the job queue's async boundary (a job's logs share the session ID, not a request-scoped correlation ID — a real, specific gap worth naming) |
| `/health` (liveness), `/ready` (readiness) | Uptime monitoring / alerting on either endpoint |
| Structured job-failure log lines + `ConsoleNotificationProvider` | Actual paging (SMS/email/Slack) on a permanent job failure |

## 8. Known documentation debt (found during this pass — track and fix)

| Issue | File | Status |
|---|---|---|
| Describes a removed `apps/worker` + BullMQ + Redis + Railway architecture | `README.md` | **Not yet fixed** — flagged here and in [PROJECT_OVERVIEW.md](#project-overview); `docs/` is the accurate source until this is corrected |
| `REDIS_URL` referenced as required | `scripts/preflight.mjs`, `.env.example` | **Fixed** during this pass |
| Fabricated hospital partnerships, fake testimonials, false ISO 27001 claim | `apps/web/src/app/page.tsx` | **Fixed** during this pass — see [LEARNING_JOURNEY.md](#learning-journey) |

## 9. Operational cost, today

**$0/month** — every service used is on its free tier (Render, Vercel, Supabase, GitHub Actions). The one paid cost is per-call: Gemini and whichever ASR vendor is configured (both pay-per-use, not subscriptions). See [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for when this stops being sufficient and what the next cost tier looks like.

---
**Next:** [TESTING_STRATEGY.md](#testing-strategy), or [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for the growth path.

---


# Testing Strategy

**Audience:** engineers, reviewers asking "what's actually tested here." **Prerequisites:** [PRODUCTION_ENGINEERING.md](#production-engineering). **Reading time:** ~12 min.
**Related:** every doc that says "see TESTING_STRATEGY.md" for a gap — this is the canonical answer, not repeated at each call site.

## 1. Philosophy: test the riskiest new logic, not for coverage-percentage

This repo does not chase a coverage number. The rule actually followed: **when adding a non-trivial piece of pure logic (a branch, a state transition, a retry/classification decision, a security-relevant function), leave one test that fails if the logic breaks.** This is deliberately narrower than "test everything" — it means real, high-value gaps exist and are named below, rather than papered over with shallow tests that would pass regardless of correctness.

## 2. What's tested today

| Package | Test runner | Files | What they cover |
|---|---|---|---|
| `packages/shared` | vitest | `eval/wer.test.ts`, `schemas/soap.test.ts`, `signoff.test.ts`, `asr/providers/sarvamShared.test.ts` (pre-existing) | WER/CER metrics, Zod schema shape, sign-off validation rule, a shared ASR-provider helper |
| `packages/shared` | vitest | `resilience/circuitBreaker.test.ts` (new) | Closed→open on threshold, fails fast without calling the function once open, half-open recovery, half-open re-opening on a failed probe |
| `packages/shared` | vitest | `sessionStateMachine.test.ts` (new) | The happy path, manual-retry re-entry, **`final`/`abandoned` as terminal (the exact bug this module was built to catch)**, rejecting same-state transitions, rejecting skipped steps |
| `packages/shared` | vitest | `llm/LLMProvider.test.ts` (new) | Success-first-try, permanent-error-no-retry, transient-retries-then-succeeds, exhausted-retries-rejects, circuit opens after N whole-call failures |
| `packages/shared` | vitest | `cache/CacheProvider.test.ts` (new) | TTL expiry, miss, explicit delete |
| `apps/api` | vitest (newly set up — **zero test infrastructure existed here before this pass**) | `lib/config.test.ts` (new) | Valid-env defaults, missing/malformed required vars, unknown `ASR_PROVIDER`, per-provider missing-key cross-check (including a provider needing two keys) |
| `apps/api` | vitest | `middleware/rateLimit.test.ts` (new) | JWT-sub-based keying, IP fallback (no header / malformed token / no `sub` claim), and the explicit security-boundary note that this is bucketing, not authentication |
| `apps/web` | — | **none** | See §4 |

## 3. A real lesson from writing these tests: fake timers vs. real timers

`LLMProvider.test.ts` originally used `vi.useFakeTimers()` + `vi.advanceTimersByTimeAsync()` to simulate retry backoff without waiting in real time. This produced **flaky "unhandled rejection" warnings** that failed the test run (`vitest run` exited 1) despite every individual assertion passing — a subtle interaction between `Promise.race` (used inside `withTimeout()`) and fake-timer-driven microtask ordering.

**The fix, not a workaround:** made `LLMProvider`'s retry/backoff/timeout/circuit thresholds **constructor-injectable**, defaulting to the production constants. Tests now pass a config with millisecond-scale delays and use **real** timers — the retry loop genuinely runs, just fast. This is a legitimate case where production code changed *for* testability (dependency injection instead of hardcoded module constants), not a compromise.

**Why this belongs in this document specifically:** it's a concrete, repo-specific instance of a general lesson ("don't fight your test framework's fake-timer edge cases — make the code injectable instead") that's far more memorable with the real story than as generic advice.

## 4. What's NOT tested — the honest, named gaps

| Gap | Why it matters | What it would take to close |
|---|---|---|
| **No route-level integration tests anywhere** (`apps/api`, `apps/web`) | The entire HTTP surface — auth, ownership checks, the actual request/response contract — is untested by automation | `supertest` (or similar) + a Postgres test double (e.g., a disposable Supabase local instance, or a mocked Supabase client) |
| Job queue claim/settle logic (`jobs.ts`) | The compare-and-swap correctness was verified by **code review during the audit**, not by an automated test | A test harness simulating concurrent `claimNext()` calls against a real or fake Postgres |
| `ASRProvider`'s retry/backoff (unlike `LLMProvider`, which does have tests) | Same *pattern*, but no test file exists for the ASR side specifically | Mirror `LLMProvider.test.ts`'s approach with a scripted fake ASR provider |
| Optimistic-lock conflict path (`PATCH /note` 409) | Verified by manual/code review, not automated | An integration test creating a conflicting `updated_at` and asserting `409` |
| Transactional cascade delete rollback behavior | Can't be verified without actually forcing a mid-transaction failure against a real Postgres | A test against a real (not mocked) test database |
| Any frontend component (`apps/web`) | Zero test files | React Testing Library / Playwright component tests |

**This table is itself part of the engineering discipline being demonstrated**: naming what isn't tested, with why and what it would take, is more valuable to a reviewer than silence — silence reads as "didn't think about it"; a named gap reads as "thought about it, prioritized honestly."

## 5. CI gating

```mermaid
flowchart LR
    Push[Push / PR to main] --> Lint[pnpm lint]
    Lint --> TC[pnpm typecheck]
    TC --> Test[pnpm test]
    Test --> Build[pnpm build]
    Build -->|all green| Merge[Safe to merge/deploy]
```

`.github/workflows/ci.yml` — `turbo run` fans each step out across all 3 workspaces. **Caveat, disclosed:** `apps/api`'s `lint` script is still `echo no-lint` (a stub, not real linting) — the CI "Lint" step passes trivially for that workspace. `apps/web` has real ESLint via `next lint`. `packages/shared` also stubs lint.

## 6. How to add a test (the pattern this repo actually follows)

1. Identify: is this pure logic (no I/O)? → unit test it directly, real timers unless there's a specific reason not to (see §3).
2. Does it need a fake/scripted dependency (like `ScriptedProvider` in `LLMProvider.test.ts`)? Write the smallest fake that exercises the real code path — not a mock framework, just a class implementing the interface with a scripted response sequence.
3. Run `pnpm --filter <package> test` (or `vitest run` inside the package) before committing — don't rely on CI to discover a broken test.
4. If the logic requires real I/O (a route, a DB call) — this repo currently has no pattern for that (see §4). Don't fake coverage with a shallow mock that would pass regardless of correctness; name the gap instead, the way this document does.

---
**Next:** [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users), or back to [PRODUCTION_ENGINEERING.md](#production-engineering) for the patterns these tests actually verify.

---


# Interview Guide: Every Concept, Taught From Zero

**Audience:** you, preparing to defend this project — assume no prior knowledge of any concept below. **Prerequisites:** none (this is the teaching document; other docs assume you've read this or already know the material). **Reading time:** ~45 min, but meant to be studied, not skimmed.
**Related:** [INTERVIEW_QA_MASTER.md](#interview-qa-master) (drill questions once you've learned the concepts here) · [GLOSSARY.md](#glossary) (quick lookup) · every concept below links to the doc with full implementation detail

Each concept is taught in the same shape: **Plain-English definition → Why it exists (the failure it prevents) → How THIS repo implements it → The exact file/line → A question you should be able to answer unprompted.**

---

## Tier 1 — Beginner (if you're new to backend engineering)

### 1.1 What is a race condition?

**Definition:** two pieces of code both read some shared state, both decide what to do based on the value they read, and both write back — but between the read and the write, the *other* code also acted, so the final result is wrong in a way neither piece of code intended.

**Concrete example from this repo:** two requests both try to claim the same pending job from the queue at nearly the same instant. If each just did "read the job, then update it to `running`," both could succeed — the job would run twice.

**How this repo prevents it:** `claimNext()` in `apps/api/src/lib/jobs.ts` does the update **conditioned on the row still being `pending`** in the same database statement: `UPDATE processing_jobs SET status='running' ... WHERE id=? AND status='pending'`. If two requests race, the database itself guarantees only one `UPDATE` actually changes a row — the loser gets "0 rows affected" and knows it lost.

**Question you should be able to answer:** "Why is checking-then-updating in two separate steps wrong, and what makes the one-statement version safe?" *(Answer: between the check and the update, time passes — arbitrarily little, but nonzero — and another process can act in that gap. A single `UPDATE ... WHERE` is atomic at the database level; there is no gap.)*

→ Full detail: [ARCHITECTURE.md §8](#architecture), [PRODUCTION_ENGINEERING.md §3](#production-engineering)

### 1.2 What is idempotency?

**Definition:** an operation is idempotent if running it twice produces the same result as running it once — no duplicate side effects.

**Concrete example:** a "transcribe" job gets retried after a partial failure. Without an idempotency check, retrying would call the (expensive, paid, non-deterministic) ASR provider a second time and insert a second transcript row.

**How this repo does it:** `processTranscribe()` checks for an existing transcript *first* — if one exists, it skips straight to note generation instead of re-transcribing.

**Question:** "What's the cost of NOT being idempotent here, specifically?" *(Answer: wasted money on a duplicate paid ASR call, and a confusing duplicate-transcript row in the doctor's UI.)*

→ [ARCHITECTURE.md §13](#architecture)

### 1.3 What is a retry, and why isn't "just retry everything" correct?

**Definition:** re-attempting a failed operation, on the theory that the failure might have been temporary.

**Why blind retry is wrong:** if a call failed because the API key is invalid, retrying 100 times will fail 100 times — it wastes time and (for a paid API) money, and delays the point where a human finds out something needs fixing.

**How this repo does it right:** every provider (ASR, LLM) classifies its own errors as **transient** (worth retrying — a timeout, a 5xx, a rate limit) or **permanent** (never retry — bad credentials, malformed input). See `LLMTransientError`/`LLMPermanentError` in `packages/shared/src/llm/errors.ts`.

**Question:** "Give an example of an error that looks like it should always retry, but shouldn't." *(Answer: a 400 "context length exceeded" — retrying with the exact same oversized input will fail identically every time; the input itself needs to change, which a retry loop can't do.)*

→ [DESIGN_DECISIONS.md ADR-6](#design-decisions)

### 1.4 What is a timeout, and why do network calls need one?

**Definition:** a maximum time you'll wait for an operation before giving up, even if it hasn't failed — just hasn't responded.

**Why it matters:** without a timeout, a hung network call (server not responding, not erroring) ties up resources forever — in this repo's case, a "running" job that never settles, blocking that job slot indefinitely.

**How this repo does it:** ASR providers pass `AbortSignal.timeout(ms)` directly to `fetch()`. Gemini's SDK doesn't support that, so `withTimeout()` (`packages/shared/src/resilience/withTimeout.ts`) races the call against a timer using `Promise.race`.

**Question:** "What's the difference between `AbortSignal.timeout` and the `Promise.race` approach, and why does it matter?" *(Answer: `AbortSignal` actually cancels the underlying request; `Promise.race` just stops *waiting* for it — the real call may still complete in the background, its result simply discarded. A real cost, accepted because the SDK gives no better option.)*

→ [DESIGN_DECISIONS.md ADR-7](#design-decisions)

---

## Tier 2 — Intermediate

### 2.1 What is a circuit breaker?

**Definition:** a state machine (closed → open → half-open) that stops calling a failing dependency after enough consecutive failures, instead of retrying every single request against something that's clearly down.

**Why retry alone isn't enough:** if 50 requests are queued and the dependency is genuinely down, retry-with-backoff means all 50 independently discover the outage, each paying the full retry latency. A circuit breaker makes the *first* few discover it, then everyone else fails instantly until a recovery probe succeeds.

**How this repo does it:** `packages/shared/src/resilience/circuitBreaker.ts` — `closed` (normal), `open` (failing fast, no calls attempted), `half_open` (one probe allowed after a cooldown). Wraps `LLMProvider.generateStructured()`.

**Question:** "Why does a single failed probe in `half_open` immediately re-open the breaker, rather than counting it toward the normal failure threshold?" *(Answer: `half_open` exists specifically to test "is it back?" — one bad answer to that specific question is strong evidence it isn't, regardless of the general threshold, which is a slower/more-tolerant knob for the steady state.)*

→ [PRODUCTION_ENGINEERING.md §1](#production-engineering), [DESIGN_DECISIONS.md ADR-5](#design-decisions)

### 2.2 What is optimistic locking (vs. pessimistic locking)?

**Definition:** *optimistic* — don't lock anything; instead, tag each row with a version, and when writing, require the version to still match what you last read. If it doesn't, someone else wrote first — reject, don't overwrite. *Pessimistic* — actually acquire an exclusive lock before editing, blocking anyone else from touching the row until you release it.

**Why optimistic was chosen here:** conflicts (two tabs editing the same note) are rare. Pessimistic locking would add real complexity (lock acquisition, timeout, deadlock handling) to guard against a rare event — a bad trade. Optimistic locking's "cost" (a 409 the user has to reload past) only actually happens when there IS a real conflict.

**How this repo does it:** `clinical_notes.updated_at`, bumped by a DB trigger. Client sends back `expected_updated_at`; server's `UPDATE ... WHERE updated_at = $expected` — zero rows matched means someone else won the race.

**Question:** "What would go wrong if the version token were generated by the *client's* clock instead of the database's?" *(Answer: client clocks can be skewed or wrong relative to each other and to the server — a database-generated timestamp is authoritative and consistent regardless of client clock drift.)*

→ [PRODUCTION_ENGINEERING.md §5](#production-engineering), [DESIGN_DECISIONS.md ADR-9](#design-decisions)

### 2.3 What is a state machine, and why enforce it explicitly?

**Definition:** a system where an entity (here, a session) can only be in one of a fixed set of states, and only certain transitions between states are legal.

**Why "implicit" state machines are dangerous:** if any code path can set `status` to any string, nothing stops an illegal transition — and this repo found a real one: a signed-off (`final`) session could be `abandoned`, with no error, because no code checked the current status before that specific write.

**How this repo does it:** `packages/shared/src/sessionStateMachine.ts` — an explicit `ALLOWED_TRANSITIONS` table, checked before every status write.

**Question:** "Why are `final` and `abandoned` given ZERO outgoing transitions, rather than just excluding the specific illegal ones found?" *(Answer: enumerating a small allow-list — "nothing" — is safer than enumerating a large deny-list of everything that shouldn't be allowed; a deny-list has to be complete to be safe, an allow-list of "none" can't have a gap.)*

→ [ARCHITECTURE.md §11](#architecture), [DESIGN_DECISIONS.md ADR-8](#design-decisions)

### 2.4 What is a durable job queue, and why not just `setTimeout`?

**Definition:** a system for running work asynchronously that survives the process crashing or restarting — the work is recorded somewhere durable (here, a Postgres table) *before* it's attempted, so it can be picked up again if the attempt is interrupted.

**Why `setTimeout` fails:** it only exists in the process's memory. If the process restarts (a deploy, a crash, a free-tier idle spin-down), any in-flight `setTimeout` callback is simply gone — no error, no record, the work never happened and nothing says so.

**How this repo does it:** `processing_jobs` table — a job is `INSERT`ed (durable) before any work starts; a `claimNext()`/`settle()` cycle tracks status, retries, and backoff; `recoverOrphaned()` resets crash-orphaned jobs at boot; `reapStuckJobs()` catches jobs hung in a still-alive process.

**Question:** "Why are there TWO separate recovery mechanisms (`recoverOrphaned` and `reapStuckJobs`) instead of one?" *(Answer: they catch different failure modes — a crashed/restarted process (caught only at the next boot) vs. a hung call inside a process that's still running and never restarts (which `recoverOrphaned` would never see, since it only runs once at boot).)*

→ [ARCHITECTURE.md §8](#architecture), [PRODUCTION_ENGINEERING.md §3](#production-engineering)

---

## Tier 3 — Advanced

### 3.1 What is the provider abstraction pattern, and when is it worth the cost?

**Definition:** define an interface for "a thing your code needs" (storage, an LLM, a cache), and depend on the interface, not a specific vendor's SDK — so a vendor can be swapped by writing a new class, not editing every call site.

**The trap this repo explicitly avoids:** abstracting *everything* "just in case" is premature — this repo deliberately did NOT wrap the Postgres client itself in a `DatabaseProvider`, because there's no plausible second database vendor in this product's roadmap. The pattern is applied only where a second implementation is plausible (ASR vendors — the PRD explicitly calls for a bake-off), where the current choice is likely to change (Storage → possibly S3 later), or where it solves a real current problem (Cache).

**Question:** "You have a `LLMProvider` interface with exactly one implementation. Isn't that YAGNI (You Aren't Gonna Need It)?" *(Strong answer: the interface cost here is small — one abstract class, a handful of methods — and it's already paying for itself independent of ever adding a second vendor: it's what let `LLMProvider` centralize retry/timeout/circuit-breaking in ONE place instead of re-implementing that logic inline in `processor.ts`. The abstraction earns its keep on resilience alone, vendor-swapping is a bonus, not the only justification.)*

→ [DESIGN_DECISIONS.md ADR-15](#design-decisions)

### 3.2 What is the difference between liveness and readiness, and why does it matter which one your health check hits?

**Definition:** *liveness* — "is this process alive and should it be restarted if not?" *Readiness* — "is this process currently able to serve real requests?" A process can be alive but not ready (e.g., its database is unreachable).

**The trap this repo avoided:** making the ONE health-check endpoint dependency-aware seems like an improvement, but if that endpoint is what your host uses to decide "should I kill and restart this process," a transient dependency blip (Supabase hiccups for 2 seconds) would cause an UNNECESSARY restart of a perfectly healthy process — turning a 2-second blip into a full cold-start.

**How this repo does it:** `/health` stays cheap and unconditional (what Render's `healthCheckPath` hits). `/ready` (new) actually checks Supabase — for a human, or a future load balancer.

**Question:** "If you added a second Render instance behind a load balancer tomorrow, which endpoint would the load balancer need to start using, and why not the other one?" *(Answer: `/ready` — the load balancer needs to know "can THIS instance serve traffic right now," which is exactly what readiness answers; `/health`/liveness answers a different question the load balancer doesn't need to ask.)*

→ [DESIGN_DECISIONS.md ADR-13](#design-decisions)

### 3.3 What is a correlation ID, and how does `AsyncLocalStorage` propagate it without passing it everywhere?

**Definition:** a unique identifier attached to one request, included in every log line that request produces (including in code called deep inside the request, and in a background job the request kicked off), so all of them are findable by grepping one ID.

**The naive approach's problem:** passing `correlationId` as a parameter through every function call that might log something is correct but invasive — it changes the signature of nearly every function.

**How `AsyncLocalStorage` solves it:** it's a Node.js primitive that creates a context that automatically propagates through the *entire async call chain* kicked off inside a `.run()` call — including `await`s, `.then()`s, and callbacks — without threading a parameter through any of it. `logger.ts` reads the current context; `requestContext.ts` sets it once, at the top of the middleware chain.

**Question:** "What's a scenario where `AsyncLocalStorage`'s context WOULDN'T automatically propagate?" *(Honest answer: raw callback-based async code not wrapped in a Promise — e.g., a bare Node `EventEmitter` callback registered outside the `.run()` call's continuation — can lose the context. This codebase's actual async patterns (async/await, Promises throughout) don't hit this, but it's a real, known limitation worth naming if asked.)*

→ [DESIGN_DECISIONS.md ADR-11](#design-decisions)

---

## Tier 4 — Staff-level (systems thinking, tradeoffs, judgment)

### 4.1 How do you decide what NOT to build?

This is the single most Staff-level question this project can be used to answer well. The pattern used throughout: **name the specific problem a piece of infrastructure would solve, and check if this system actually has that problem, at its actual current scale (not a hypothetical future one).**

Worked examples from this repo:
- Kafka solves multi-consumer fan-out and very high throughput. This system has one consumer (the job runner) and ~17 sessions total, measured. Not needed.
- Kubernetes solves orchestrating many instances/services. This system has one process. Not needed.
- A distributed transaction / saga pattern solves atomicity *across* databases. This system has one database — a single Postgres function already gives full ACID atomicity, for free. Not needed.

**The Staff-level skill isn't "know these are overkill"** — it's being able to say *precisely why*, tied to a specific, checkable fact about the current system (one process, one database, measured load), not a vague "we're not big enough yet."

### 4.2 How do you know when a "temporary" simplification needs to be revisited?

Every simplification in this codebase has a **named trigger**, not a vague "later":
- In-memory cache/rate-limiter/circuit-breaker → trigger is "a second instance is added" (a concrete, checkable event), not "if we get popular."
- Postgres-backed queue → trigger is "a measured claim-throughput ceiling," not "if it feels slow."
- Manual backup script → trigger is "before any real clinical pilot with paying customers" (stated in [SECURITY.md](#security)).

**Question:** "How would you actually know when you'd hit the Postgres queue's throughput ceiling?" *(Strong answer: measure `claimNext()` latency and job-arrival rate in production; the ceiling is empirical, not theoretical — you'd see queue depth growing faster than jobs drain, which is instrumentable today even without hitting it yet.)*

### 4.3 How do you defend a decision you'd make differently today?

Two real, disclosed examples in this repo:
- Only 2 of ~15 write endpoints have zod request validation — not because the rest don't need it, but because validating them wasn't the highest-value use of the time spent, and doing all of them in one pass risked touching already-correct, already-battle-tested ad-hoc checks for no new bug caught.
- No route-level integration tests exist anywhere — a real gap, not deferred because it's low-value, but because it's a genuinely larger lift (a test HTTP harness + a database test double) than the rest of this pass, and rushing it would produce shallow tests that pass regardless of correctness — worse than honestly naming the gap.

**The Staff-level answer pattern:** "Here's what I'd do differently with more time, here's why I didn't do it now, and here's what it would take" — not defensiveness, not false completeness.

---

## Self-check: can you explain each of these out loud, in under 60 seconds, without notes?

- [ ] Why a compare-and-swap `UPDATE` prevents the double-claim race (§1.1)
- [ ] Why the transcribe job checks for an existing transcript before re-running (§1.2)
- [ ] Why an error being 4xx doesn't automatically mean "don't retry" (§1.3, the 429 exception)
- [ ] Why `Promise.race` for a timeout doesn't actually cancel the underlying call (§1.4)
- [ ] Why a failed half-open probe re-opens the circuit immediately (§2.1)
- [ ] Why the lock token comes from the database, not the client (§2.2)
- [ ] Why `final` has zero outgoing transitions instead of a curated deny-list (§2.3)
- [ ] Why there are two separate job-recovery mechanisms, not one (§2.4)
- [ ] Why `LLMProvider` earns its keep even with one implementation (§3.1)
- [ ] Why `/health` must stay dependency-**un**aware (§3.2)
- [ ] A real limitation of `AsyncLocalStorage` (§3.3)
- [ ] Why Kafka/K8s/Redis Cluster are absent, in terms of THIS system's actual measured scale (§4.1)

If any box is hard to check, re-read that section — then go drill it in [INTERVIEW_QA_MASTER.md](#interview-qa-master).

---
**Next:** [INTERVIEW_QA_MASTER.md](#interview-qa-master) for structured Q&A drilling, or [MANAGER_PRESENTATION.md](#manager-presentation) for the non-technical framing of the same material.

---


# Interview Q&A Master

**Audience:** you, drilling for an interview. **Prerequisites:** [INTERVIEW_GUIDE.md](#interview-guide-every-concept-taught-from-zero) (learn the concepts first — this drills them). **Reading time:** reference document, not linear.
**Related:** [FAILURE_SCENARIOS.md](#failure-scenarios) · [DESIGN_DECISIONS.md](#design-decisions) · [PRODUCTION_ENGINEERING.md](#production-engineering)

**Scope note:** this set contains 44 questions with full depth (answer, deep explanation, follow-ups, tradeoffs, common mistakes, when another design is better) across 12 categories, rather than 250–300 shallower ones — every question here is answerable in genuine, repo-specific detail, at roughly 200–300 words each. At that depth, 250–300 questions would run past 150,000 words for this file alone, with real risk of the later ones repeating earlier ones in different words once the repo's genuinely distinct decision points are exhausted — this repository has roughly this many truly distinct engineering decisions worth a full-depth question, not more. If you want additional questions, the fastest way to get genuinely new (not padded) ones is to ask about a specific file or mechanism not yet covered here — [INTERVIEW_GUIDE.md](#interview-guide-every-concept-taught-from-zero)'s self-check list and [FAILURE_SCENARIOS.md](#failure-scenarios)'s 50 scenarios are both good sources for more angles on the same underlying material.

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
**Tradeoffs:** Raising `CONCURRENCY` without more RAM risks the exact memory problem the base64-regression bug (see [PERFORMANCE.md](#performance)) demonstrated — more jobs in flight means more simultaneous audio/LLM buffers.
**Common mistakes:** Assuming "add more instances" is always the first scaling lever — it's actually the more expensive/complex one here, given the coordination gaps it would expose.
**Better elsewhere when:** Once a real measured ceiling on `CONCURRENCY` is hit, a second instance becomes the right next step — see [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users).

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
**Tradeoffs:** Inconsistent validation coverage today is real and could confuse a new engineer who doesn't know it's deliberate — mitigated by writing it down explicitly (this document, [PRODUCTION_ENGINEERING.md](#production-engineering)) rather than leaving it as a silent surprise.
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
**Follow-ups:** "What's the actual measured trigger that would change your mind about Kafka/K8s/Redis Cluster here?" (See [PRODUCTION_ENGINEERING.md](#production-engineering)'s "what's deliberately NOT built" table and [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) — each has a named, checkable trigger, not "if we get big.")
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
**Next:** [MANAGER_PRESENTATION.md](#manager-presentation) for the non-technical framing of this same material, or back to [FAILURE_SCENARIOS.md](#failure-scenarios) for the 50-scenario reference these questions draw from.

---


# Manager Presentation

**Audience:** you, presenting this project to an Engineering Manager or non-technical stakeholder. **Prerequisites:** skim [PROJECT_OVERVIEW.md](#project-overview). **Reading time:** this IS the 30–45 minute script.
**Related:** [INTERVIEW_GUIDE.md](#interview-guide-every-concept-taught-from-zero) (if the audience gets technical) · [LEARNING_JOURNEY.md](#learning-journey) (the "lessons learned" section pulls from here)

**Format:** a literal script with speaking notes, timed. Read it once, then present from the section headers alone — the full text is there so you never freeze, not so you read verbatim.

---

## 0. Before you start (2 min prep, not part of the 30–45)

Have open: the live app (or `pnpm dev` running locally), this repo's file tree, and `docs/PRODUCTION_ENGINEERING.md`. Decide up front whether you're demoing the live product or walking through code — the script below assumes **both**, in that order (product first builds credibility, code second demonstrates depth).

---

## 1. Opening — the problem, in one breath (2 min)

> "Indian outpatient consultations average 2 to 5 minutes. In that window, the doctor is examining, diagnosing, prescribing, AND writing notes — usually by hand. The notes end up incomplete, or reconstructed from memory after the patient's left. Existing dictation tools assume American English — they fall apart on real Indian clinical speech, which mixes English, Hindi, and Hinglish in the same sentence. That's the actual, specific gap this fills."

**Speaking note:** don't say "AI medical scribe" first — say the problem first. Managers fund problems, not technologies.

## 2. Demo — the product (8–10 min)

Walk through, live if possible:
1. New session → consent gate (say: *"consent is a hard gate — no agreement, no session, and it's logged to an audit trail the database itself won't let anyone edit or delete"*).
2. Record a short test consultation (or play a pre-recorded one).
3. Stop → show the transcript appearing, then the SOAP note draft.
4. Review screen → point out autosave, the allergy-conflict warning if triggered, the follow-up date field.
5. Sign & Finalise → **pause here** and say: *"this step requires me to re-enter my password — that's not friction for its own sake, it's what makes this signature legally attributable under India's IT Act, the same reason a wet signature works — proof it was actually me, just now, not a stale login session."*
6. Show the finalized, locked note + the patient-facing plain-language summary.

**Speaking note:** narrate WHY at each step, not just WHAT — a manager remembers "there's a reason for that" more than "look, a button."

## 3. Architecture — 90 seconds, one diagram (3 min)

Show (or draw) this:

```mermaid
flowchart LR
    Doctor[Doctor's browser] --> Web[Next.js web app]
    Doctor --> API[Express API]
    API --> DB[(Postgres)]
    API --> ASR[Speech-to-text]
    API --> LLM[Gemini]
```

> "One API process does everything — serves requests AND runs background jobs. No separate worker, no Redis, no Kubernetes. That's not because I don't know those tools — it's because none of them solve a problem THIS system actually has at its current scale, and I can defend that with real numbers, not a guess."

**Speaking note:** if asked "why not Kubernetes/microservices," you now have the exact answer ready — see [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits) and [SYSTEM_DESIGN.md §2](#system-design) for the capacity math backing this up.

## 4. Production engineering — the actual differentiator (10 min)

This is the section that separates this from a tutorial project. Pick 3 of these (don't do all — 10 minutes isn't enough, and depth on 3 beats a shallow pass over 8):

- **Retry + circuit breakers:** *"If Gemini has a 2-second blip, the system retries automatically, twice, with backoff — then a circuit breaker stops hammering it if it's genuinely down, so every OTHER queued job doesn't waste time rediscovering the same outage."*
- **The durable job queue:** *"If this server restarts mid-transcription — a deploy, a crash — nothing is silently lost. The job is recorded in Postgres before any work starts, and picked back up automatically."*
- **The state machine bug:** *"Building an explicit rule for 'what statuses can a session legally move between' found a real bug: a doctor could abandon a session that was ALREADY digitally signed off — undoing a legally-binding signature with no error. That's now impossible, enforced at the code level, not just a convention."*
- **Optimistic locking:** *"Two browser tabs editing the same note used to silently overwrite each other. Now the second save gets a clear 'this changed elsewhere, reload' instead of silently losing the doctor's edits."*

**Speaking note:** for each one you pick, say the failure it prevents BEFORE the mechanism — managers care about risk avoided, not mechanism first.

## 5. Honest gaps — say them before you're asked (3 min)

> "I want to be upfront about what ISN'T here yet, because I think that's part of good engineering, not something to hide. There are no integration tests — the pure logic (state transitions, retry classification) is tested, but nothing exercises a full request against a real database yet, and that's a genuinely bigger lift I haven't rushed. It runs on one server instance — fine for the traffic it has today, not yet built for high availability. And backups are a manual script today, not automatic — appropriate for a free-tier, pre-revenue stage, with a clear, named point where that changes."

**Speaking note:** this section is not weakness — a manager who hears you name your own gaps unprompted trusts everything else you said more, not less. See [TESTING_STRATEGY.md §4](#testing-strategy) and [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits) for the full, precise list if pressed for detail.

## 6. A lesson from actually making a mistake (3 min)

> "I'll tell you about one I got wrong and fixed, because I think it's the most honest thing I can show you. The landing page had fake hospital partnerships and fabricated doctor testimonials — invented to look impressive. When I did a real review of whether this was 'production ready,' I caught it, and removed it — replaced with claims I can actually stand behind. I'm telling you this because the discipline that catches a fake stat on a landing page is the SAME discipline that catches a race condition in a job queue — it's one skill, not two."

**Speaking note:** full story in [LEARNING_JOURNEY.md](#learning-journey) — this is one of the strongest, most differentiating things you can say in the whole presentation. Most candidates don't volunteer a real mistake; volunteering one you caught YOURSELF is rarer and more credible than one someone else caught for you.

## 7. Roadmap (2 min)

> "Near-term: ICD-10 coding suggestions, and expanding beyond Hindi/Hinglish to regional languages — Tamil, Telugu, Bengali. Further out: EMR integration via FHIR, so this plugs into hospital systems instead of living standalone. None of that requires re-architecting what's here — the provider-abstraction pattern used for the AI pipeline is exactly the seam a new integration would plug into."

## 8. Close — the one sentence to leave them with (30 sec)

> "The goal wasn't to build something that looks impressive from a distance — it was to build something where every decision, including every deliberate simplification, has a reason I can defend, and a clear point where that reason stops applying. I think that's a more useful signal of how I'll actually perform on a team than a longer feature list would be."

---

## Anticipated questions and strong answers

| Likely question | Strong answer (full depth in linked doc) |
|---|---|
| "Is this actually production-ready?" | "Tier by tier, not a single yes/no — safe for one doctor today, not yet for 10,000. Here's exactly what changes in between." → [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits), [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) |
| "Why didn't you just use [some managed service]?" | Name the specific problem it solves, and whether this system has that problem yet, with a number. → [DESIGN_DECISIONS.md](#design-decisions) |
| "What would break first under real load?" | `CONCURRENCY=1` and the single instance — both deliberate, both named, both with a measurable trigger to change. → [SYSTEM_DESIGN.md §6](#system-design) |
| "What's your test coverage?" | Be precise: which specific pure-logic modules are tested, and the explicit statement that route-level integration tests are a real, named gap. → [TESTING_STRATEGY.md](#testing-strategy) |
| "How long did this take you?" | Answer honestly with your own timeline — this document doesn't fabricate one for you. See [LEARNING_JOURNEY.md](#learning-journey) for the sequence of engineering passes, if that helps structure your answer. |
| "What are you most proud of?" | Pick ONE real bug you (or this process) found and fixed — specificity beats a general "the architecture" answer every time. |

---
**Next:** [LEARNING_JOURNEY.md](#learning-journey) for the detailed timeline behind §6 and the anticipated-questions table above.

---


# Learning Journey

**Audience:** anyone wanting the real timeline, not a polished narrative. **Prerequisites:** none. **Reading time:** ~10 min.
**Related:** [FAILURE_SCENARIOS.md](#failure-scenarios) (the `[REAL]`-tagged entries) · [MANAGER_PRESENTATION.md §6](#manager-presentation)

## Timeline (engineering maturity, in order)

1. **Feature-complete MVP** — recording, transcription, SOAP generation, sign-off, patient directory. Architecture at this point: BullMQ + Redis worker (`apps/worker`), Railway deployment.
2. **Free-tier migration** — moved off Redis/BullMQ entirely to a Postgres-backed in-process job queue, moved hosting to Render (API) + Vercel (web), specifically to reach $0/month. `apps/worker` left behind, empty, uncleaned (a real, later-discovered documentation debt).
3. **Feature expansion** — follow-up reminders, allergy/prescription safety checks, basic analytics, note templates. Each new feature reused existing patterns (the same ownership-check style, the same batching style for N+1 avoidance) rather than inventing new ones per feature.
4. **A latency bug slipped in and was found** — `processTranscribe()` regressed to downloading+base64-encoding full audio instead of using a signed URL. Found by reading code against a specific question ("does this still respect the memory-bounding design"), not by a test. Fixed same session.
5. **A full production-readiness audit** — the first systematic pass asking "is this actually ready for real use," across reliability, security, performance, data consistency, observability, deployment. Produced a prioritized (Critical/High/Medium/Low) findings list — this is the pivot point from "feature-building" to "engineering-hardening" mode.
6. **The engineering-hardening pass** — this is where most of what's in [PRODUCTION_ENGINEERING.md](#production-engineering) was built: `LLMProvider` + circuit breaker, the session state machine (which found the abandon-a-signed-off-session bug), optimistic locking, transactional cascade delete, fail-fast config validation (which found the `ASR_PROVIDER=mock`-in-prod risk), structured logging + correlation IDs, health/readiness split, API versioning, rate-limit fixes (which found the IPv6 bypass via its own test), and — for the first time — a real test suite in `apps/api`.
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
- Not claiming the failures listed above and in [FAILURE_SCENARIOS.md](#failure-scenarios) represent incidents that harmed real users — the real ones found (the base64 regression, the state-machine gap, the mock-provider risk, the IPv6 vector, the fabricated content) were all caught **before** causing real-world harm, during deliberate review passes. That's the intended reading: rigor applied proactively, not an incident postmortem.

---
**Next:** [FUTURE_SCALING.md](#future-scaling-1-user-1000000-users) for where this goes from here.

---


# Future Scaling: 1 User → 1,000,000 Users

**Audience:** engineers, interviewers. **Prerequisites:** [SYSTEM_DESIGN.md](#system-design). **Reading time:** ~15 min.
**Related:** [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits) · [PRODUCTION_ENGINEERING.md](#production-engineering)

**Ground rule carried through every tier below:** no Kubernetes, no Kafka, no Redis Cluster, no multi-region — until a tier's own numbers actually demand it, and each is named explicitly, not assumed.

| Users (doctors) | Sessions/day (~25/doctor) | What breaks first | What changes | What does NOT change |
|---|---|---|---|---|
| **1** | ~25 | Nothing — this is today | Nothing | Everything |
| **10** | ~250 | Nothing yet — `CONCURRENCY=1` still drains a queue this size within seconds | Maybe raise `CONCURRENCY` to 2–3 if job latency is noticeable | Single instance, in-memory cache/breaker/limiter (still correct for one process) |
| **100** | ~2,500 | Job queue depth starts to matter; single Render instance is a single point of failure worth worrying about | Move to a paid Render tier (no cold starts, more RAM); raise `CONCURRENCY` further; start real uptime monitoring | Still Postgres-backed queue — no measured throughput ceiling hit yet |
| **1,000** | ~25,000 | Single instance becomes a real availability risk; in-memory rate limiter/cache/breaker no longer coordinate across... wait, still one instance at this tier if vertically scaled — but plan the next tier now | Add a **second instance** (the queue's compare-and-swap claim already supports this safely); move rate limiter + cache to Redis (a single Redis, not a cluster); move circuit-breaker state to the same Redis | The core resilience *patterns* (retry, breaker, state machine) — only their *storage* becomes shared |
| **10,000** | ~250,000 | Postgres claim/settle contention becomes measurable; a single ASR/LLM vendor's rate limits become a real ceiling | Consider a managed queue (SQS) IF Postgres claim throughput is the measured bottleneck (not before); add a second LLM/ASR provider with fallback (the `LLMProvider`/`ASRProvider` abstractions already support this — write a second class); horizontal autoscaling of the API instance | Still single-region (no user complaint about latency crossing regions yet) |
| **100,000** | ~2,500,000 | Single-region latency for geographically distant users; DB read load on a single Postgres primary | Read replicas; CDN in front of static assets/audio delivery; multi-region ONLY if user geography actually demands it (not by default) | The application-layer patterns (state machine, optimistic locking, provider abstractions) — these don't change, only their infrastructure backing does |
| **1,000,000** | ~25,000,000 | This is now enterprise scale — everything in [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits)'s "Enterprise production" column applies | Full multi-region, managed broker, distributed tracing/APM, dedicated on-call, likely a rewrite of some data-access patterns for read/write splitting | The *engineering judgment* demonstrated throughout this codebase — knowing what problem each piece of infrastructure solves — is the actual skill that scales, not any specific line of code |

## The pattern across every tier

Notice what's in the "does NOT change" column at every tier: the actual **correctness patterns** — the state machine, optimistic locking, transient/permanent error classification, provider abstractions — remain correct and unchanged all the way to 1,000,000 users. What changes, tier by tier, is purely **where shared state lives** (in-process → single Redis → distributed) and **how many instances run**. This is exactly the intended design property from [DESIGN_DECISIONS.md](#design-decisions): build correctness once, scale the infrastructure underneath it later, without rewriting the logic on top.

---
**Next:** [MVP_VS_PRODUCTION.md](#mvp-vs-production-where-this-repository-sits) for the dimension-by-dimension comparison this table summarizes.

---


# Glossary

**Purpose:** every term used across this documentation set, defined the way it's actually used in *this* codebase — not a generic dictionary. When another doc says "see GLOSSARY," it means the term has a precise, repo-specific meaning worth pinning down once instead of re-explaining everywhere.

---

## Domain terms (medical/product)

| Term | Meaning in this repo |
|---|---|
| **Session** | One recorded doctor–patient consultation. The `sessions` table row; the unit almost everything else (transcript, note, prescriptions, summary) hangs off. Has a `status` governed by the [session state machine](../packages/shared/src/sessionStateMachine.ts). |
| **SOAP note** | Subjective/Objective/Assessment/Plan — the standard clinical note structure. Generated by the LLM from the transcript (`SOAP_TOOL` in `packages/shared/src/llm/tools.ts`), stored in `clinical_notes`. |
| **Sign-off** | The doctor digitally finalizing a note (`POST /sessions/:id/signoff`). Requires step-up re-authentication (a fresh password/OTP proof), recorded as an attestation (IT Act 2000 §5) — see [SECURITY.md](#security). Once signed, a session's status is `final` and immutable. |
| **DPDP** | India's Digital Personal Data Protection Act, 2023 — the compliance target for consent, storage, and erasure. "DPDP-ready" (used deliberately instead of "DPDP compliant" — see [DESIGN_DECISIONS.md](#design-decisions)) means designed around its principles, not third-party certified. |
| **Consent gate** | The hard rule that no session can be created without `consent.agreed === true` (`POST /sessions`). Logged immutably to `consent_log` (append-only via a DB trigger, [migration 0009](../supabase/migrations/0009_consent_log.sql)). |
| **Visit summary** | The plain-language, patient-facing version of the finalized note (`visit_summaries` table), generated after sign-off. |
| **Follow-up reminder** | A doctor-set date (`clinical_notes.follow_up_date`, [migration 0016](../supabase/migrations/0016_reminders_and_templates.sql)) surfaced via `GET /api/reminders` on the Sessions page — computed live, not pushed. |

## Architecture & pattern terms

| Term | Meaning in this repo | Defined in |
|---|---|---|
| **Provider abstraction** | An interface + swappable implementation pattern used repeatedly: `ASRProvider`, `LLMProvider`, `StorageProvider`, `CacheProvider`, `QueueProvider`, `NotificationProvider`. Each has exactly one production-relevant implementation today; the interface is the seam a second implementation (a different vendor, Redis, S3) would plug into. | [DESIGN_DECISIONS.md](#design-decisions) |
| **Circuit breaker** | A closed/open/half-open state machine that stops calling a failing dependency after N consecutive failures, failing fast instead of retrying blindly. `packages/shared/src/resilience/circuitBreaker.ts`. | [SYSTEM_DESIGN.md](#system-design), [FAILURE_SCENARIOS.md](#failure-scenarios) |
| **Transient vs. permanent error** | The classification every provider abstraction uses: transient = safe to retry (timeout, 5xx, rate limit); permanent = retrying won't help (bad auth, malformed input) — retry immediately stops. `ASRTransientError`/`ASRPermanentError`, `LLMTransientError`/`LLMPermanentError`. | [PRODUCTION_ENGINEERING.md](#production-engineering) |
| **Job / job queue** | The durable, Postgres-backed background task system (`processing_jobs` table, `apps/api/src/lib/jobs.ts`) that runs transcription, note generation, and summary generation asynchronously, with retry/backoff and crash recovery. | [ARCHITECTURE.md](#architecture) |
| **Correlation ID** | A UUID attached to every request (and propagated to its logs) via `AsyncLocalStorage`, so one request's log lines are all findable by one ID. `apps/api/src/lib/logger.ts`. | [OPERATIONS.md](#operations) |
| **Optimistic locking** | Conditioning a write on the row's last-seen version (`clinical_notes.updated_at`) rather than acquiring a lock — a mismatch means "someone else wrote first," surfaced as `409 Conflict`. | [FAILURE_SCENARIOS.md](#failure-scenarios) |
| **State machine (session)** | The explicit, enforced table of legal `sessions.status` transitions (`packages/shared/src/sessionStateMachine.ts`) — replaces what used to be unchecked string literals scattered across the codebase. | [ARCHITECTURE.md](#architecture), [DESIGN_DECISIONS.md](#design-decisions) |
| **RLS (Row Level Security)** | Postgres/Supabase policies restricting which rows a role can see. Enabled on every table as defense-in-depth even though the API's service-role key bypasses it — see [SECURITY.md](#security). |
| **Fail-fast (startup)** | Validating all required configuration at process boot and `process.exit(1)`-ing on invalid config, instead of starting "successfully" and failing on the first real request. `apps/api/src/lib/config.ts`. |

## Infrastructure terms

| Term | Meaning in this repo |
|---|---|
| **Render** | Hosts `apps/api` (Express server) — free tier, single instance, `render.yaml`. Sleeps after 15 min of inactivity (cold start on next request). |
| **Vercel** | Hosts `apps/web` (Next.js). |
| **Supabase** | Postgres database + Auth (GoTrue) + Storage (S3-compatible object storage), all on the free tier. |
| **PostgREST** | The auto-generated REST API Supabase exposes over Postgres — what `supabase-js` and the raw `fetch()` calls in `scripts/*.mjs` talk to. |
| **Service-role key** | A Supabase credential that bypasses RLS entirely. The API uses it for everything, which is why every route must enforce doctor-ownership in application code (see [SECURITY.md](#security)). |
| **JWKS** | JSON Web Key Set — the public-key endpoint Supabase Auth exposes, used for local (no-network-call) JWT verification (`apps/api/src/lib/authToken.ts`). |

## Testing terms

| Term | Meaning in this repo |
|---|---|
| **Unit test (this repo's usage)** | A test of a pure function or class with no I/O — `circuitBreaker.test.ts`, `sessionStateMachine.test.ts`, `LLMProvider.test.ts` (with a scripted fake provider), `config.test.ts`. All in `vitest`. |
| **Integration test** | **Not present in this repo** — testing a real HTTP route against a real or double database. Called out explicitly as a gap in [TESTING_STRATEGY.md](#testing-strategy), not silently omitted. |
| **Fake timers vs. real timers** | A concrete lesson from this repo's own test-writing (`LLMProvider.test.ts`): `vi.useFakeTimers()` interacting with `Promise.race` produced flaky "unhandled rejection" warnings; the fix was making retry/backoff/timeout configurable per-instance so tests use real timers with millisecond delays instead. |

---

*Every other document links back here for term definitions rather than re-explaining. See [MASTER_INDEX.md](./MASTER_INDEX.md) for the full documentation map.*

---
