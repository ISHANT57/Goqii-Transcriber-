# Supabase Engineering Masterclass
## Book 3 — Local Development, Production Deployment, Scaling, Security, Debugging

**Cross-references:** `PRODUCTION_OPERATIONS_MASTERY.md` owns general incident-response and
observability judgment — here it's applied specifically to Supabase's failure modes.
`BACKEND_FUNDAMENTALS.md` §4.1 owns connection pooling theory generally — here, Supabase's
specific pooler.

---

## Production Story
A doctor reports the app "just stopped working" at 2am. On-call pulls up logs and sees a wall
of `FATAL: too many connections` errors from Postgres — not from load, but because a
deployment earlier that day accidentally created a new database client on every request
instead of reusing one singleton. **This is a Supabase-specific failure mode**, and it's
entirely preventable by understanding one architectural fact this book covers: Postgres has a
genuinely low hard connection limit, and Supabase's pooler exists specifically to work around it.

## The Business Problem
Local development that "just works" and a production deployment that mysteriously doesn't are
usually separated by exactly the gaps this book covers: connection limits, RLS testing gaps
(a query that looks fine as the service-role key in local testing can behave completely
differently once RLS actually applies), and migration ordering. None of these show up until
production load or a real multi-user scenario exposes them.

---

# Part I — Local Development

## The CLI-driven workflow — this repo's real shape
```toml
# supabase/config.toml
[db] port = 54322
[studio] port = 54323
[local_smtp] port = 54324   # Inbucket — catches "sent" emails locally
```
The Supabase CLI spins up the **entire stack** locally via Docker — Postgres, PostgREST,
GoTrue, Studio, and a fake mail catcher (Inbucket, port `54324`) — so email-based auth flows
(magic links, OTP) can be tested **without sending real email**, by reading the "sent" message
directly from a local inbox UI.

## The real gotcha this repo's `seed.sql` documents explicitly
```sql
-- supabase/seed.sql
-- We intentionally DO NOT insert fake auth users here. `doctors.id` references
-- `auth.users(id)`, so any seeded doctor must correspond to a real Supabase
-- Auth user. To seed locally:
--   1. Sign in once via email OTP (Inbucket at http://localhost:54324 catches the mail).
--   2. Copy your auth user id from Studio (Authentication > Users).
--   3. Uncomment and adapt the block below with that id.
```
**This is a genuinely non-obvious local-dev trap, worth understanding precisely:** `auth.users`
is Supabase's own internal table, managed by GoTrue — you cannot simply `INSERT` a fake row
into it the way you'd seed any other table, because GoTrue owns that table's lifecycle (password
hashing, session tokens, etc.). Any application table with a foreign key to `auth.users(id)`
(this repo's `doctors.id`) **must** reference a real, actually-created auth user — which means
local seeding requires an actual sign-in flow first, not just a SQL insert. This repo's seed
file documents the workaround (Inbucket) directly in a comment rather than leaving a new
developer to discover the foreign-key error and guess why.

## `supabase db reset` — what it actually does
Drops the local database, replays **every migration in `supabase/migrations/` in order**, then
runs `seed.sql`. This is the actual test of whether your migrations are correctly ordered and
individually valid — a migration that only ever ran once, manually, against a database that
already had some other state, can hide a bug that `db reset` immediately exposes.

## Common mistakes
- **Trying to `INSERT` directly into `auth.users`** to fake a user — fights GoTrue's ownership
  of that table; use the sign-in-then-copy-the-id workflow this repo's own seed file documents.
- **Never running `supabase db reset`** and only ever applying new migrations incrementally
  locally — this can hide an ordering bug that only surfaces when someone else clones the repo
  fresh and every migration runs from zero for the first time.
- **Testing exclusively with the service-role key locally** and never exercising RLS as an
  actual authenticated (anon-key) user — a query that "works" in local testing via the
  RLS-bypassing key can behave completely differently once a real client hits it.

## Mental model
**Local Supabase is not a mock — it's the real stack, running on your machine.** That's both
its strength (what works locally really does reflect production behavior) and its trap (a
foreign key to `auth.users` is just as real locally as in production, so shortcuts that skip
GoTrue's actual auth flow will fail the same way in both places).

## Cheat sheet
```
supabase start          → boots the full local stack via Docker
supabase db reset         → replays ALL migrations + seed.sql from zero — the real correctness test
Inbucket (local_smtp port) → catches "sent" emails for testing magic-link/OTP flows without real email
auth.users → owned by GoTrue. Never INSERT directly — sign in for real, then reference the id.
```

## Exercises
1. Run `supabase db reset` locally (or trace through what it would do by reading every
   migration file in order). Confirm every migration is idempotent-safe or correctly ordered.
2. Follow this repo's own `seed.sql` comment instructions exactly: sign in via Inbucket, copy
   the real auth user id, seed one doctor row referencing it.

---

# Part II — Production Deployment

## The service-role client, configured specifically for a server, not a browser
```ts
// apps/api/src/lib/supabase.ts
export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
```
**Two options here are deliberately turned off, and knowing why matters:** `autoRefreshToken`
and `persistSession` exist because Supabase's client was originally designed for a **browser**,
where a user's session needs to survive page reloads and refresh automatically over time. A
server-side singleton client using the service-role key has **no user session at all** — it
authenticates as itself, with a key that doesn't expire the way a user's access token does —
so both browser-oriented behaviors are not just unnecessary but actively wrong to leave on (they'd
have the client trying to manage session state that doesn't apply to this context).

## Fail-fast configuration — the same pattern from `apps/api/src/lib/config.ts`
```ts
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn("[supabase] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing...");
}
```
Connects directly to `PRODUCTION_OPERATIONS_MASTERY.md`'s fail-fast discussion — this repo's
broader config validation (`loadConfig()`) is what actually enforces this at boot via
`process.exit(1)`; this file's own warning is a defensive belt-and-braces check specifically
for the Supabase client's construction path.

## Migrations in a deployment pipeline
`supabase db push` (or the CLI's migration deploy command) applies pending migrations to a
**linked** remote project — the same numbered files that ran locally, applied in the same
order, against production. **The real deployment discipline this implies:** never hand-edit
the production schema via Studio's UI as a shortcut — any schema change that isn't captured as
a migration file is invisible to the next person who runs `db reset` locally, and creates
permanent drift between what the migrations *say* the schema is and what it actually is.

## Common mistakes
- **Leaving `autoRefreshToken`/`persistSession` at their browser-oriented defaults** on a
  server-side client — harmless most of the time, but a real source of confusing behavior if
  ever debugged assuming browser-client semantics apply.
- **Manually editing schema via Studio in production** instead of writing a migration — the
  single most common cause of "works locally, broken in prod" schema drift.
- **Deploying a migration that hasn't been tested against a full `db reset` locally first** —
  ordering bugs invisible in incremental local development surface for the first time in
  production, which is exactly the worst place to discover them.

## Mental model
**A migration file is a contract between your local database and production's — deviate from
it in either direction (a manual Studio edit in prod, or skipping `db reset` locally) and the
contract silently breaks, discoverable only when someone hits the actual divergence.**

## Cheat sheet
```
autoRefreshToken: false, persistSession: false → correct for a server-side service-role client
Never hand-edit schema via Studio in production — always a migration file
supabase db push → applies pending migrations to the linked remote project, in order
```

## Exercise
Trace this repo's own deployment: confirm whether `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`
are documented in `turbo.json`'s `globalEnv` (per
`codebase-reverse-engineering-series/BOOK_2`), and explain what would happen at boot if one
were missing in a real Render deployment.

---

# Part III — Scaling

## Postgres's real, hard connection limit — the actual constraint this book opens with
Postgres forks an OS **process** per connection (`BACKEND_FUNDAMENTALS.md` §4.1) — genuinely
expensive, and capped low (often ~100 on a smaller instance tier). Every serverless function
invocation or naively-instantiated client that opens its own connection instead of reusing one
eats into that shared budget fast.

## Supabase's pooler (PgBouncer-based) — the fix
```toml
# supabase/config.toml (local — disabled by default for local dev)
[db.pooler]
enabled = false
pool_mode = "transaction"
```
**`transaction` mode**, specifically: a connection from the pool is held only for the duration
of a single transaction, then returned immediately — allowing far more logical "clients" than
Postgres's own hard connection limit would otherwise permit, because most of those clients
aren't holding a real connection at any given moment. **The tradeoff transaction mode
carries** (already flagged generally in `BACKEND_FUNDAMENTALS.md` §4.1): session-level features
— prepared statements that persist across queries, `LISTEN`/`NOTIFY` — don't work reliably
through a transaction-mode pooler, because the underlying connection can be handed to a
*different* logical client between transactions.

## This repo's actual scaling posture
A **singleton** client (Part II), reused across every request in one long-running process —
this repo doesn't hit the "too many connections" failure mode from the Production Story above
specifically *because* it never creates more than one real client. That failure mode is a real
risk primarily for **serverless** deployments (each invocation potentially opening its own
connection) — a genuine, concrete reason to understand *why* an always-on server process
(this repo's actual Render deployment) sidesteps a problem serverless architectures have to
solve deliberately with the pooler.

## Common mistakes
- **Creating a new Supabase client per request** instead of a module-level singleton — this
  is precisely the mistake that produces the Production Story's 2am incident.
- **Assuming the pooler is a free scaling upgrade with no tradeoffs** — transaction mode's
  session-feature limitations are real and occasionally surprising if you don't know to expect
  them.
- **Not knowing whether your own deployment model (serverless vs always-on) even needs the
  pooler** — an always-on singleton-client server, like this repo's, may not need it at all;
  reaching for it reflexively is unnecessary infrastructure for a problem you don't have.

## Mental model
**Postgres's connection limit is a small parking lot. A singleton client is one car that
parks once and stays. A serverless function creating a new client per invocation is a new car
arriving for every single customer — the pooler exists to let many customers efficiently
share a small number of actual parking spots, at the cost of nobody being guaranteed the same
spot twice.**

## Cheat sheet
```
Postgres connection limit → hard, low, process-per-connection
transaction-mode pooler → many logical clients share few real connections; loses session-level features
Singleton client, always-on server → often doesn't need the pooler at all (this repo's case)
Serverless / per-request client creation → the actual scenario the pooler exists to fix
```

## Exercise
Confirm this repo's `apps/api/src/lib/supabase.ts` client is instantiated exactly once at
module load (not inside a request handler). Explain, concretely, what would happen to
Postgres's connection count under load if it were moved inside `requireAuth` instead.

---

# Part IV — Security

## The security model, restated as a decision tree
```
Does this code use the service-role key?
  YES → RLS does NOT apply. Ownership/authorization must be enforced in application code.
  NO (anon key) → RLS is the ENTIRE authorization boundary for this connection.
```
**This single decision tree is the most important security fact in this entire series** — every
other security consideration (policy correctness, trigger enforcement) is downstream of
knowing which branch a given piece of code is actually on.

## Secrets, restated with Supabase specifics
The service-role key is functionally a **database superuser credential** — it deserves the
same handling as a raw database password, never the casual "just an API key" treatment.
`SUPABASE_JWT_SECRET` (Book 1, Part II) — only relevant for legacy HS256 projects — is
similarly sensitive; a leaked JWT secret lets anyone forge a valid-looking access token for
**any** user, which local (JWKS-based) asymmetric verification specifically avoids needing at
all for current-generation projects.

## Auditability — the append-only trigger, revisited as a security control
Book 2's `consent_log_immutable()` trigger isn't just a data-integrity feature — it's a
**security control against your own compromised credentials**. If the service-role key were
ever leaked, an attacker with it still cannot alter or delete consent records, because the
trigger enforces immutability against every role, not just external ones. This is defense in
depth in the truest sense: a control that remains effective even after a different control
(secret management) has already failed.

## Common mistakes
- **Treating the service-role key with the same casualness as a public API key** — it should
  be handled with the same rigor as a root database password, because functionally it is one.
- **Relying on RLS alone for a table your own service-role-authenticated code also writes
  to** — RLS provides zero protection against that code path; only application-level checks or
  triggers do.
- **Not having any control that survives a service-role key leak** — the append-only trigger
  pattern is the template: ask, for your most sensitive tables, "what would still protect this
  data even if our primary credential were compromised?"

## Mental model
**RLS protects the front door. The service-role key IS the master key. A trigger that applies
to every role, including the master key holder, is a safe bolted to the floor — even someone
holding every key in the building still can't remove it.**

## Cheat sheet
```
service-role key = database superuser credential. Treat it accordingly. NEVER in client code.
anon key = the ENTIRE authz boundary when used — RLS must be correct and complete.
A trigger, not RLS, is the only thing that protects data even from a leaked service-role key.
```

## Exercise
For this repo's `consent_log` and `sessions` tables, identify which one has a trigger-level
"survives a leaked service-role key" protection and which one relies on RLS + application code
alone. Is that difference deliberate, given what each table represents?

---

# Part V — Debugging

## The RLS debugging technique — impersonation via Studio
The single most useful Supabase-specific debugging tool: Studio's SQL editor lets you run a
query **as a specific role/user**, letting you directly observe what a real authenticated
client would actually see — rather than guessing from reading policy SQL, or debugging through
five layers of application code first.
```sql
SET request.jwt.claims = '{"sub": "the-doctor-uuid-here"}';
SELECT * FROM patients; -- now filtered exactly as that doctor would see it
```

## Diagnosing "works with service-role, fails for a real user" — the most common real bug class
The systematic check, in order: (1) is RLS even enabled on the table? (2) does a policy exist
for the specific operation being attempted (`SELECT` vs `INSERT` are separate policies, Part I)?
(3) does the policy's condition actually match — test the exact `USING`/`WITH CHECK` expression
directly via the impersonation technique above, rather than assuming it's correct from reading
it.

## Connection-limit incidents — recognizing the Production Story's actual signature
`FATAL: too many connections` (or the pooler's own excess-connections error) in logs, correlated
with a recent deployment change — the fix-diagnosis order from Part III: confirm the client is
genuinely a singleton, not instantiated per-request; if it must be created per-invocation
(serverless), confirm the pooler is actually enabled and in the correct mode for that pattern.

## Common mistakes
- **Debugging an RLS issue purely by reading policy SQL** instead of using Studio's
  impersonation to directly observe actual query results as that role — far slower and more
  error-prone than just running the real query.
- **Assuming a connection-limit error is a load/traffic problem** before checking whether the
  actual cause is a client-instantiation bug (new client per request) — a much more common real
  cause than genuine traffic volume for a system this repo's size.

## Mental model
**Don't debug RLS by reasoning about the policy — debug it by becoming the user, via
impersonation, and just running the query.** The database's actual answer is always more
trustworthy than your mental simulation of what the policy should do.

## Cheat sheet
```
SET request.jwt.claims = '{"sub": "..."}'  → impersonate a user in Studio's SQL editor
RLS debug order: enabled? → policy exists for THIS operation? → condition actually matches?
"too many connections" → check for per-request client creation FIRST, before assuming load
```

## Exercises
1. Using Studio's impersonation technique, confirm that a doctor's RLS policies genuinely
   prevent them from seeing another doctor's patients — don't just read the policy, run it.
2. Write the systematic three-step check (from this part) as a runbook entry you could hand to
   an on-call engineer who's never seen this repo before, for diagnosing "a user reports they
   can't see their own data."

---

# Series Complete
- Book 1 — Architecture, Auth, Database, Migrations
- Book 2 — RLS & Policies, Storage, Realtime, Edge Functions
- **Book 3 (this book)** — Local Development, Production Deployment, Scaling, Security, Debugging
