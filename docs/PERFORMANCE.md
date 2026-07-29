# Performance

**Audience:** engineers. **Prerequisites:** [ARCHITECTURE.md](./ARCHITECTURE.md). **Reading time:** ~15 min.
**Related:** [SYSTEM_DESIGN.md §2, §6](./SYSTEM_DESIGN.md) (capacity estimate, bottlenecks) · [FUTURE_SCALING.md](./FUTURE_SCALING.md) · [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md)

Every number in this document is either measured from this repository's own data or directly traceable to a specific code decision — no invented benchmarks (this project has, in fact, previously had a fabricated performance claim on its own landing page — "97.8% Transcription Accuracy," "12,482 Visits processed" — removed during a prior pass; see [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md). This document is the discipline of not repeating that mistake.)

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

`GET /api/analytics` — 60s in-memory TTL cache (`InMemoryCacheProvider`), keyed per-doctor. Full reasoning in [PRODUCTION_ENGINEERING.md §7](./PRODUCTION_ENGINEERING.md) and [DESIGN_DECISIONS.md ADR-3](./DESIGN_DECISIONS.md) — the short version: this is genuinely the complete solution for one process, not a placeholder.

No HTTP-layer caching (no `Cache-Control` headers) anywhere else — correctly absent, since every other response is per-doctor authenticated data that must never be cached by a shared proxy/CDN.

## 5. Memory footprint decisions

| Decision | Where | Why |
|---|---|---|
| `CONCURRENCY = 1` in the job runner | `jobs.ts` | Bounds the API process to one ASR/LLM buffer in flight at a time — the load-bearing assumption behind the whole single-process, free-tier design |
| `multer.memoryStorage()`, 10MB cap | `sessions.ts` chunk upload | Chunks are small (~120KB at 30s/32kbps) — the 10MB cap is generous headroom, not a tight bound; disclosed in [PRODUCTION_ENGINEERING.md §6 bottleneck table](./SYSTEM_DESIGN.md) as a scaling watch-item for concurrent multi-doctor uploads |
| 32kbps recording bitrate | `RecordingPanel.tsx` | Deliberately low — ample for speech ASR, caps a 60-minute recording at ~14.4MB instead of the ~50-60MB a default browser bitrate would produce |
| Parallel chunk download at finalise | `sessions.ts` | Turns N serial Storage round-trips into one wall-clock round-trip (`Promise.all`) — a real latency win, safe because `Promise.all` preserves array order and the chunks are already sorted |

## 6. Frontend performance

| Technique | Where | Effect |
|---|---|---|
| Code-splitting via `next/dynamic` | `ReviewEditor`/`ReadOnlyView` | Smaller initial route JS — these components (rich editors) aren't needed until a session is opened |
| Adaptive polling (exponential backoff 3s→30s, pauses when tab hidden) | `usePolling.ts` hook | Replaced a fixed 4s-forever poll — less server load, less battery drain, especially once a doctor leaves the tab in the background |
| Landing-page bundle reduction | `apps/web/src/app/page.tsx` | Removing the fabricated customer-stories section (see [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md)) incidentally shrank the homepage bundle from 28.7kB to 26.1kB — an honest side-effect, not the reason it was removed |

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
**Next:** [FUTURE_SCALING.md](./FUTURE_SCALING.md) for what changes as real load appears, or [OPERATIONS.md](./OPERATIONS.md) for day-to-day operational concerns.
