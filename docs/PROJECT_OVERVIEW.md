# Project Overview

**Audience:** anyone, first document to read. **Prerequisites:** none. **Reading time:** ~12 min.
**Related:** [ARCHITECTURE.md](./ARCHITECTURE.md) (how it's built) · [GLOSSARY.md](./GLOSSARY.md) (terms) · [MASTER_INDEX.md](./MASTER_INDEX.md)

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

Every arrow above is a real, traceable code path — see [ARCHITECTURE.md §Recording lifecycle / Queue lifecycle](./ARCHITECTURE.md) for the exact files and functions.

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
| Reliability | Transcription/note generation survives a transient provider failure without manual intervention | ✅ retry + backoff + circuit breaker at both the provider and job-queue layer ([PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md)) |
| Durability | A crashed/restarted API process must not silently lose queued work | ✅ Postgres-backed durable queue, orphan recovery, stuck-job reaper |
| Security | No cross-doctor data leakage | ✅ ownership checks in every route + RLS defense-in-depth ([SECURITY.md](./SECURITY.md)) |
| Compliance | Consent auditable and immutable | ✅ append-only `consent_log` (DB trigger) |
| Availability | — | ⚠️ single Render instance, cold starts after 15 min idle — **not** production-scale HA (see [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md)) |
| Observability | Trace one request/session across logs | ✅ correlation IDs + structured JSON logs (added this pass) |
| Test coverage | Business-critical logic is tested | ⚠️ pure-logic unit tests exist (state machine, circuit breaker, retry classification); **no route-level integration tests** — honest gap, see [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) |

## 6. Technology stack

| Layer | Choice | Why (one line — full reasoning in [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md)) |
|---|---|---|
| Frontend | Next.js 15 (App Router), Tailwind, Radix primitives | SSR + client islands where needed; PWA via `serwist` |
| Backend | Express (Node 22), TypeScript | Simple, one process, easy to reason about for this scale |
| Database | Supabase Postgres | Free tier, RLS, Storage, Auth all bundled — no separate services to run |
| Auth | Supabase Auth (GoTrue), verified locally via JWKS | Removes a network round-trip per request |
| AI — ASR | Pluggable (`ASR_PROVIDER` env var): mock, AssemblyAI, Sarvam, Deepgram, Google Chirp, FasterWhisper, GOQii Vertex | Indian-language accuracy is the differentiator; must be swappable to bake off vendors |
| AI — LLM | Google Gemini 2.5 Flash, forced function-calling | Structured output (not free text) validated server-side with zod |
| Job queue | Postgres table (`processing_jobs`), no Redis | Free-tier appropriate; see [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) |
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

> **Documentation debt note:** the top-level `README.md` still describes an *earlier* architecture (`apps/worker`, BullMQ, Redis, Railway deployment). That migration happened (commit `30a4a9a "feat: migrate backend to in-process async tasks for Render free tier (no Redis/Worker)"`) but the README was never updated. `apps/worker/` is now an empty directory. **This documentation set (`docs/`) reflects verified current code, not the stale README.** Treat any conflict between `README.md` and `docs/` as: `docs/` wins. (Tracked as a fix — see [OPERATIONS.md](./OPERATIONS.md).)

## 8. Architecture overview (one paragraph — full detail in ARCHITECTURE.md)

A doctor's browser talks to two independent deployments: the Next.js web app (Vercel) and the Express API (Render). The API is a **single process** that both serves HTTP requests and runs a background job loop in the same event loop — there is no separate worker process. Audio is chunked client-side, uploaded to Supabase Storage, assembled server-side, and handed to a swappable ASR provider; the resulting transcript goes through a two-call Gemini pipeline (SOAP note, then prescription extraction) behind a retry/circuit-breaker-wrapped `LLMProvider`. Every session's lifecycle is governed by an explicit, enforced state machine. See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full request/recording/queue/storage/AI/data/error/recovery lifecycles.

## 9. Current capabilities vs. known limitations

**Capable of, today:**
- End-to-end consultation capture → structured note → sign-off → patient summary, for one doctor at a time, at real (if modest) scale.
- Surviving individual failures gracefully: a dropped connection mid-recording, a transient ASR/LLM outage, a process restart mid-job.
- Demonstrating (see [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md)) the *engineering patterns* production systems use, implemented with free-tier-appropriate tools.

**Known limitations (see [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) and [FUTURE_SCALING.md](./FUTURE_SCALING.md) for the full evolution path):**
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
**Next:** [ARCHITECTURE.md](./ARCHITECTURE.md) — how all of this is actually built.
