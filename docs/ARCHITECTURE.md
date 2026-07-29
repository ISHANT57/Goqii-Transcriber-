# Architecture

**Audience:** engineers joining the project, reviewers. **Prerequisites:** [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md). **Reading time:** ~25 min.
**Related:** [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md) (diagrams-first companion) · [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) (why each piece is built this way) · [GLOSSARY.md](./GLOSSARY.md)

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

**The one fact that explains most of this system's design tradeoffs:** there is no separate worker process. `apps/api` is a single Node process that serves HTTP requests *and* runs the durable job queue's drain loop, in the same event loop. This is why `CONCURRENCY = 1` in the job runner (bounding memory on one small instance), why the job queue is Postgres-backed instead of Redis-backed (no second service to run), and why several resilience patterns (circuit breakers, in-memory cache) correctly assume "exactly one process" rather than needing distributed coordination. See [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) for the full reasoning.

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
| `supabase/migrations` | The entire schema, in order, 0001→0018 | Never edit an applied migration — add a new one (see [OPERATIONS.md](./OPERATIONS.md)) |
| `scripts/` | Operational tooling that isn't part of the running app | `preflight.mjs` (env/connectivity check), `backup.mjs` (manual DB export) |

## 4. Dependency graph (what depends on what, and why it matters)

```mermaid
flowchart LR
    web["apps/web"] --> shared["packages/shared"]
    api["apps/api"] --> shared
    web -. "HTTP only\n(no direct import)" .-> api
```

**Why this matters:** `apps/web` and `apps/api` never import each other's code — they only share `packages/shared`. This is what makes the `/api/v1` versioning seam meaningful (§8 in [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md)): the API can evolve independently of the web app as long as the HTTP contract holds, because there's no hidden compile-time coupling.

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

**Key property:** if `loadConfig()` fails, the process **never reaches `app.listen()`** — Render's health check has nothing to report on, so the deploy visibly fails instead of silently starting broken. See [PRODUCTION_ENGINEERING.md §6](./PRODUCTION_ENGINEERING.md) and [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) for what this specifically prevents.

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

Full reasoning: [PRODUCTION_ENGINEERING.md §2](./PRODUCTION_ENGINEERING.md).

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

All storage access goes through `StorageProvider` (`packages/shared/src/storage/StorageProvider.ts`), implemented by `SupabaseStorageProvider` — see [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) for why this abstraction exists despite having only one implementation.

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

Full error-classification table (transient vs. permanent, per provider) is in [PRODUCTION_ENGINEERING.md §1](./PRODUCTION_ENGINEERING.md).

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

Each migration is additive (`ADD COLUMN`, `CREATE TABLE`) — none rewrite prior data, which is why they're safe to re-run in order on a fresh project. See [OPERATIONS.md](./OPERATIONS.md) for the actual deploy procedure.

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
**Next:** [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md) for the diagram-first companion view, or [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) for why each of these mechanisms exists.
