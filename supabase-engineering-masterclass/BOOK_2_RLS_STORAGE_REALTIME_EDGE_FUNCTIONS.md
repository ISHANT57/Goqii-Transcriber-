# Supabase Engineering Masterclass
## Book 2 — RLS & Policies, Storage, Realtime, Edge Functions

**Cross-reference:** `RESUME_DEFENSE_PACK.md` claim 4 is the interview-answer version of this
repo's RLS strategy. This book is the deeper technical version — real policy SQL, the
`USING`/`WITH CHECK` distinction most people get wrong, and a genuinely clever storage
abstraction this repo ships. Realtime and Edge Functions are **not used in this repo** —
flagged 🌐, taught as general Supabase capability, not claimed as lived experience.

---

## Production Story
A junior engineer adds a new `notes` table, forgets to enable RLS on it, and ships. Six weeks
later, a security audit (or worse, an actual incident) finds that **any authenticated user with
the anon key can read every doctor's clinical notes** — because Postgres's default is "no RLS,
full access to any role with a grant," and a table with RLS disabled behaves exactly like one
with no security at all, silently, with no error, no warning, nothing in the logs to suggest
anything is wrong until someone actually queries it as an unintended user.

## The Business Problem
RLS is the difference between "the database enforces isolation" and "the application code
enforces isolation, and hopefully every code path remembers to." For a clinical product, a
cross-doctor data leak isn't a bug report — it's a compliance incident with real legal and
reputational cost. RLS exists specifically to make that failure mode require an *explicit,
auditable database policy* to be missing, rather than a single forgotten `if` statement
somewhere in application code.

---

# Part I — RLS & Policies: Real Syntax, Real Gotchas

## The core mechanism
```sql
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;

CREATE POLICY patients_select_own ON patients
  FOR SELECT USING (doctor_id = auth.uid());
```
`ENABLE ROW LEVEL SECURITY` alone, with **zero policies**, denies all access by default —
Postgres's actual behavior is fail-closed, not fail-open, once RLS is turned on for a table.
`auth.uid()` is a Postgres function Supabase provides that reads the current request's JWT
`sub` claim — this is *why* RLS composes cleanly with Supabase Auth: the same JWT that
authenticated the request is directly available inside every RLS policy's SQL.

## `USING` vs `WITH CHECK` — the distinction most people get wrong
**Real production example, quoted exactly:**
```sql
-- supabase/migrations/0010_rls.sql
CREATE POLICY patients_select_own ON patients
  FOR SELECT USING (doctor_id = auth.uid());

CREATE POLICY patients_insert_own ON patients
  FOR INSERT WITH CHECK (doctor_id = auth.uid());

CREATE POLICY patients_update_own ON patients
  FOR UPDATE USING (doctor_id = auth.uid()) WITH CHECK (doctor_id = auth.uid());
```
- **`USING`** — filters which **existing rows** a statement can see/touch. Applies to
  `SELECT`, `UPDATE`, `DELETE`.
- **`WITH CHECK`** — validates **new or modified row values** before they're written. Applies
  to `INSERT`, and to `UPDATE` (checking the row *after* the change).
- **`UPDATE` needs both**, exactly as shown above: `USING` decides which rows you're even
  allowed to attempt updating; `WITH CHECK` prevents the update from *changing* `doctor_id` to
  someone else's ID — without `WITH CHECK`, a doctor could `UPDATE patients SET doctor_id =
  'someone-elses-id'` on their own row and effectively give it away (or worse, depending on
  what else the policy set allows), since `USING` alone only gates the *starting* row, not the
  *resulting* one.

## The `SELECT`-vs-`INSERT` policy split — why 4 policies instead of 1
This repo defines **separate** policies per operation (`_select_own`, `_insert_own`,
`_update_own`, `_delete_own`) rather than one blanket policy — this is deliberate, not
verbosity for its own sake: each operation can have genuinely different rules (perhaps deletes
should never be allowed at all for a clinical table — no `_delete_own` policy means deletes
are simply denied, by omission, which is itself a real and correct design choice for some
tables).

## The append-only trigger — enforcement beyond what RLS alone can do
**Real production example:**
```sql
-- supabase/migrations/0009_consent_log.sql
CREATE OR REPLACE FUNCTION consent_log_immutable() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'consent_log is append-only: UPDATE and DELETE are not permitted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_consent_log_immutable
  BEFORE UPDATE OR DELETE ON consent_log
  FOR EACH ROW EXECUTE FUNCTION consent_log_immutable();
```
**Why this exists in addition to RLS, not instead of it:** a database trigger fires for **every
role**, including the service-role key — which, as Book 1 established, **bypasses RLS
entirely**. This repo's API connects with the service-role key, meaning RLS policies alone
would do *nothing* to stop the API's own code from editing a consent record if a bug ever
tried to. The trigger is the actual enforcement mechanism for "this table is genuinely
append-only" — RLS protects against unauthorized *external* access; the trigger protects
against *any* access, including the application's own privileged connection, which is exactly
the right tool for a legal audit-trail requirement (IT Act 2000 §5, per this repo's
compliance needs) where "the code has a bug" cannot be an acceptable excuse for a mutated log.

## Common mistakes
- **Enabling RLS but writing incomplete policies** — a table with RLS on and only a `SELECT`
  policy silently denies all `INSERT`/`UPDATE`/`DELETE`, which can look like "the app is
  broken" rather than the actual cause (a missing policy) if you don't know to check.
- **Using `USING` where `WITH CHECK` was needed on an `UPDATE` policy** — exactly the
  ownership-transfer bug above.
- **Assuming RLS protects the service-role connection** — it never does; anything requiring
  protection even from your own backend's bugs needs a trigger or an application-level
  invariant, not RLS alone.
- **Forgetting to `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`** after creating policies — the
  policies exist but do nothing until RLS is actually turned on for that table; a genuinely
  easy step to miss in a rushed migration.

## Mental model
**RLS is a bouncer checking IDs at the door for everyone who isn't holding the master key. The
append-only trigger is a rule painted directly onto the wall that applies even to the person
holding the master key.** Different enforcement layers, for different threat models — external
unauthorized access vs. your own code's bugs.

## Cheat sheet
```
ENABLE ROW LEVEL SECURITY, zero policies → denies ALL access by default (fail-closed)
USING     → filters which EXISTING rows a statement can touch (SELECT/UPDATE/DELETE)
WITH CHECK → validates NEW/MODIFIED row values (INSERT, and UPDATE's result)
UPDATE needs BOTH — USING gates the start row, WITH CHECK gates the result
A trigger, not RLS, is what protects a table even from your own service-role connection
```

## Exercises
1. Read every `CREATE POLICY` in `supabase/migrations/0010_rls.sql`. For any table missing a
   `_delete_own` policy, explain whether that's a deliberate "deletes never allowed" design or
   a gap worth flagging.
2. Write the RLS policy that would let a doctor `UPDATE` their own patient's `name` field but
   NOT reassign `doctor_id` to someone else — confirm your `WITH CHECK` clause actually
   prevents the reassignment.

---

# Part II — Storage: A Real Provider Abstraction

## Real production example — this repo's `SupabaseStorageProvider`
```ts
// apps/api/src/lib/storageProvider.ts
class SupabaseStorageProvider implements StorageProvider {
  async uploadStream(path: string, data: NodeJS.ReadableStream, contentType: string) {
    // storage-js accepts a Node ReadableStream directly as the upload body
    // and streams it (fetch with duplex: "half") rather than buffering it
    // into memory first — this is what makes uploadStream() actually bounded.
    ...
  }
}
```
**Two real architectural decisions here, both worth understanding, not just quoting:**

1. **This is the same Strategy pattern as the ASR provider abstraction**
   (`OOD_LLD_MASTERY.md`) — `StorageProvider` is an interface; `SupabaseStorageProvider` is
   one concrete implementation. The comment at the top of the file states the actual
   motivation directly: *"Replaces direct `supabase.storage.from(bucket)` calls previously
   scattered across processor.ts, routes/sessions.ts, and lib/deletion.ts"* — the abstraction
   didn't exist for its own sake; it existed because storage calls were duplicated
   inconsistently across three files, and centralizing them behind one interface fixed that.
2. **`uploadStream` deliberately avoids buffering the whole file into memory.** Supabase's
   storage client accepts a real Node `ReadableStream` and streams it over HTTP using
   `duplex: "half"` — meaning a large audio file's memory footprint during upload stays
   **bounded**, not proportional to the file's total size. This is the same memory-discipline
   instinct behind this repo's chunk-download-in-order generator (documented in
   `RESUME_DEFENSE_PACK.md`'s queue claim) — streaming instead of buffering, applied at the
   storage layer this time.

## Signed URLs — the actual security model for private files
```ts
async getSignedUrl(path: string, ttlSeconds: number): Promise<string> {
  const { data, error } = await supabase.storage.from(this.bucket).createSignedUrl(path, ttlSeconds);
  ...
}
```
A private storage bucket has **no public URL** — `createSignedUrl` generates a
**time-limited**, cryptographically-signed URL that grants temporary access to one specific
object, without needing the requester to be authenticated against Supabase directly. This is
the standard pattern for letting a browser download a private file (a patient's audio
recording) without ever exposing the service-role key or making the bucket itself public.
**The `ttlSeconds` parameter is a real security decision** — too long, and a leaked URL grants
access far longer than intended; too short, and legitimate slow downloads fail mid-transfer.

## "Best-effort by contract" — a deliberate error-handling decision
```ts
async remove(paths: string[]): Promise<void> {
  ...
  // Best-effort by contract (StorageProvider's doc comment) — a missing
  // object must not block whatever DB cleanup already completed.
  if (error) console.warn(`[storage] remove failed for ${paths.length} path(s):`, error.message);
}
```
**Notice this method logs on failure but does not `throw`** — a deliberate choice, stated as
part of the interface's own contract. If a database row's associated deletion already
succeeded, a *storage* removal failure shouldn't roll back or block that — the two operations
have different failure tolerances, and the code is explicit about which one is allowed to fail
silently (with a log) versus which one must fail loudly (`upload`/`download` both throw on
error). **Recognizing this as a deliberate asymmetry, not inconsistency, is the actual skill**
— every method in this class was given a failure policy on purpose, not by accident.

## Common mistakes
- **Buffering an entire file into memory before uploading** — the default naive approach, and
  exactly what `uploadStream`'s comment explains this repo avoided.
- **Making a storage bucket public** when signed URLs would serve the same need with real
  access control — a genuinely common real mistake, since "public bucket" is often the easiest
  path in a tutorial but wrong for anything containing private data.
- **Treating every storage operation's errors identically** (all-throw or all-swallow) instead
  of deciding per-operation, as this repo's own `remove()` vs `upload()` asymmetry
  demonstrates, which failures are safe to degrade gracefully from.

## Mental model
**A signed URL is a physical key cut for one specific lock, that stops working after a timer
runs out — handing someone the URL is handing them the key, not the address of your house.**

## Cheat sheet
```
uploadStream + duplex:"half" → bounded memory during upload, not proportional to file size
createSignedUrl(path, ttl) → temporary, scoped access to ONE private object
Storage abstraction (StorageProvider) → same Strategy pattern as the ASR provider
Decide per-operation whether a failure should throw or log-and-continue — don't default to one
```

## Exercises
1. Read `packages/shared/src/storage/StorageProvider.ts`'s interface definition. For each
   method, state whether it throws or degrades gracefully on failure, and whether that's the
   right choice for what the method does.
2. Calculate a reasonable `ttlSeconds` for a signed URL serving a 20-minute audio file to a
   doctor reviewing a session — justify your number against both usability (slow connections)
   and security (minimizing exposure window).

---

# Part III — Realtime 🌐 Not used in this repo

## What it is
A WebSocket layer that streams three kinds of events to subscribed clients: **Postgres
Changes** (INSERT/UPDATE/DELETE on a table, filtered by RLS — a client only receives change
events for rows it could actually `SELECT`), **Broadcast** (ephemeral pub/sub messages, not
backed by table writes — for things like cursor positions or typing indicators), and
**Presence** (tracking which clients are currently connected to a given "room").

## Why it's architecturally elegant, even though this repo doesn't use it
Postgres Changes works by reading the database's own **write-ahead log (WAL)** — the same
mechanism Postgres uses internally for replication — rather than polling. This means **RLS
applies to realtime subscriptions automatically**, for free: a client subscribed to `sessions`
only receives change events for sessions their own RLS policies would let them `SELECT`
directly. This is a direct architectural consequence of Part I — RLS being enforced at the
database layer means every *consumer* of that data, including a WebSocket stream, inherits the
same security model without needing to reimplement it.

## Why this repo doesn't use it — a real, inferable architectural reason
This repo's transcript/note pipeline is asynchronous (a job runs in the background, per
`RESUME_DEFENSE_PACK.md` claim 1) and the frontend currently polls a status endpoint every 4
seconds (per `authToken.ts`'s own comment about the hot path) rather than subscribing to
realtime changes. **A defensible reason to prefer polling over Realtime at this scale:**
polling is simpler to reason about, needs no persistent WebSocket connection management, and
at a 4-second interval for a small number of concurrent doctors, the "real-time" latency
Realtime would buy isn't the bottleneck — the actual ASR/LLM processing time is. Realtime
would earn its complexity at a much higher concurrent-user count, or for a feature genuinely
needing sub-second updates (a live transcript streaming in as it's generated, for instance).

## Common mistakes
- **Reaching for Realtime by default "because it's real-time"** without checking whether
  polling at a reasonable interval already meets the actual UX requirement — the same
  "don't add infrastructure the problem doesn't need" instinct from `OOD_LLD_MASTERY.md`.
- **Subscribing to a table's changes without considering RLS** — a subscription automatically
  respects RLS, which is usually what you want, but surprises people expecting to see
  *everyone's* changes when testing as an admin-like role.

## Cheat sheet
```
Postgres Changes → reads the WAL, RLS applies automatically to subscribers
Broadcast → ephemeral pub/sub, not backed by table writes
Presence → tracks connected clients in a "room"
Polling vs Realtime → a real tradeoff; polling wins when latency requirements are loose
```

## Exercise
Design what this repo's transcript-status polling would look like rewritten with Realtime
instead — which table would the frontend subscribe to, and what RLS policy already in Part I
would automatically scope that subscription correctly?

---

# Part IV — Edge Functions 🌐 Not used in this repo

## What they are
Deno-based serverless functions, deployed close to the user (edge locations), callable via
HTTP or invoked by database webhooks/triggers. Unlike this repo's own background-job pattern
(a Postgres table polled by a long-running Node process), an Edge Function is **stateless,
short-lived, and scales to zero** — no persistent process to keep alive at all.

## When they'd genuinely fit this repo's architecture
A plausible, defensible use case: a **database webhook** firing an Edge Function on
`INSERT INTO sessions` to kick off a lightweight validation or notification step — closer to
the database than this repo's current Express API, and avoiding a full round-trip to a
separate always-on service for something small and stateless. **Not** a fit for the actual
ASR/LLM processing itself — that work is long-running, benefits from this repo's existing
retry/circuit-breaker infrastructure, and Edge Functions' execution time limits make them a
poor fit for genuinely long-running background work.

## Common mistakes
- **Choosing Edge Functions for long-running work** — they have execution time limits, and
  forcing a long ASR/LLM call into that model fights the platform rather than using it well.
- **Duplicating logic between an Edge Function and the main API** instead of recognizing when
  a task belongs in one or the other — Edge Functions fit small, stateless, latency-sensitive
  triggers; a full backend service fits stateful, long-running, retry-needing work.

## Cheat sheet
```
Edge Functions → Deno, stateless, scale-to-zero, execution-time-limited
Fit: small stateless triggers (webhooks, lightweight validation)
Poor fit: long-running work (this repo's own ASR/LLM pipeline stays in the main API, correctly)
```

## Exercise
Sketch (pseudocode, no need to deploy) an Edge Function triggered by a database webhook on
`INSERT INTO consent_log`, that sends a notification. Explain why this is a better architectural
fit for an Edge Function than for this repo's own polling-based job queue.

---

# Series Roadmap
- Book 1 — Architecture, Auth, Database, Migrations
- **Book 2 (this book)** — RLS & Policies, Storage, Realtime, Edge Functions
- **Book 3** — Local Development, Production Deployment, Scaling, Security, Debugging
