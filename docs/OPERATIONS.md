# Operations

**Audience:** whoever runs this in production (today: the solo maintainer). **Prerequisites:** [ARCHITECTURE.md](./ARCHITECTURE.md). **Reading time:** ~15 min.
**Related:** [PRODUCTION_ENGINEERING.md §11 backup](./PRODUCTION_ENGINEERING.md) · [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) (what these runbooks respond to)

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

Checks: required env vars present, Supabase reachable (and schema applied — hits `/rest/v1/doctors`), Gemini key valid. **Note:** as of this documentation pass, `scripts/preflight.mjs` was corrected to remove a stale `REDIS_URL` check that would have falsely failed a correctly-configured deployment (Redis was removed from the architecture; the check wasn't updated at the time) — see [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md).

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
| Describes a removed `apps/worker` + BullMQ + Redis + Railway architecture | `README.md` | **Not yet fixed** — flagged here and in [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md); `docs/` is the accurate source until this is corrected |
| `REDIS_URL` referenced as required | `scripts/preflight.mjs`, `.env.example` | **Fixed** during this pass |
| Fabricated hospital partnerships, fake testimonials, false ISO 27001 claim | `apps/web/src/app/page.tsx` | **Fixed** during this pass — see [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) |

## 9. Operational cost, today

**$0/month** — every service used is on its free tier (Render, Vercel, Supabase, GitHub Actions). The one paid cost is per-call: Gemini and whichever ASR vendor is configured (both pay-per-use, not subscriptions). See [FUTURE_SCALING.md](./FUTURE_SCALING.md) for when this stops being sufficient and what the next cost tier looks like.

---
**Next:** [TESTING_STRATEGY.md](./TESTING_STRATEGY.md), or [FUTURE_SCALING.md](./FUTURE_SCALING.md) for the growth path.
