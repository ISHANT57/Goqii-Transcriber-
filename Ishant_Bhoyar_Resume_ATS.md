# ISHANT BHOYAR

Lucknow, India | +91-7798881236 | ishantbhoyar59@gmail.com
GitHub: github.com/ISHANT57 | LinkedIn: linkedin.com/in/ishant-bhoyar-555413214 | Portfolio: ishant-portfolio-sxef.onrender.com

---

## SUMMARY

Full Stack and Backend Engineer who ships production software: a clinical transcription platform built for a
healthcare company, and multi-tenant RAG systems serving cited answers over private document corpora. Strongest in
TypeScript/Node.js and Python backends — durable job queues, provider abstractions with circuit breakers, row-level
authorization, and evaluation harnesses that prove AI systems work before they ship. Writes tests and CI, not demos.

---

## EXPERIENCE

**Software Developer Intern** — GoQii Technologies, Mumbai *(Jun 2026 – Aug 2026)*
*Built and shipped two production healthcare products.*

***Gooqi Health Transcriber** — clinical transcription, SOAP notes and prescription generation*

- Built the platform end to end — a 22,000-line TypeScript monorepo (Turborepo/pnpm) pairing a
  **Next.js 15 / React 19** PWA with an **Express REST API**, converting doctor–patient consultations into
  speaker-labelled transcripts and structured SOAP notes plus prescriptions for clinician sign-off.
- Engineered a **durable Postgres-backed job queue**, replacing a Redis/BullMQ architecture and eliminating a
  separate worker process and Redis add-on; jobs survive process restarts, retry transient failures with exponential
  backoff, and recover both crashed-process orphans and hung-but-alive jobs.
- Designed a **swappable ASR provider abstraction** (Sarvam, Deepgram, AssemblyAI, Google Chirp, faster-whisper)
  selected by a single environment variable with zero code change; every provider inherits automatic
  retry/backoff/timeout and **circuit breaking** from a shared abstract base class.
- Implemented AI note generation as a two-call **Google Gemini function-calling** flow, validated server-side with
  **Zod** before any database write and retried once on schema failure — no unvalidated LLM output ever reaches
  Postgres.
- Hardened for Indian healthcare compliance: **step-up re-authentication** on note sign-off (IT Act 2000 §5) with
  method/IP/user-agent audit trail, an append-only consent log enforced by a database trigger that even the
  service-role key cannot edit, and **Postgres Row-Level Security** across 21 migrations.
- Shipped **crash-safe recording** — 30-second MediaRecorder chunks persisted to IndexedDB before chunked upload,
  with retry/backoff, session-resume on reload, WakeLock, and background flush on tab hide.
- Established quality gates: **96 unit tests** (Vitest) over the state machine, circuit breaker, WER metrics and
  sign-off logic, **Playwright** E2E, Sentry error tracking, Upstash rate limiting, and GitHub Actions CI running
  lint → typecheck → test → build on every PR. Deployed on Render + Vercel + Supabase.
***CareNexus** — multi-tenant practice management platform for clinics*

- Built a multi-tenant clinic management platform (React SPA on Vite, **Express** API, **Prisma**, Neon **PostgreSQL**)
  with tenant-scoped isolation, modelling and seeding a demo dataset of **707 clinics across 160 areas**.
- Implemented **JWT authentication with access and refresh tokens** plus role-based access control and email
  verification, and modelled the schema in Prisma with a MySQL import path for migrating legacy practice data.
- Engineered two **background workers** on an always-on service — a continuous sync worker and a nightly risk-scoring
  cron — and a split Vercel/Render deployment using same-origin rewrites to eliminate CORS and enable cookie-based
  auth with no frontend changes.

---

## PROJECTS

**CampusAgent — Autonomous AI Agent Runtime** | *Python 3.12, FastAPI, React, Vite, Docker, SSE, PostgreSQL*
*An agent that plans, calls tools, reflects on results, and returns fully-traced answers — not a chatbot.*

- Built a tool-calling agent runtime with planning, memory and reflection loops behind a clean HTTP boundary to a
  separate retrieval service, so swapping the knowledge provider is a **single-file change**.
- Engineered an evaluation harness that measures tool-selection accuracy and step efficiency and separates reasoning
  failures from dependency outages — baseline **9/9 task success, 100% tool-selection accuracy, 0.96 mean step
  efficiency, 0 degraded runs** across 31,962 tokens.
- Enforced reliability in the runtime with **dual LLM providers with automatic fallback**, per-run token budgets and
  rate limiting; backed by **316 backend tests** and a CI pipeline running lint, type checks, migrations, dependency
  scanning and Docker builds.
- Selected the production model through a structured provider evaluation, the only candidate to hit **36/36 format
  compliance** on multi-turn runs; every decision is traceable and replayable via live SSE streaming to a React console.

**CampusBrain — Multi-Tenant RAG Platform** | *FastAPI, PostgreSQL, Qdrant, BGE-M3, Docker Compose, React, TypeScript*
*Deployed over Sitare University's document corpus; domain-agnostic by design.*

- Architected **hybrid retrieval** combining dense semantic search (BGE-M3 embeddings in Qdrant) with BM25 keyword
  matching, fused via **Reciprocal Rank Fusion** — recovering exact-term matches that pure vector search misses.
- Implemented **tenant isolation** via per-organization Qdrant collections plus JWT authentication and role-based
  access control across Admin, Faculty and Student roles, with per-user rate limiting.
- Built a background ingestion pipeline handling **8 document formats** (PDF, DOCX, PPTX, XLSX, CSV, MD, TXT, and
  images via OCR) through extraction → chunking → embedding → indexing.
- Enforced grounded answers: responses must cite retrieved evidence or refuse. Wrote a security test suite covering
  **privilege escalation, path traversal, 401-vs-403 leakage, and cross-user chat access**.

**LeetCode Progress Tracker** | *React 18, TypeScript, Node.js, Express, Drizzle ORM, PostgreSQL (Neon), GraphQL*
*Analytics platform tracking competitive-programming progress across university cohorts.*

- Delivered a production tracker for **184 students** across multiple batches, sustaining a **100% sync success rate**
  against LeetCode's **GraphQL API** through automated daily syncs with retry logic and rate-limit handling.
- Built type-safe persistence with **Drizzle ORM** on serverless Postgres and a TanStack Query frontend rendering
  365-day contribution heatmaps, streak tracking, cohort rankings and inactivity detection.

**GitaBot — RAG Q&A over Sanskrit Scripture** | *Python, Flask, Mistral AI, Qdrant, FAISS, SQLite, Gemini*
*Semantic question answering across three scriptures with verse-level citations.*

- Engineered a retrieval pipeline generating **1024-dimensional Mistral embeddings** over 400-token chunks with
  100-token overlap, preserving Sanskrit source text, translation and chapter/verse metadata for exact citation.
- **Optimized the index with 8-bit scalar quantization**, cutting it to ~45 MB and a ~120 MB runtime footprint so the
  service fits a **512 MB** free-tier container; added an OpenRouter/Mixtral fallback behind the primary Gemini path.

---

## TECHNICAL SKILLS

**Languages:** TypeScript, JavaScript, Python, Java, SQL
**Frontend:** React 19, Next.js 15 (App Router), Vite, Tailwind CSS, Radix UI / shadcn, TanStack Query, PWA (Serwist)
**Backend:** Node.js, Express, FastAPI, Flask, REST APIs, GraphQL, Server-Sent Events, background workers, job queues
**Databases:** PostgreSQL, MySQL, MongoDB, SQLite, Qdrant (vector), Row-Level Security, Prisma, Drizzle ORM, Alembic
**Cloud & DevOps:** Docker, Docker Compose, GitHub Actions CI/CD, Render, Vercel, Supabase, Neon, Turborepo, pnpm
**AI / ML:** LLM function calling, RAG, hybrid search (BM25 + RRF), vector databases, embeddings (BGE-M3, Mistral),
FAISS, agent tool-calling & evaluation, Google Gemini, OpenAI, OpenRouter, ASR/speech-to-text, NLP
**Testing:** Vitest, Playwright, pytest, supertest, unit/integration/E2E, evaluation harnesses
**Security:** JWT/JWKS authentication, authorization & RBAC, step-up re-auth, rate limiting, Helmet, Zod validation
**Architecture:** System design, monorepos, provider abstraction, circuit breakers, retry/backoff, multi-tenancy,
idempotent job processing, scalable application design, performance optimization
**Developer Tools:** Git, GitHub, Sentry, OpenAPI, Zod, Linux

---

## EDUCATION

**B.Tech, Computer Science** — Sitare University (with SRMU), Lucknow | CGPA 7.94 / 10 | 2024 – 2027 (Expected)
Coursework: Data Structures & Algorithms, DBMS, Operating Systems, Machine Learning, Artificial Intelligence, Web Development

---

## ACHIEVEMENTS

- **100% merit-based B.Tech Scholarship**, Sitare Foundation (Aug 2024 – Present)
- Senior Secondary (CBSE) 87.0% | Secondary (CBSE) 92.0%
