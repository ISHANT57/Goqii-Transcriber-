# System Design

**Audience:** system-design interview prep, engineers wanting the "if I designed this from scratch" view. **Prerequisites:** [ARCHITECTURE.md](./ARCHITECTURE.md). **Reading time:** ~20 min.
**Related:** [ARCHITECTURE.md](./ARCHITECTURE.md) (lifecycle diagrams — read first, this doc doesn't repeat them) · [FUTURE_SCALING.md](./FUTURE_SCALING.md) (the 1 → 1M user walkthrough this doc's §7 only summarizes) · [INTERVIEW_GUIDE.md](./INTERVIEW_GUIDE.md)

This document answers the system-design-interview framing directly: requirements → capacity estimate → API → data model → component diagram → bottlenecks → scaling. If you were asked "design a clinical transcription tool" in an interview, this is the walkthrough.

---

## 1. Requirements (functional + non-functional, ranked)

**Functional (must-have):** record audio → transcribe (multi-language) → generate structured note → doctor edits → doctor signs off → patient gets a summary.

**Non-functional, ranked by what actually drives the design:**
1. **Never silently lose a consultation.** (Drives: chunked recording + IndexedDB, durable job queue.)
2. **Never let one doctor see another's data.** (Drives: ownership checks + RLS.)
3. **A finalized note is legally attributable and immutable.** (Drives: step-up re-auth, append-only consent log, state-machine terminal states.)
4. **Handle transient AI-provider failures without human intervention.** (Drives: retry/backoff/circuit-breaker at two layers.)
5. **Run for $0/month at current scale.** (Drives: nearly every "why not Redis/Kafka/K8s" decision — see [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md).)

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
| Note-generation latency (measured, real) | median ~19s | see [PERFORMANCE.md](./PERFORMANCE.md) |
| Current real data volume (this deployment) | 17 sessions total | measured during the production-readiness audit — i.e., this is dev/test scale, not production traffic |

**What this estimate tells you:** at even 50 doctors × 30 sessions/day, that's ~1,500 sessions/day, ~1,500 × 2.5 = 3,750 LLM calls/day — nowhere near a scale that needs anything beyond what's built. The free-tier architecture isn't under-engineered for the load it actually has; see [FUTURE_SCALING.md](./FUTURE_SCALING.md) for exactly where it *would* start to strain.

## 3. API design

Full endpoint list (base path `/api` and `/api/v1`, both currently equivalent — see [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) on versioning):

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

Every caller depends on the interface (top box), never the concrete class directly (bottom box) — this is what makes each one swappable without touching the caller. See [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) for why each interface exists and what it would take to add a second implementation.

## 6. Bottleneck analysis (where would this actually break first?)

| Bottleneck | Where | Symptom at scale | Fix (see FUTURE_SCALING.md for detail) |
|---|---|---|---|
| `CONCURRENCY = 1` | `jobs.ts` | Job backlog grows if arrival rate > 1 job's processing time | Raise `CONCURRENCY` (still one process, more parallel `claimNext()` slots) before adding a second instance |
| Single Render instance | `render.yaml` | Cold starts after idle; one instance = one outage domain | Paid tier, then horizontal scale — but job queue's compare-and-swap claim already supports multiple instances safely, unlike naive in-memory queues |
| In-memory rate limiter / cache / circuit breaker | `rateLimit.ts`, `CacheProvider`, `circuitBreaker.ts` | Each additional instance has its own state — not incorrect, just less effective (redundant recompute, independently-discovered outages) | Shared Redis-backed store once >1 instance |
| `multer.memoryStorage()` | `sessions.ts` chunk upload | Each concurrent upload holds up to 10MB in process RAM | Stream to disk/storage directly, or cap concurrent uploads, before RAM becomes the limit |
| Gemini/ASR provider's own rate limits | External | 429s trigger the transient-retry path, then circuit breaker | Provider-level fallback (a second `LLMProvider` implementation), not infrastructure |

## 7. Scaling discussion (summary — full walkthrough in FUTURE_SCALING.md)

The honest answer to "how does this scale" is: **this system's current bottlenecks are almost all single-process assumptions, not fundamentally wrong architecture.** The durable-queue's claim/settle pattern, the state machine, the provider abstractions, and the RLS-based authorization all continue to work correctly with more than one instance — they just don't yet *coordinate* across instances (shared cache, shared rate-limit budget, shared circuit-breaker state). That coordination gap is exactly the list in §6, and exactly what [FUTURE_SCALING.md](./FUTURE_SCALING.md) walks through tier by tier, from 1 user to 1,000,000.

---
**Next:** [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) for why each abstraction/pattern was chosen over the alternatives, or [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) for the implementation-level detail.
