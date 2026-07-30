# Gooqi Health Transcriber

Clinical AI tool that records doctor–patient consultations, transcribes them with
speaker labels (Indian English / Hindi / Hinglish), and generates structured SOAP
notes + prescriptions for doctor review and sign-off. See `PRD.md` for the full spec,
and **`docs/`** for the complete engineering knowledge base (architecture, production
engineering, security, failure scenarios, interview prep — see `docs/MASTER_INDEX.md`).

## Monorepo layout

```
apps/
  web/      Next.js 15 (App Router) — auth, recording, review, sign-off, history, analytics
  api/      Express REST API — sessions, chunked upload, in-process durable job queue,
            ASR + LLM pipeline, all background processing (no separate worker process)
  worker/   Empty — legacy from an earlier BullMQ/Redis architecture, migrated away
            from (see docs/OPERATIONS.md §8). Do not add code here.
packages/
  shared/   @gooqi/shared — ASR/LLM provider abstractions, resilience primitives
            (circuit breaker, retry/backoff), cache/storage/queue/notification
            interfaces, Zod schemas, DB types
supabase/   SQL migrations (0001–0018), RLS, storage bucket, ALL_MIGRATIONS.sql
scripts/    preflight.mjs (env/connectivity check), backup.mjs (manual DB export)
docs/       Complete engineering documentation — start at docs/MASTER_INDEX.md
```

## Prerequisites

- Node ≥ 20, pnpm
- A Supabase project (free tier is fine) — provides Postgres, Auth, and Storage
- A Gemini API key (for note generation)

No Redis, no separate worker/job-runner process required — the durable job queue is
Postgres-backed and runs in-process inside `apps/api` (see `docs/ARCHITECTURE.md §8`).

## 1. Install

```bash
pnpm install
```

## 2. Configure environment

Copy `.env.example` → `.env` and fill in the required variables.

| Var | Needed by | Notes / Values |
|-----|-----------|----------------|
| `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_URL` | All | The URL of your Supabase project. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Web | Supabase anon key (safe for browser access). |
| `SUPABASE_SERVICE_ROLE_KEY` | API | Supabase service role key (keep secret, bypasses RLS). |
| `SUPABASE_JWT_SECRET` | API | Only needed for legacy HS256 Supabase projects; asymmetric (ES256/RS256, current default) projects verify locally via JWKS with no secret. |
| `GEMINI_API_KEY` | API | Google Gemini key required for SOAP/prescription/summary generation. |
| `ASR_PROVIDER` | API | Speech-to-text provider: `mock` for local dev; `sarvam_batch`, `deepgram`, `assemblyai`, `google_chirp`, or `faster_whisper` for real transcription. **Never leave this as `mock` in a real deployment — see `docs/PRODUCTION_ENGINEERING.md §8`.** |
| `SARVAM_API_KEY` / `DEEPGRAM_API_KEY` / `ASSEMBLYAI_API_KEY` / `FASTER_WHISPER_URL` | API | Whichever provider `ASR_PROVIDER` selects. |
| `API_PORT` / `WEB_ORIGIN` / `NEXT_PUBLIC_API_URL` | — | Network configuration. Defaults: `4000` / `http://localhost:3000` / `http://localhost:4000`. |

`apps/web/.env.local` holds the `NEXT_PUBLIC_*` variables for the browser build.

## 3. Apply the database schema

**Option A — SQL Editor (Easiest)**
1. Open your Supabase Dashboard → SQL Editor.
2. Copy the entire contents of `supabase/ALL_MIGRATIONS.sql`, paste, and run. This creates every table, RLS policy, the append-only consent trigger, the transactional delete functions, and the private `session-audio` storage bucket.

**Option B — Supabase CLI**
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

*Ensure Email OTP sign-in is enabled (Authentication → Providers → Email → "Email OTP" / magic link).*

## 4. Run the application

```bash
pnpm preflight   # verify env vars + Supabase/Gemini connectivity (optional but recommended)
pnpm dev         # runs apps/web + apps/api concurrently under Turborepo
```

Or individually:
```bash
pnpm --filter @gooqi/web dev   # Frontend (:3000)
pnpm --filter @gooqi/api dev   # API + in-process job queue (:4000)
```

## 5. End-to-end testing

1. Set `ASR_PROVIDER=mock`, start `pnpm dev`.
2. Sign in (email OTP), click **New Session**, enter patient details, tick consent, **Start**.
3. Record a short consultation, **Stop** — audio uploads and finalizes, transcription begins automatically.
4. The `mock` provider returns a deterministic transcript immediately; the SOAP note and prescriptions generate via Gemini, and the session moves to **Draft**.
5. To test with real transcription, set `ASR_PROVIDER` to a real provider and its API key.

## Security & compliance

- **Attributable sign-off (IT Act 2000 §5)** — finalising a note requires a fresh
  step-up re-authentication (password re-entry or emailed code); the API verifies
  the proof and records `signoff_method` / IP / user-agent.
- **Consent** — hard gate, shown in EN/HI, written to an append-only `consent_log`
  (DB-trigger-enforced — not even the service-role key can edit it).
- **Docs**: `docs/legal/DPA_TEMPLATE.md`, `docs/compliance/DPDP_CHECKLIST.md`, and
  `docs/SECURITY.md` (the full engineering-level security writeup).

## Testing

```bash
pnpm test    # vitest across packages.shared and apps/api
```

`packages/shared` covers WER metrics, sign-off validation, Zod schemas, the circuit
breaker, the session state machine, and the LLM provider's retry/backoff/timeout
logic. `apps/api` covers config validation and rate-limiter security logic. **No
route-level integration tests exist yet** — see `docs/TESTING_STRATEGY.md` for the
full, honest breakdown of what's tested and what isn't.

CI (`.github/workflows/ci.yml`) runs lint → typecheck → test → build on every PR.

## Architecture notes

- **ASR is swappable** behind `ASRProvider` (`packages/shared/src/asr`) — switch
  providers via the `ASR_PROVIDER` env var only, no code change.
- **LLM calls are swappable** behind `LLMProvider` (`packages/shared/src/llm`) —
  currently `GeminiLLMProvider`; both ASR and LLM providers get automatic
  retry/backoff/timeout/circuit-breaking from their abstract base class.
- **Note generation** is a two-call Google Gemini function-calling flow, validated
  server-side with Zod before any DB write, with a one-shot retry on validation
  failure. Model: `gemini-2.5-flash`.
- **Crash-safe recording**: 30s `MediaRecorder` chunks written to IndexedDB before
  upload, with retry/backoff, a resume banner on reload, WakeLock, and
  background-flush on tab hide.
- **The job queue is durable and Postgres-backed** (`processing_jobs` table) — not
  Redis/BullMQ. It survives process restarts, retries transient failures with
  backoff, and recovers both crashed-process orphans and hung-but-alive jobs.
- **Consent is a hard gate**: no consent → no session; every consent is written to
  the append-only `consent_log`.

Full detail on all of the above, including *why* each decision was made and its
tradeoffs: **`docs/ARCHITECTURE.md`**, **`docs/PRODUCTION_ENGINEERING.md`**,
**`docs/DESIGN_DECISIONS.md`**.

## Deployment (Render + Vercel + Supabase)

- **`apps/api`** deploys to Render (`render.yaml` — free tier, single instance) as
  one service, no separate worker, no Redis add-on needed.
- **`apps/web`** deploys to Vercel; set the `NEXT_PUBLIC_*` vars + `NEXT_PUBLIC_API_URL`.
- Database/Auth/Storage: Supabase (free tier).
- **Manual backup**: `pnpm backup` (`scripts/backup.mjs`) exports the clinically
  significant tables to JSON; `.github/workflows/backup.yml` runs it on-demand once
  `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` are added as repo secrets.
- For DPDP compliance, use a self-hosted ASR provider (`faster_whisper`) as the
  DPA-free fallback, or a vendor with a signed DPA.

See **`docs/OPERATIONS.md`** for the full deployment topology, runbooks, and known
operational gaps.
