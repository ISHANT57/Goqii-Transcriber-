# Gooqi Health Transcriber — Executive Summary & Talk Track

*A working reference for explaining this project professionally — to an investor, a technical
interviewer, or a new team member. Two parts: a written summary you can share, and a talk track
you can actually speak from.*

---

## Part 1 — Written Executive Summary

### The problem

Indian outpatient consultations average 2–5 minutes. In that window the doctor simultaneously
examines, diagnoses, prescribes, and writes notes — by hand, on a paper register or in a
fragmented EMR. The consequences compound daily:

- Notes are incomplete, illegible, or reconstructed from memory after the patient leaves.
- Prescriptions are error-prone — dosage and duration are frequently missing.
- No structured data means no audit trail, no continuity of care, no way to learn from history.
- The doctor is mentally overloaded; note-writing is pure overhead on top of clinical judgment.

Dictation tools that exist today (Nuance, Google's medical tools, etc.) are built for American or
British English. Indian consultations are rarely monolingual — a doctor asks a question in Hindi,
the patient answers in a local language, both switch to English mid-sentence for a drug name. That
code-switching (Hinglish) destroys the word-error rate of every off-the-shelf dictation product.
**No production-quality tool handles Hinglish clinical speech today.** That gap is the opportunity.

### The solution

Gooqi records the doctor–patient conversation, transcribes it with speaker labels, and generates a
structured SOAP note and prescription automatically. The doctor reviews and signs off — the AI
never finalizes anything unsupervised — in under 60 seconds, turning what used to be a 5-minute
write-up into a fast confirmation. The patient receives a plain-language visit summary of what was
discussed and what to take.

### Why it's defensible

1. **Hinglish transcription accuracy is the hardest technical problem in this space**, and it's
   the single make-or-break quality gate — most competitors don't even attempt it.
2. **The doctor-edit delta is a data flywheel.** Every correction a doctor makes to the AI-drafted
   note is training signal nobody else has access to — it compounds into a moat over time.
3. **ASR vendor lock-in is deliberately avoided.** Speech-to-text providers are swappable behind a
   single interface, so the product isn't hostage to any one vendor's pricing, quality regressions,
   or India data-residency posture.

### Who it's for

| Persona | Profile |
|---|---|
| **Dr. Priya** (primary) | Solo GP, Pune. 30–50 patients/day, 3–7 min each. Comfortable with WhatsApp, not complex software. Currently writes prescriptions on paper. |
| **Dr. Arjun** (secondary) | Hospital internal medicine specialist, Bengaluru. Wants structured output he can paste into a rigid hospital EMR. |
| **Patient** (e.g. Ravi, 48) | Hindi-literate, limited English. Wants a simple summary of what was discussed and what medicine to take, and reassurance about who hears the recording. |

### Where it stands today

This is a **pilot-ready v1 prototype**, explicitly scoped to validate three things with real
doctors in a small clinic — not to scale or polish: (a) transcription quality, (b) whether the
generated SOAP note is actually useful, (c) whether the workflow fits a real consultation. Scope is
deliberately narrow for v1: no real-time streaming transcription, no EHR/HIS integration, no
billing/ICD coding, no native mobile apps, no multi-clinic admin — a responsive web app for a
single practice is the whole v1 surface.

### Business framing (if asked)

Monetization isn't locked yet — the PRD deliberately leaves it open pending pilot learnings — but
the working hypothesis is a per-doctor SaaS subscription (₹999–1,499/month range for solo GPs).
The Hinglish-quality moat and the doctor-edit training data are the long-term strategic assets;
pricing and packaging come after the pilot proves the workflow.

---

## Part 2 — Tech Architecture Summary

### System shape

A monorepo (pnpm workspaces + Turborepo) with three deployable services and one shared package:

```
apps/web      Next.js 15 (App Router) — auth, recording, review, sign-off, history
apps/api      Express REST API — sessions, chunked upload, finalize-audio, queue producer
apps/worker   BullMQ worker — ASR pipeline + two-call SOAP/prescription generation
packages/shared  ASR abstraction, Zod schemas, LLM tool definitions, DB types
supabase      Postgres + Row-Level Security + storage bucket, SQL migrations
```

### The end-to-end flow (this is the story to tell)

1. **Consent gate.** No recording without logged, hard-gated patient consent (shown in
   English/Hindi) — every consent event is written to an append-only `consent_log`, not just a
   checkbox flag.
2. **Crash-safe recording.** The browser records in 30-second `MediaRecorder` chunks, buffers them
   in IndexedDB before upload, and resumes automatically after a tab crash or reload — a mobile
   browser being killed mid-consultation doesn't lose the recording.
3. **Transcription.** Audio is handed to a swappable `ASRProvider` interface. Production uses
   Sarvam AI's batch API (purpose-built for Hinglish, India data residency); a self-hosted
   faster-whisper fallback exists for DPA-free operation; a deterministic mock provider supports
   local development without hitting any external API.
4. **Structured note generation.** The transcript goes through a **two-call Gemini
   (gemini-2.5-flash) function-calling flow** — forced tool calls, not free-text — first to produce
   the SOAP note, then to extract prescription items as structured fields (drug, dose, frequency,
   duration). Every output is validated server-side against a Zod schema before it ever touches the
   database, with one automatic retry on validation failure. This is the deliberate answer to "how
   do you stop the AI from hallucinating a drug name" — it can't write outside the schema.
5. **Doctor review and sign-off.** The doctor edits and confirms the note. Finalizing requires a
   **fresh step-up re-authentication** (password re-entry or emailed code) — a simple confirm
   button isn't treated as a legally sufficient signature, so this satisfies attributability under
   IT Act 2000 §5.
6. **Patient summary.** A plain-language visit summary is generated for the patient.

### Security and compliance posture

- **MFA (TOTP)** required for doctor accounts, enforced at AAL2 in `apps/web/src/middleware.ts`.
- **Attributable sign-off** — see step 5 above — with `signoff_method`, IP, and user-agent recorded.
- **Consent as a hard gate**, bilingual, append-only log.
- **DPDP compliance tracked explicitly** — `docs/compliance/DPDP_CHECKLIST.md` and
  `docs/legal/DPA_TEMPLATE.md` exist in-repo, including the pre-pilot blockers still open.

### Infra

Web deploys to Vercel/Railway; API and worker deploy as two Railway services backed by a managed
Redis (BullMQ); Supabase provides Postgres, RLS, auth, and object storage. CI runs
lint → typecheck → test → build on every PR.

### Honest caveat to have ready

The durable, crash-safe job queue (`processing_jobs` table, migration `0015`) is written but not
yet applied to the linked Supabase project — until it is, the worker falls back to a non-durable
in-process retry, so jobs still complete but wouldn't survive a worker restart mid-job. Good thing
to mention proactively if asked "is this production-hardened" — the honest answer is "pilot-ready,
with one infra step left before it's crash-proof under load."

---

## Part 3 — Talk Track (scale to your audience and time)

### 15-second hook (elevator / hallway)

> "We built a tool that records a doctor–patient consultation in India — where the conversation
> is usually a mix of Hindi and English in the same sentence — and turns it into a structured
> clinical note and prescription the doctor just has to review and sign off on, instead of write
> from scratch."

### 90-second summary (first real answer to "so what is this")

Lead with the problem, not the tech:

> "Indian doctors see a patient every 3 to 5 minutes, and they're diagnosing, prescribing, and
> writing notes all at once — usually by hand. The notes end up incomplete or illegible, and
> nobody's built a dictation tool that actually works on Indian speech, because the conversation
> code-switches between Hindi and English constantly, and every off-the-shelf tool assumes
> American English. So we record the consultation, transcribe it accurately even with that
> code-switching, and use an LLM to draft a structured SOAP note and prescription. The doctor
> reviews and signs off — nothing gets finalized without them — in under a minute, and the patient
> gets a plain-language summary of what to do. Right now it's a pilot-ready prototype; the next
> step is validating it with real doctors in a live clinic."

### 3–5 minute technical walkthrough (for a technical audience)

Walk the pipeline in order, and narrate the *why* at each step, not just the *what* — that's what
signals engineering judgment:

1. Recording → *why chunked + IndexedDB*: "a dropped connection or a killed mobile tab shouldn't
   lose the whole consultation."
2. ASR → *why an abstraction layer*: "speech-to-text quality on Hinglish is genuinely unsolved, so
   we didn't want to bet the product on one vendor's model improving fast enough."
3. Note generation → *why forced tool-calling + Zod validation, not a single free-text prompt*:
   "hallucinating a drug name or dosage is a patient-safety issue, not a UX nit — so the model is
   structurally constrained to only emit fields that pass validation, and it doesn't touch the
   database if it fails."
4. Sign-off → *why step-up re-auth*: "a button click isn't a legal signature — we treat this as a
   compliance requirement, not an afterthought."
5. Close with the moat: "the actual long-term asset here is the correction data — every edit a
   doctor makes to the AI's draft is signal nobody else has."

### Numbers worth having memorized

- 2–5 min: average Indian outpatient consultation length
- 30–50 patients/day: solo GP consultation volume (primary persona)
- <60 sec: target doctor review/sign-off time
- 30 sec: recording chunk size for crash-safety
- 2 LLM calls: SOAP note, then prescription extraction (deliberately split, not one prompt)
- ≤30% WER target: acceptable word-error rate on Hinglish (openly an aggressive target — see below)

### Hard questions to be ready for, and how to answer them honestly

**"Is this HIPAA compliant?"**
→ "HIPAA is the US standard — the relevant law here is India's DPDP Act. Consent is a hard gate,
logged bilingually to an append-only log, and there's a documented DPA template and compliance
checklist. A couple of pre-pilot compliance items are still open and tracked explicitly rather than
glossed over — for example, the ASR vendor DPA needs to be signed before any real patient audio is
sent to it, and a self-hosted fallback exists for exactly that reason."

**"What stops the AI from making up a drug dosage?"**
→ "It can't write free text into the record. The LLM is forced into structured tool-calls, and
every field is validated server-side against a schema before it's ever persisted — with a retry on
failure. If it can't produce valid structured output, nothing gets written."

**"How is this different from just wrapping Whisper or an existing dictation API?"**
→ "Two things: first, the ASR layer is abstracted and swappable specifically because no single
vendor solves Hinglish well yet — we bake off multiple providers rather than marrying one. Second,
the real product isn't the transcript, it's the structured note and the doctor's trust in it —
that's why the review/sign-off flow and the hallucination guardrails got as much design attention
as the transcription itself."

**"Is this live / in production?"**
→ Be direct: "It's a pilot-ready prototype, not yet deployed to real patients. The next milestone
is a small-clinic pilot to validate transcription quality and workflow fit before thinking about
scale." (Don't oversell — the PRD itself frames v1 as validation, not scale, and that's a
legitimate, defensible stage to be at.)

**"What's the business model?"**
→ "Not locked — deliberately, pending pilot learnings. Working hypothesis is per-doctor monthly
SaaS pricing. The strategic asset is the Hinglish transcription quality plus the doctor-correction
data flywheel; pricing follows validation, not the other way around."

**"What's the biggest risk?"**
→ Pick the honest one: "Whether Hinglish word-error rate on real, noisy clinic audio — not a clean
benchmark — is actually good enough for doctors to trust the draft. That's exactly what the pilot
is designed to find out."

### Structuring advice for the actual conversation

- **Non-technical audience**: problem → solution → who it's for → current stage. Stop there unless
  asked for more.
- **Technical audience**: same opening, then walk the pipeline (Part 3, technical walkthrough), and
  volunteer the honest caveats (job queue durability, open compliance items) before they're asked —
  it reads as engineering maturity, not a weakness.
- **Investor/business audience**: lead with the problem's size (every outpatient consultation in
  India, structurally unsolved by existing dictation tools), then the moat (Hinglish accuracy +
  correction data flywheel), then stage and next milestone. Don't over-claim on monetization — say
  it's intentionally deferred to post-pilot.
