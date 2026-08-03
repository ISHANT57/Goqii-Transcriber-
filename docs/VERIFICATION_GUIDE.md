# Verification Guide

**Audience:** whoever needs to confirm the app actually works — locally, or on the live Vercel/Render deployment. **Prerequisites:** none, this is meant to be run cold. **Reading time:** reference doc, use the table of contents.
**Related:** [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) (what's covered by automation and what isn't) · [OPERATIONS.md](./OPERATIONS.md) (deploy/runbook)

Deployment targets used throughout this doc:

| | URL |
|---|---|
| Frontend (Vercel) | `https://goqii-transcriber-web.vercel.app` |
| Backend (Render) | `https://gooqi-api-2vsg.onrender.com` |
| Supabase project | `https://giokilhxwatscmjcidwl.supabase.co` |

Every backend section gives a command for **local** (`http://localhost:4000`) and **production** (the Render URL) — swap `$API_URL` between the two.

---

## Table of contents

1. [Before you start](#1-before-you-start)
2. [One-shot automated checks](#2-one-shot-automated-checks)
3. [Backend — automated tests](#3-backend--automated-tests)
4. [Backend — manual API walkthrough](#4-backend--manual-api-walkthrough)
5. [Frontend — automated tests](#5-frontend--automated-tests)
6. [Frontend — manual browser checklist](#6-frontend--manual-browser-checklist)
7. [Infrastructure & ops checks](#7-infrastructure--ops-checks)
8. [Known gaps — what "all green" doesn't cover](#8-known-gaps--what-all-green-doesnt-cover)

---

## 1. Before you start

You need:

- **`pnpm`** installed, repo cloned, `pnpm install` run once.
- **A real doctor login** (email + password) on the Supabase project above — used for both manual `curl` calls and the Playwright E2E suite.
- **`curl`** and **`jq`** (optional, for pretty-printing — every example works without it, just drop the `| jq`).

Set these once per terminal session:

```bash
# Supabase (safe to hardcode — the anon key is public by design, ships in the browser bundle)
export SUPABASE_URL="https://giokilhxwatscmjcidwl.supabase.co"
export SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imdpb2tpbGh4d2F0c2NtamNpZHdsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4Nzk2NTQsImV4cCI6MjA5ODQ1NTY1NH0.nZQsezk4qXotzNSNkivZeQ8mVVDmzz44rGw06iERJa4"

# Your test doctor account
export DOCTOR_EMAIL="you@example.com"
export DOCTOR_PASSWORD="your-password"

# Backend under test — flip this line depending on what you're checking
export API_URL="http://localhost:4000"                        # local
# export API_URL="https://gooqi-api-2vsg.onrender.com"        # production
```

**Get a bearer token** (needed for every authenticated call below — tokens expire after ~1 hour, re-run this when calls start 401ing):

```bash
export TOKEN=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$DOCTOR_EMAIL\",\"password\":\"$DOCTOR_PASSWORD\"}" \
  | jq -r '.access_token')

echo "${TOKEN:0:20}..."   # sanity check — should print something, not "null..."
```

If this returns `null`/an error, the problem is your Supabase credentials, not the app — fix this before anything below will work.

---

## 2. One-shot automated checks

The fastest "is the whole repo healthy" signal, run from the repo root:

```bash
pnpm typecheck   # all 3 workspaces (api, web, shared) — zero TS errors expected
pnpm test        # unit + integration tests — 89 tests across api+shared as of this writing
pnpm build       # production build of all 3 — catches build-time-only errors typecheck misses
```

All three should exit `0`. If any fails, stop and fix it before doing manual verification — a broken build/test means the manual checks below are testing something that can't actually deploy.

---

## 3. Backend — automated tests

```bash
cd apps/api
pnpm typecheck                        # tsc --noEmit
pnpm test                             # vitest run
```

What `pnpm test` actually covers (so a green run means something specific, not just "no crash"):

| File | What it verifies |
|---|---|
| `src/lib/config.test.ts` | Env validation fails fast on missing/malformed required vars, per-ASR-provider key requirements |
| `src/middleware/rateLimit.test.ts` | Per-doctor rate-limit keying (JWT `sub`), IP fallback on malformed/missing tokens |
| `src/routes/sessions.test.ts` | Consent gate, `finalise-audio` (success, no-chunks-409, non-contiguous-409, queue-unreachable-fallback), `retry` (both failure modes + non-retryable-409), the abandon-transition guard (including the concurrent-race 409), `signoff` (missing-reauth-401, success, missing-required-field-400) |
| `src/routes/patients.test.ts` | Vitals list/create, ownership checks, input validation |

Run just one file while iterating: `npx vitest run src/routes/sessions.test.ts`

---

## 4. Backend — manual API walkthrough

Run these in order — later steps depend on IDs captured from earlier ones. Every response is JSON; pipe through `jq` for readability.

### 4.1 Health & readiness — no auth required

```bash
curl -s "$API_URL/health" | jq
# expect: {"ok": true}

curl -s "$API_URL/ready" | jq
# expect: {"ready": true, "checks": {"database": true, "gemini_configured": true}}
# "ready": false here means Supabase or Gemini config is broken — check Render env vars
```

### 4.2 Doctor profile

```bash
curl -s "$API_URL/api/doctor/me" -H "Authorization: Bearer $TOKEN" | jq
# expect: {"doctor": {"id": "...", "name": "...", ...}, "email": "you@example.com"}
```

### 4.3 Patients — list, create

```bash
curl -s "$API_URL/api/patients" -H "Authorization: Bearer $TOKEN" | jq '.patients | length'
# expect: a number (0 or more) — not an error

export PATIENT_ID=$(curl -s -X POST "$API_URL/api/patients" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Verification Test Patient","phone":"9999999999"}' \
  | jq -r '.patient.id')
echo "$PATIENT_ID"

curl -s "$API_URL/api/patients/$PATIENT_ID" -H "Authorization: Bearer $TOKEN" | jq
```

### 4.4 Session lifecycle — the core product flow

```bash
# Create a session (consent gate — try agreed:false first, confirm it 400s)
curl -s -X POST "$API_URL/api/sessions" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"patient":{"name":"Verification Test Patient"},"consent":{"agreed":false}}' \
  -o /dev/null -w "consent rejected -> expect 400, got: %{http_code}\n"

export SESSION_ID=$(curl -s -X POST "$API_URL/api/sessions" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"patient":{"name":"Verification Test Patient"},"consent":{"agreed":true,"language":"en"}}' \
  | jq -r '.session.id')
echo "$SESSION_ID"

# Upload one audio chunk — needs a real small audio file; any short .webm works
curl -s -X POST "$API_URL/api/sessions/$SESSION_ID/chunks" \
  -H "Authorization: Bearer $TOKEN" \
  -F "chunkIndex=0" \
  -F "chunk=@/path/to/a/short-clip.webm;type=audio/webm" | jq

# Confirm the chunk was acknowledged
curl -s "$API_URL/api/sessions/$SESSION_ID/chunks/acknowledged" -H "Authorization: Bearer $TOKEN" | jq
# expect: {"acknowledgedIndices": [0]}

# Finalise — assembles the audio, enqueues transcription
curl -s -X POST "$API_URL/api/sessions/$SESSION_ID/finalise-audio" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"audio_duration_ms": 5000}' | jq
# expect: {"status": "audio_uploaded"}
```

**Then wait** — transcription and note generation happen asynchronously in the job queue (10–60s typically, longer on Render free tier if the worker was asleep). Poll:

```bash
watch -n 5 "curl -s $API_URL/api/sessions/$SESSION_ID -H 'Authorization: Bearer $TOKEN' | jq '.status'"
# expect it to move: audio_uploaded -> transcribing -> generating_note -> draft
# if it lands on transcription_failed or note_failed, see the "retry" step below
```

Once `status` is `draft`:

```bash
curl -s "$API_URL/api/sessions/$SESSION_ID/transcript" -H "Authorization: Bearer $TOKEN" | jq
curl -s "$API_URL/api/sessions/$SESSION_ID/note" -H "Authorization: Bearer $TOKEN" | jq
# .note should have chief_complaint/primary_diagnosis if the audio had identifiable clinical content
# .prescriptions is an array — may legitimately be empty if no medication was mentioned
```

**If it failed**, exercise the retry path:

```bash
curl -s -X POST "$API_URL/api/sessions/$SESSION_ID/retry" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}' | jq
```

**Autosave a note edit** (needs `updated_at` from the GET above as the optimistic-lock token):

```bash
export NOTE_UPDATED_AT=$(curl -s "$API_URL/api/sessions/$SESSION_ID/note" -H "Authorization: Bearer $TOKEN" | jq -r '.note.updated_at')

curl -s -X PATCH "$API_URL/api/sessions/$SESSION_ID/note" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"expected_updated_at\":\"$NOTE_UPDATED_AT\",\"chief_complaint\":\"Verification test edit\",\"primary_diagnosis\":\"Test\",\"no_medication\":true}" | jq

# Re-running the SAME command a second time (stale expected_updated_at) should now 409 —
# that's the optimistic-lock check working, not a bug.
```

**Sign off** (needs a *fresh* login — re-authentication proof, same as the UI's step-up flow):

```bash
export REAUTH_TOKEN=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$DOCTOR_EMAIL\",\"password\":\"$DOCTOR_PASSWORD\"}" | jq -r '.access_token')

curl -s -X POST "$API_URL/api/sessions/$SESSION_ID/signoff" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d "{\"reauth_access_token\":\"$REAUTH_TOKEN\",\"reauth_method\":\"password\"}" | jq
# 400 here usually means the note is missing chief_complaint/primary_diagnosis/prescriptions —
# fill those via the PATCH above first
# expect on success: {"status": "final"}
```

### 4.5 Vitals

```bash
curl -s "$API_URL/api/patients/$PATIENT_ID/vitals" -H "Authorization: Bearer $TOKEN" | jq
# after a session reaches "draft"/"final", check here too — AI-extracted readings
# (source: "ai_extracted") should appear automatically if vitals were mentioned in the audio

curl -s -X POST "$API_URL/api/patients/$PATIENT_ID/vitals" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"blood_pressure":"120/80","heart_rate_bpm":72}' | jq
# expect: 201, source: "manual"
```

### 4.6 Templates

```bash
curl -s -X POST "$API_URL/api/templates" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Verification Template","chief_complaint":"Test"}' | jq

curl -s "$API_URL/api/templates" -H "Authorization: Bearer $TOKEN" | jq '.templates | length'

# clean up
export TEMPLATE_ID=$(curl -s "$API_URL/api/templates" -H "Authorization: Bearer $TOKEN" | jq -r '.templates[0].id')
curl -s -X DELETE "$API_URL/api/templates/$TEMPLATE_ID" -H "Authorization: Bearer $TOKEN" -o /dev/null -w "%{http_code}\n"
```

### 4.7 Reminders & analytics (read-only)

```bash
curl -s "$API_URL/api/reminders" -H "Authorization: Bearer $TOKEN" | jq
curl -s "$API_URL/api/analytics" -H "Authorization: Bearer $TOKEN" | jq
```

### 4.8 Rate limiting

```bash
# Fire 25 requests in a row at the AI-limited tier (finalise-audio/retry/signoff share a 20/min budget)
for i in $(seq 1 25); do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API_URL/api/sessions/$SESSION_ID/retry" \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}'
done
# expect the last few to be 429, not 200/409/500 — confirms the limiter is actually engaged
```

### 4.9 Cleanup — delete the test session and patient

```bash
curl -s -X DELETE "$API_URL/api/sessions/$SESSION_ID" -H "Authorization: Bearer $TOKEN" | jq
curl -s -X DELETE "$API_URL/api/patients/$PATIENT_ID" -H "Authorization: Bearer $TOKEN" | jq
```

---

## 5. Frontend — automated tests

```bash
cd apps/web
pnpm typecheck
pnpm build
```

**End-to-end (Playwright)** — drives a real (headless) browser through consent gating and the recording controls, against a mocked backend:

```bash
# one-time setup
npx playwright install chromium

# needs a real doctor login — this is the ONE place these are required for e2e
export E2E_EMAIL="you@example.com"
export E2E_PASSWORD="your-password"

pnpm test:e2e
```

If `E2E_EMAIL`/`E2E_PASSWORD` aren't set, the suite skips itself cleanly (by design — see `e2e/consultation.spec.ts`) rather than failing. To watch it run in a real browser window instead of headless: `npx playwright test --headed`.

---

## 6. Frontend — manual browser checklist

Open `https://goqii-transcriber-web.vercel.app` (or `http://localhost:3000` for local) and work through this in order. Check off what passes; anything that doesn't is a real bug, not a formality.

**Auth**
- [ ] `/login` loads; "Continue with Password" → sign in with a real account → redirected to `/sessions`
- [ ] Visiting `/sessions` while logged out redirects to `/login`
- [ ] If the account has 2FA enabled: login prompts for a 6-digit code before proceeding

**New session / consent**
- [ ] `New Session` → patient name required before "Continue" enables
- [ ] Consent step: "Confirm & Start Recording" is disabled until the checkbox is ticked
- [ ] Language toggle (English/हिन्दी) changes the displayed consent text

**Recording**
- [ ] "Start Recording" prompts for microphone permission (first time), then shows the live waveform
- [ ] Pause / Resume / Stop all change the button row correctly
- [ ] Elapsed-time counter increments while recording
- [ ] Refreshing the page mid-recording doesn't lose already-uploaded chunks (crash recovery)
- [ ] "Stop" navigates to the session review page

**Review & signoff**
- [ ] The review page eventually shows a populated SOAP note (poll/refresh if still processing)
- [ ] SOAP tab: editing a field, then clicking elsewhere, shows "Saving…" then "Saved <time>"
- [ ] Rx tab: "No medication prescribed" checkbox hides/shows the medication rows correctly
- [ ] Summary tab: shows placeholder text until sign-off, real content after
- [ ] "Sign & Finalise" is disabled until chief complaint + diagnosis + (a prescription or "no medication") are all present
- [ ] Sign-off prompts for password re-entry (step-up auth) before completing

**Patients**
- [ ] `/patients` lists patients with session counts
- [ ] Patient detail → "Demographics & Edit" tab: editing name/phone/DOB/gender and saving persists after a page reload
- [ ] "Record Patient Vitals" → adding an entry appears immediately in the "Latest Recorded Vitals" card
- [ ] After a consultation with vitals mentioned reaches `draft`, an AI-extracted vitals entry appears without manual entry

**Other pages**
- [ ] `/analytics` loads without error and shows non-zero data if sessions exist
- [ ] `/settings` loads; 2FA enrollment flow (if you want to test it) shows a QR code
- [ ] PWA: on mobile or via Chrome's install prompt, the app installs and opens standalone

---

## 7. Infrastructure & ops checks

| What | Where | What "working" looks like |
|---|---|---|
| API deploy status | Render dashboard → `gooqi-api` service | Status "Live", latest deploy matches latest `main` commit |
| Worker deploy status | Render dashboard → `gooqi-worker` service | Status "Live" — if this service doesn't exist yet, background jobs are running in-process on the API instead (check `ENABLE_JOB_RUNNER` env var) |
| Frontend deploy status | Vercel dashboard | Latest deployment "Ready", matches latest `main` commit |
| CI | GitHub → Actions tab | Latest run on `main` green (lint/typecheck/test/build) |
| Scheduled backup | GitHub → Actions → "DB backup" | A run exists within the last 24h, succeeded, artifact uploaded |
| Error tracking | Sentry project (if `SENTRY_DSN` is configured) | Trigger a deliberate error (e.g. call an endpoint with a malformed body) and confirm it appears within a minute |
| Rate limiting | Upstash dashboard (if `UPSTASH_REDIS_REST_URL` is configured) | Request count increments when you run §4.8 above; without Upstash configured, limiting still works but is per-instance only |
| Database migrations | Supabase Dashboard → SQL Editor → run `select * from supabase_migrations.schema_migrations` if tracked, or just check tables exist | `vitals`, `deletion_log`, `processing_jobs` tables all present |

---

## 8. Known gaps — what "all green" doesn't cover

This list is maintained honestly on purpose — see [TESTING_STRATEGY.md §4](./TESTING_STRATEGY.md) for the full, current breakdown. As of this writing:

- No automated tests for `doctor.ts`, `templates.ts`, `reminders.ts`, `analytics.ts` routes — §4.2, 4.6, 4.7 above are your only coverage for those.
- Emergency contact, insurance, and billing sections on the patient page are still browser-local-storage only, not backed by the database — don't expect them to survive a cleared cache or show up on another device.
- E2E coverage is limited to the consent + recording-controls flow — it does not exercise sign-off, patients, vitals, or analytics.
- No test verifies the transactional-rollback behavior of cascade deletes against a real failure mid-transaction.
