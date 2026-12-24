<div align="center">

# Gooqi Health Transcriber

**Records doctor–patient consultations and turns them into a draft SOAP note, prescriptions and a plain-language visit summary for the doctor to review and sign off.**

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)
![Express](https://img.shields.io/badge/Express-API-000000?logo=express&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?logo=supabase&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-note%20drafting-4285F4?logo=googlegemini&logoColor=white)
![Android](https://img.shields.io/badge/Android-Expo%20shell-3DDC84?logo=android&logoColor=white)

[Live demo](https://goqii-transcriber-web.vercel.app/) ·
[Screenshots](#screenshots) ·
[Features](#features) ·
[How it works](#how-it-works) ·
[Getting started](#getting-started) ·
[Project structure](#project-structure)

<img src="docs/screenshots/review.png" alt="Review screen: transcript on the left, the drafted SOAP note on the right, and an allergy warning" width="100%" />

</div>

> **About the screenshots.** They show the real web app running against **scripted sample data**: a fictional clinic, doctor and patients, with a made-up Hinglish transcript and note. Nothing is a real patient, and the notes were not produced by a live speech or language model. The "Live demo" link is the real deployment.

## Overview

A doctor records the consultation in the browser after the patient gives consent. The audio is uploaded in chunks while recording. Once recording stops, a background job transcribes it with speaker labels and uses Google Gemini to draft a structured SOAP note, prescriptions and vitals. Transcription runs after the recording ends, not live. The doctor edits the draft and signs it off, which triggers a patient-facing visit summary. It is aimed at Indian clinics: the consent text is in English and Hindi, and the UI says Hindi, Hinglish and English consultations all work.

Built during a Software Developer internship at GOQii. The PRD and the initial monorepo were committed by [Janu-Chaudhary](https://github.com/Janu-Chaudhary).

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/landing.png"><img src="docs/screenshots/landing.png" alt="Landing page" width="100%" /></a>
      <br/><b>Landing page</b><br/>
      Consent-first, built for Indian clinics, with English, Hindi and Hinglish consultations.
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/sessions.png"><img src="docs/screenshots/sessions.png" alt="Sessions list with follow-up reminders" width="100%" /></a>
      <br/><b>Sessions</b><br/>
      Every consultation with its status (draft, final, transcribing, failed), plus follow-ups that are due or overdue.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/review-prescriptions.png"><img src="docs/screenshots/review-prescriptions.png" alt="Prescriptions tab with an allergy warning" width="100%" /></a>
      <br/><b>Review and prescriptions</b><br/>
      The doctor edits the draft transcript, SOAP note and prescriptions. Dose, frequency and allergy-conflict warnings are advisory and never block.
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/signed-note.png"><img src="docs/screenshots/signed-note.png" alt="Signed-off note with the patient visit summary" width="100%" /></a>
      <br/><b>Signed-off note and visit summary</b><br/>
      After sign-off the app generates a plain-language summary the patient can read, which the doctor can edit or regenerate.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/patients.png"><img src="docs/screenshots/patients.png" alt="Patients directory" width="100%" /></a>
      <br/><b>Patients</b><br/>
      A directory with visit counts and last visit.
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/patient-profile.png"><img src="docs/screenshots/patient-profile.png" alt="Patient profile with vitals and consultation history" width="100%" /></a>
      <br/><b>Patient profile</b><br/>
      Latest vitals (manual or extracted from a consultation) and the history of consultation documents.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/analytics.png"><img src="docs/screenshots/analytics.png" alt="Practice analytics" width="100%" /></a>
      <br/><b>Analytics</b><br/>
      Visits per week, common diagnoses and the most prescribed drugs for the signed-in doctor.
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" alt="Mobile layout" width="100%" /></a>
      <br/><b>Mobile</b><br/>
      Responsive, installable as a PWA, with an experimental Android shell for background recording.
    </td>
  </tr>
</table>

## Features

- **Consent gate:** no consent, no session. Consent is shown in English or Hindi and written to an append-only `consent_log`, which a DB trigger protects from edits.
- **Crash-safe recording:** 30-second `MediaRecorder` chunks are stored in IndexedDB before upload, with retry/backoff, a resume banner after a reload, and WakeLock.
- **Swappable speech-to-text:** pick a provider with `ASR_PROVIDER`: `mock`, `sarvam`, `sarvam_batch`, `deepgram`, `assemblyai`, `google_chirp`, `faster_whisper` or `goqii_vertex`.
- **AI note drafting:** Gemini (`gemini-2.5-flash`) function calls produce the SOAP note, prescriptions and vitals. Each output is validated with Zod before it is saved, with one retry on validation failure. If the prescription or vitals step fails, it can be retried on its own.
- **Review and sign-off:** editable draft with dose, frequency and allergy-conflict warnings. Sign-off needs a fresh re-authentication, and the API records the method, IP and user agent.
- **Visit summary:** after sign-off, a plain-English summary for the patient is generated from the final note.
- **Patients:** patient records, session history, vitals over time, and follow-up reminders based on the note's follow-up date.
- **Note templates and an analytics page** for the signed-in doctor.
- **Account security:** email OTP or password login, optional TOTP two-factor, Supabase row-level security, and an immutable audit log for deletions.
- **PWA:** installable web app with a service worker (Serwist).
- **Android shell (experimental):** `mobile/` is an Expo/React Native app. It wraps the web app in a WebView and records audio natively with a foreground service, so recording keeps going when the screen is locked. See [`mobile/README.md`](mobile/README.md). It notes that a server-side change for its M4A audio still has to be made or checked.

## Tech stack

| Layer | Tools |
|---|---|
| Web | Next.js 15 (App Router), React 19, Tailwind CSS, Radix UI, Serwist (PWA) |
| API | Node.js, Express, Zod, Helmet, express-rate-limit / Upstash Ratelimit, Sentry (optional) |
| AI | Google Gemini via `@google/genai`; ASR providers listed above |
| Data | Supabase (Postgres, Auth, Storage), SQL migrations with RLS |
| Mobile | Expo / React Native, a small Kotlin native module |
| Tooling | pnpm workspaces, Turborepo, Vitest, Supertest, Playwright, GitHub Actions |

## How it works

```mermaid
flowchart LR
  A[Browser: consent + record] -->|30s chunks| B[Express API]
  B --> S[(Supabase Storage)]
  B -->|enqueue| Q[(processing_jobs table)]
  Q --> W[Job runner]
  W -->|transcribe| ASR[ASR provider]
  W -->|SOAP / Rx / vitals| G[Gemini]
  W --> DB[(Supabase Postgres)]
  DB --> R[Doctor reviews + signs off]
  R -->|enqueue| Q
  W -->|visit summary| G
```

The job queue is a Postgres table (`processing_jobs`), not Redis. It survives restarts, retries transient failures with backoff, and recovers stuck jobs. By default the job runner runs inside the API process. Setting `ENABLE_JOB_RUNNER=false` on the API and running `apps/api/src/worker.ts` splits it into a separate worker. `render.yaml` uses that two-service setup.

More detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/DESIGN_DECISIONS.md`](docs/DESIGN_DECISIONS.md), [`docs/PRODUCTION_ENGINEERING.md`](docs/PRODUCTION_ENGINEERING.md).

## Getting started

### Prerequisites

- Node.js 20+ (CI uses 22) and pnpm 9
- A Supabase project (Postgres, Auth, Storage)
- A Gemini API key
- For real transcription: an API key or URL for one ASR provider (`mock` works without one)

### Install

```bash
pnpm install
```

### Configure environment

Copy `.env.example` to `.env`. The web app reads its `NEXT_PUBLIC_*` values from `apps/web/.env.local` (see `apps/web/.env.local.example`).

| Variable | Used by | Purpose |
|---|---|---|
| `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL` | API, web | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | web | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | API | Server-side Supabase key (bypasses RLS) |
| `SUPABASE_JWT_SECRET` | API | Only for legacy HS256 Supabase projects |
| `GEMINI_API_KEY` | API | Note, prescription, vitals and summary generation |
| `ASR_PROVIDER` | API | Which speech-to-text provider to use (default `mock`) |
| `SARVAM_API_KEY`, `DEEPGRAM_API_KEY`, `ASSEMBLYAI_API_KEY`, `FASTER_WHISPER_URL`, `GOOGLE_APPLICATION_CREDENTIALS`, `GOQII_VERTEX_CLIENT_ID`, `GOQII_VERTEX_CLIENT_SECRET`, `GOQII_VERTEX_URL` | API | Credentials for the selected provider only |
| `API_PORT`, `WEB_ORIGIN`, `NEXT_PUBLIC_API_URL` | API, web | Networking (defaults: `4000`, `http://localhost:3000`, `http://localhost:4000`) |
| `ENABLE_JOB_RUNNER` | API | `false` to run jobs in the separate worker instead |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SENTRY_DSN` | API | Optional: shared rate limiting and error reporting |

The API validates its config at startup and exits with a clear message if something required is missing.

Do not leave `ASR_PROVIDER=mock` in a real deployment. It returns a fixed transcript.

### Set up the database

Run `supabase/ALL_MIGRATIONS.sql` in the Supabase SQL Editor, or use the CLI:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

This sets up the tables, RLS policies and the private `session-audio` storage bucket. Enable Email OTP sign-in in Supabase Auth.

### Run

```bash
pnpm preflight   # optional: checks env vars and Supabase/Gemini connectivity
pnpm dev         # web on :3000, API (with in-process job runner) on :4000
```

Or run one app at a time:

```bash
pnpm --filter @gooqi/web dev
pnpm --filter @gooqi/api dev
pnpm --filter @gooqi/api start:worker   # only if ENABLE_JOB_RUNNER=false
```

### Test

```bash
pnpm test                          # Vitest: packages/shared and apps/api (incl. Supertest route tests)
pnpm --filter @gooqi/web test:e2e  # Playwright
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, test and build.

## Deployment

- `apps/web` → Vercel (`apps/web/vercel.json`)
- `apps/api` → Render via `render.yaml`: an HTTP API service plus a background worker. `apps/api/vercel.json` is also present.
- Supabase for Postgres, Auth and Storage
- `pnpm backup` (`scripts/backup.mjs`) exports key tables to JSON. `.github/workflows/backup.yml` runs it on demand.

See [`DEPLOYMENT.md`](DEPLOYMENT.md) and [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Project structure

```
apps/
  web/        Next.js app: landing, login, recording, review/sign-off, patients, analytics, settings
  api/        Express API, job runner (src/lib/jobs.ts, processor.ts) and standalone worker.ts
packages/
  shared/     @gooqi/shared: ASR and LLM provider abstractions, prompts, Zod schemas,
              circuit breaker, session state machine, DB types
mobile/       Expo Android shell with native background recording
supabase/     SQL migrations 0001–0021, ALL_MIGRATIONS.sql, seed
scripts/      preflight.mjs, backup.mjs
docs/         Architecture, security, operations, testing strategy
```

The repo also holds the PRD (`PRD.md`), compliance templates (`docs/compliance/`, `docs/legal/`) and several study and interview-notes folders that the app does not need.
