# Supabase Engineering Masterclass
## Book 1 — Architecture, Auth, Database, Migrations

**Cross-references:** SQL fundamentals and ORM comparison live in `DATA_LAYER_MASTERY.md`.
JWT/OAuth2 theory lives in `BACKEND_FUNDAMENTALS.md` §4.4. This book is the missing piece
between them: **how Supabase specifically implements auth**, and this repo's own real,
deliberate rewrite of that implementation for a reason most teams never think to question.

---

## Production Story
Your API's p50 latency is 40ms. Under load, it climbs to 400ms — ten times worse, and nothing
in your own code changed. The cause: **every single authenticated request was making a
network round-trip to Supabase's Auth service just to verify a token** — `supabase.auth.
getUser(jwt)` — before your route handler ever ran. Under load, that one dependency call
becomes the bottleneck for every request in the system, even ones with nothing to do with
auth. **This repo hit this exact problem and fixed it** — the fix is Part II of this book.

## The Business Problem
Supabase's pitch is "Postgres plus batteries" — auth, storage, realtime, edge functions, all
wired to one database, so a small team ships a full backend without building each piece from
scratch. The cost of that convenience is architectural: every one of those "batteries" is
still a **real distributed system underneath**, with its own latency, its own failure modes,
and its own security model (Row-Level Security) that behaves differently depending on *which*
key your code uses to connect. Treating Supabase as "just a database" instead of understanding
its actual architecture is where real production bugs come from.

## Why Supabase Exists, Architecturally
Supabase is Postgres plus a set of open-source services layered around it: **GoTrue** (auth),
**PostgREST** (auto-generated REST API from your schema), **Storage API** (files, backed by
S3-compatible storage with metadata in Postgres), **Realtime** (a WebSocket layer streaming
Postgres's own write-ahead log), and **Edge Functions** (Deno-based serverless functions). The
unifying idea: **Postgres is the source of truth for everything**, including auth users and
storage metadata — which is *why* Row-Level Security (Book 2) can protect storage and
realtime the same way it protects a normal table, instead of needing a separate,
Postgres-unaware permission system.

## How Senior Engineers Investigate an Unfamiliar Supabase Project
1. Check `supabase/config.toml` — the project's local-dev shape (ports, enabled services)
2. Check `supabase/migrations/` — read the numbered files in order; this **is** the schema's
   real history, more trustworthy than any ERD diagram that might have drifted
3. Find where the client is instantiated **twice** — once with the anon key (RLS-respecting,
   used client-side/browser), once with the service-role key (RLS-**bypassing**, used
   server-side only) — knowing which one a given piece of code uses changes what security
   model actually applies to it
4. Check whether JWT verification happens locally (JWKS) or via a network call to Supabase
   Auth on every request — a real, measurable performance decision, Part II below

---

# Part I — Architecture: The Services Behind "Just a Database"

## Real production example — this repo's local dev topology
```toml
# supabase/config.toml
project_id = "giokilhxwatscmjcidwl"
[api]
port = 54321
schemas = ["public", "storage", "graphql_public"]
[db]
port = 54322
[db.pooler]
enabled = false
pool_mode = "transaction"
[studio]
port = 54323
```
**Every line here maps to a real service**, running locally via the Supabase CLI (Docker
under the hood, even though this app's own deployed services don't use Docker — Book 2 of the
reverse-engineering series): port `54321` is PostgREST's auto-generated API, `54322` is raw
Postgres itself, `54323` is Studio (a local admin UI). `schemas = ["public", "storage",
"graphql_public"]` tells PostgREST which schemas to expose as API tables — `storage` being
listed here is the direct architectural proof that Storage metadata **lives in Postgres**,
queryable and RLS-protectable exactly like your own application tables.

## The two-client pattern — the single most important architectural fact
Every real Supabase backend has (at minimum) two distinct clients, and confusing them is a
real security bug class:
```ts
// anon key — respects RLS, safe to ship to a browser
const supabasePublic = createClient(url, ANON_KEY)

// service-role key — BYPASSES RLS entirely, server-only, never shipped to a client
const supabase = createClient(url, SERVICE_ROLE_KEY)
```
**This repo's API exclusively uses the service-role client** (per `RESUME_DEFENSE_PACK.md`
claim 4) — meaning RLS policies in this codebase are a **defence-in-depth** layer protecting
any *direct* client access, not the primary authorization mechanism for the API itself, which
enforces ownership manually in application code (`getOwnedSession`-style checks). Knowing
*which* client a given code path uses is the single fastest way to know what actually protects
a given query.

## Common mistakes
- **Shipping the service-role key to a browser bundle** — the single worst possible Supabase
  mistake; it bypasses every RLS policy for anyone who extracts it from the client bundle.
  Directly connects to `frontend-engineering-masterclass/BOOK_3`'s `NEXT_PUBLIC_`/`VITE_`
  prefix danger — the anon key is *designed* to be public; the service-role key never is.
- **Assuming RLS alone protects an API** that actually connects with the service-role key —
  RLS policies on a table are silently irrelevant to any code using that key; ownership checks
  must happen explicitly in application code instead.
- **Not realizing Storage and Realtime are Postgres-backed** — treating them as unrelated
  external services when they're actually schemas and replication streams off the *same*
  database, which is precisely what makes RLS apply uniformly across all of them (Book 2).

## Mental model
**Supabase is not "a database plus some add-on services" — it's one Postgres instance with
several different lenses (REST, Auth, Storage metadata, a replication stream) pointed at it.**
Understanding any one Supabase feature well means understanding it as a view into the same
underlying Postgres, not a separate system that happens to share a dashboard.

## Cheat sheet
```
config.toml → the local service topology (ports, enabled schemas)
anon key   → respects RLS, safe for a browser
service-role key → BYPASSES RLS, server-only, NEVER in client code
storage/realtime → backed by the SAME Postgres — RLS applies to both, same mechanism
```

## Exercises
1. In this repo, grep for every place `SUPABASE_SERVICE_ROLE_KEY` is read. Confirm none of it
   is reachable from `apps/web`'s client-side bundle.
2. Read `supabase/config.toml`'s `[api] schemas` list. Explain, in one sentence, what it means
   architecturally that `storage` appears in that list alongside `public`.

---

# Part II — Auth: A Real, Documented Performance Rewrite

## The problem, in the code's own words
```ts
// apps/api/src/lib/authToken.ts
/**
 * The hot path (4s status polling + chunk uploads during an active recording)
 * previously called `supabase.auth.getUser(jwt)` on EVERY request — a full
 * network round-trip to Supabase Auth (GoTrue) before any real work, plus a
 * hard availability dependency on GoTrue.
 */
```
**This is the Production Story at the top of this book, verbatim, from this repo's own code
comment.** Every authenticated request paid a network round-trip to a separate service before
any application logic ran at all — and made the whole API's availability dependent on GoTrue's
uptime, not just Postgres's.

## The fix — local JWT verification via JWKS
```ts
const jwks = SUPABASE_URL
  ? createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`))
  : null;
```
Supabase issues **standard JWTs**, signed asymmetrically (ES256/RS256/EdDSA by default).
`createRemoteJWKSet` (from the `jose` library) fetches the project's **public** signing keys
once, caches them in-process, and verifies every subsequent token's signature **locally** —
no network call, no GoTrue dependency, for the overwhelming majority of requests. Because it's
asymmetric, only the *public* key is ever needed to verify — no shared secret exists to leak.

## The fallback — never weaker, only faster
```ts
/**
 * If local verification isn't possible or fails for any reason, we fall back
 * to the authoritative network check, so behaviour is never worse than
 * before and misconfiguration cannot lock doctors out. A forged token still
 * fails the network check, so the fallback never weakens security.
 */
```
**This is the single best sentence to quote in an interview about this code.** The rewrite
didn't trade correctness for speed — it added a fast path *in front of* the original
correctness guarantee, with the original network check kept as a fallback specifically so a
misconfiguration (bad env var, JWKS endpoint unreachable) degrades to "slow but correct"
rather than "fast but broken" or "everyone locked out."

## The in-process cache underneath it — and its scaling ceiling
```ts
// apps/api/src/middleware/auth.ts
const ensuredDoctors = new Set<string>();
```
Every verified doctor is remembered for the process's lifetime, so a `doctors` row is
ensured-to-exist **once** per doctor per process boot, not on every request — the same
in-process-state pattern as `backend-engineering-masterclass/BOOK_1`'s rate limiter, and it
carries the **identical scaling caveat**: correct for one instance, and a second instance
would re-verify each doctor's row independently on its own first request from them — harmless
here (an idempotent `upsert`, per the code's own comment: *"insert only if absent"*), but worth
recognizing as the same pattern, not a new one.

## Common mistakes
- **Verifying a JWT's claims without verifying its signature first** — reading a `sub` claim
  from an unverified token and trusting it as identity is a real, serious vulnerability;
  `jwtVerify` (used here) checks the signature *and* returns the decoded payload together,
  specifically so you can't accidentally use one without the other.
- **Not having a fallback when switching from network-verified to locally-verified auth** —
  the safe rewrite pattern here (fallback to the old check on any failure) is what makes this
  a genuinely production-safe migration, not just a faster one that risks new failure modes.
- **Confusing symmetric (HS256, needs `SUPABASE_JWT_SECRET`) and asymmetric (ES256/RS256,
  needs only public keys via JWKS) verification** — this repo supports both, correctly
  preferring the newer asymmetric default and only falling back to a shared secret for legacy
  projects still using HS256.

## Mental model
**The old code asked a stranger "is this ID real?" every single time, by phone, before letting
anyone through a door. The new code memorized what a real ID actually looks like once, and can
recognize a forgery on sight — with the phone number kept on hand for the rare case something
looks wrong.**

## Cheat sheet
```
supabase.auth.getUser(jwt) → network call to GoTrue, EVERY time. Correct but slow at scale.
createRemoteJWKSet + jwtVerify → local signature verification, cached public keys, no network
Always keep a network-verified fallback when moving to local verification — never weaker, only faster
ensuredDoctors cache → same in-process-state ceiling as any rate limiter/circuit breaker
```

## Exercises
1. Read `apps/api/src/lib/authToken.ts` in full. Diagram the decision tree: asymmetric key
   available → try JWKS; fails or unavailable → fall back to what, exactly?
2. Explain, in your own words, why `jwtVerify` returning both "valid" and "the payload"
   together is safer API design than two separate calls (verify, then separately decode).

---

# Part III — Database: RLS-Aware Design (Bridge to Book 2)

This repo's schema design is inseparable from its RLS strategy — 21 migrations, each adding
either a table or a policy, often both. Full RLS mechanics (policy syntax, the append-only
consent-log trigger, the service-role bypass as defence-in-depth) are Book 2's subject, and
already summarized as an interview answer in `RESUME_DEFENSE_PACK.md` claim 4. What belongs
here: **schema design decisions that only make sense once you know RLS exists.**

## Why every table needing per-doctor isolation has a `doctor_id` column
```sql
-- supabase/migrations/0003_sessions.sql (shape, not verbatim)
doctor_id uuid references doctors(id) not null
```
This isn't just a foreign key for referential integrity — it's the **exact column every RLS
policy on this table will filter by** (`doctor_id = auth.uid()`). Designing the schema with
that column present and indexed from the start is a decision made *for* RLS, not incidental to
it — a schema retrofitted for RLS later often needs a broader migration than one designed with
it in mind from day one.

## Common mistakes
- **Designing a schema first, bolting on RLS later** — often means adding indexes and columns
  retroactively that would have been free to include from the first migration.
- **Forgetting an index on the RLS filter column** — an RLS policy filtering on `doctor_id`
  with no index on `doctor_id` means every query pays a full scan cost on top of the policy
  check itself; ties directly to `BACKEND_FUNDAMENTALS.md` §4.1's indexing discussion.

## Exercise
Open any migration in `supabase/migrations/` that creates a new clinical-data table. Identify
the ownership column an RLS policy would filter on, and confirm (via `\d tablename` in Studio,
or reading the migration itself) whether it's indexed.

---

# Series Roadmap
- **Book 1 (this book)** — Architecture, Auth, Database, Migrations
- **Book 2** — RLS & Policies, Storage, Realtime, Edge Functions
- **Book 3** — Local Development, Production Deployment, Scaling, Security, Debugging
