# Database Engineering Masterclass
## Book 3 — Scaling, Resilience & Operations

**Cross-reference:** sharding strategies (range/hash/directory-based, the cross-shard-query
tax) are fully covered in `system-design-engineering-masterclass` Book 3 Part II — not
repeated here. This book draws the precise **partitioning vs. sharding** distinction that file
doesn't, goes deeper on replication mechanics, and — the best real grounding in this entire
volume — walks through this repo's own actual backup script.

---

## Production Story
A junior engineer, asked "does this database scale," answers "yes, we partition it." An
interviewer asks a follow-up: "so each partition lives on a different server?" — and the
engineer realizes they'd actually described **partitioning** (splitting one table within one
database instance) while believing they'd described **sharding** (splitting data across
multiple database *instances*). **These are genuinely different techniques, often conflated,**
and the confusion is common enough that precisely distinguishing them, unprompted, is a real
signal in an interview.

---

# Part I — Partitioning vs. Sharding: The Precise Distinction

## Partitioning — splitting one table, still one database instance
```sql
CREATE TABLE sessions (
  id uuid, created_at timestamptz, ...
) PARTITION BY RANGE (created_at);

CREATE TABLE sessions_2026_01 PARTITION OF sessions
  FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
```
The table is logically one table (queries against `sessions` transparently span all its
partitions) but physically stored as separate underlying tables — **still on the same
database server**, still within the same instance's connection pool and transaction
guarantees. Real benefit: a query filtered to a specific date range only scans the relevant
partition(s), not the entire table — and old partitions can be dropped or archived wholesale
(deleting an entire partition is far cheaper than a row-by-row `DELETE` on the same volume of
data).

## Sharding — splitting data across multiple database *instances*
Covered in full in `system-design-engineering-masterclass` Book 3 Part II — genuinely
different servers, each holding a subset of the data, with the cross-shard-query tax that
implies. **The precise distinction, stated once, clearly:** partitioning is an
**intra-instance** optimization (still one database, one set of transaction guarantees);
sharding is an **inter-instance** scaling strategy (multiple databases, cross-shard
transactions become genuinely hard — Book 1 of `system-design-engineering-masterclass`'s
consensus/2PC discussion).

## Why this repo hasn't needed either, and precisely where it would
`docs/FUTURE_SCALING.md` never mentions partitioning or sharding at any tier it names — its
own honest 1,000,000-user ceiling is addressed via **read replicas** (Part II) and horizontal
API scaling, not table partitioning or database sharding. **Partitioning would become worth
considering first** (much cheaper to adopt than sharding, since it doesn't require multiple
instances) — specifically for a table like `audio_chunks` or `transcripts` growing large
enough that date-range partitioning would measurably speed up common queries and simplify
old-data archival, well before sharding's much heavier cross-instance complexity is warranted.

## Common mistakes
- **Using "partition" and "shard" interchangeably** — the Production Story's exact confusion;
  precise about which one you mean is a real, low-cost interview signal.
- **Reaching for sharding before considering whether partitioning alone would solve the actual
  problem** — partitioning is a strictly cheaper, less operationally complex first step for
  many of the same performance/archival goals sharding also addresses.

## Mental model
**Partitioning is reorganizing one very large filing cabinet into labeled drawers — still one
cabinet, easier to search and easier to empty out a whole drawer at once. Sharding is buying
several separate filing cabinets and putting some files in each — now you need to remember
(or look up) which cabinet has what before you can even start searching.**

## Cheat sheet
```
Partitioning → ONE database instance, table split into physical sub-tables, transparent to queries
Sharding → MULTIPLE database instances, data split across them — the cross-shard-query tax applies
Partitioning is cheaper, simpler, and often solves the same performance/archival goal FIRST
This repo → neither needed yet, per FUTURE_SCALING.md — but partitioning is the more plausible near-term step
```

## Exercise
Design a range-partitioning scheme for this repo's own `audio_chunks` table, partitioned by
`created_at` month. Explain specifically how this would speed up a query for "chunks from the
last 7 days" and how it would simplify a hypothetical data-retention policy deleting audio
older than 2 years.

---

# Part II — Replication: Beyond the One-Line Mention

## Leader-follower (primary-replica), the standard model
One **primary** accepts all writes; one or more **replicas** receive a continuous stream of
changes (via WAL shipping in Postgres, binary log shipping in MySQL) and serve read traffic.
**The real mechanism worth understanding precisely:** replicas apply the primary's changes
**asynchronously** by default — there's a real, measurable **replication lag** between when a
write commits on the primary and when it's visible on a replica.

## The read-your-writes problem — a real, concrete consequence of lag
A user submits a form (write, goes to the primary), the page immediately re-fetches to show
the result (read, might hit a lagging replica) — and briefly sees **stale data**, or even a
"not found," despite having just successfully written it moments ago. **Real mitigations:**
route a read immediately following a write to the primary specifically (a "read-your-writes"
routing rule), or use **synchronous replication** for the specific case where this matters
(at a real cost: the write doesn't commit until the replica confirms receipt too, trading
latency for the stronger guarantee).

## Synchronous vs. asynchronous replication — the actual tradeoff
- **Asynchronous** (the common default) — primary commits and returns immediately, replicas
  catch up when they can. Fast writes, real risk of losing the most recent writes if the
  primary fails before replicating them.
- **Synchronous** — primary waits for at least one replica to confirm before committing.
  Stronger durability guarantee, real latency cost on every write, and the replica becoming
  unavailable can block writes entirely unless carefully configured with a fallback.

## Common mistakes
- **Assuming a read replica is always instantly consistent with the primary** — the
  read-your-writes problem is a real, common production surprise for teams that haven't
  internalized default async replication's actual lag.
- **Choosing synchronous replication reflexively "for safety"** without weighing its real
  write-latency cost against how much the specific data actually needs that guarantee.

## Mental model
**Asynchronous replication is mailing someone a copy of your diary a little while after you
write in it — usually fine, but there's a real window where their copy is out of date.
Synchronous replication is waiting on the phone until they confirm they've received and read
the new page before you consider the entry actually "written" — safer, and you're stuck
waiting on the phone every single time.**

## Cheat sheet
```
Leader-follower → primary accepts writes, replicas stream changes, serve reads
Replication lag → real, measurable delay before a write is visible on a replica (async, by default)
Read-your-writes problem → route the immediate post-write read to the PRIMARY specifically
Synchronous replication → stronger guarantee, real per-write latency cost, a real tradeoff not a free upgrade
```

## Exercise
For this repo's own hypothetical future read-replica tier (`FUTURE_SCALING.md`'s 100,000-user
mark), identify one specific real read path (e.g., "did my note just get finalized") where
the read-your-writes problem would create a genuinely confusing user experience, and design
the specific routing rule that would fix it.

---

# Part III — Backup & Disaster Recovery: This Repo's Real Script, Examined

## RPO and RTO — the two numbers every backup strategy is actually optimizing
- **RPO (Recovery Point Objective)** — how much data can you afford to lose, measured in
  time? "We back up nightly" means an RPO of up to 24 hours — anything written since the last
  backup is genuinely at risk on a disaster.
- **RTO (Recovery Time Objective)** — how long can the system be down while you actually
  restore? A backup that takes 6 hours to restore has a 6-hour RTO, regardless of how recent
  the backup itself was.

## This repo's own real backup script, quoted and examined
```js
// scripts/backup.mjs
/**
 * PROBLEM IT SOLVES: this repo previously had zero backup/disaster-recovery
 * story of any kind... Supabase's own dashboard provides daily backups on
 * paid plans (not the free tier this project runs on)... without this
 * script, a bad migration, an accidental mass-delete, or a lost Supabase
 * project would have NO recovery path at all.
 *
 * WHY A MANUAL/SCRIPTED EXPORT IS THE RIGHT SCOPE FOR A FREE-TIER PROJECT:
 * point-in-time recovery (PITR) requires a paid Supabase plan and streams
 * WAL continuously — genuinely more than this project needs today. A
 * periodic full-table JSON export is the free-tier-appropriate equivalent...
 *
 * EVOLUTION TO PRODUCTION: move to Supabase's Pro plan for automatic daily
 * backups + PITR, or (self-hosted Postgres) a real pg_dump/WAL-archiving
 * setup — replace this script's role with the platform's own backup
 * product rather than growing this into a bespoke backup system.
 */
```
**This is a genuinely exemplary piece of engineering documentation, worth breaking down
precisely:**

1. **It names the actual RPO its own design accepts.** A daily-scheduled export (per the
   paired `.github/workflows/backup.yml`) means an RPO of up to 24 hours — the comment doesn't
   hide this; it explains *why* that RPO is an acceptable, deliberate tradeoff for a free-tier
   project, not an oversight.
2. **It explains what a "better" solution (PITR) would cost**, and why that cost isn't
   justified yet — the same "don't build infrastructure the current numbers don't demand"
   discipline as `FUTURE_SCALING.md` and `docs/DESIGN_DECISIONS.md`'s Redis-removal story,
   applied to backup strategy specifically.
3. **It explicitly states its own obsolescence plan** — "replace this script's role with the
   platform's own backup product," rather than letting a stopgap silently calcify into
   permanent bespoke infrastructure nobody planned to retire.
4. **The `backups/` directory is gitignored, with the reason stated inline** — "these exports
   contain patient data and must never be committed" — a direct, correct application of
   `security-engineering-masterclass`'s data-protection principles to the backup artifact
   itself, not just the live database.

## Common mistakes
- **Having no backup strategy at all** — exactly what this repo's own script's opening comment
  says was true before it existed; "we'll add it later" is a real, common gap that persists
  until an actual incident forces the question.
- **Never testing a restore** — a backup that's never been restored from is an unverified
  claim, not a real safety net; the actual test is "can we successfully restore from this,"
  not just "does the export script run without error."
- **Committing backup exports to git** — this repo's own script explicitly avoids this; a real,
  common mistake elsewhere, especially for data containing anything sensitive.

## Mental model
**A backup strategy's real quality isn't measured by having one — it's measured by knowing,
precisely, what RPO and RTO it actually delivers, and having an honest, stated plan for when
that's no longer good enough** — exactly what this repo's own script does, in its own comments,
better than most production systems ever bother to write down.

## Cheat sheet
```
RPO → how much data can you afford to LOSE (time since last backup)
RTO → how long can you afford to be DOWN while restoring
This repo's real backup.mjs → accepts a ~24h RPO deliberately, states its own upgrade path to PITR
NEVER commit backup exports containing sensitive data — this repo's own script gitignores backups/
An untested restore is an unverified claim, not a real safety net
```

## Exercise
Using this repo's real `scripts/backup.mjs` and its paired `.github/workflows/backup.yml`,
write the actual restore procedure — the steps you'd take, in order, to recover this repo's
database from the most recent JSON export after a hypothetical mass-delete incident. What's
the realistic RTO for this specific procedure?

---

# Part IV — Database Reverse Engineering: Schema Archaeology

> Distinct from `codebase-reverse-engineering-series`, which covers reading unfamiliar *code*.
> This is specifically: given a **live database with no documentation**, how do you understand
> its actual structure and meaning?

## The investigation order
1. **List every table and its row counts** — immediately tells you what's actually in active
   use versus a long-abandoned, empty table nobody cleaned up
2. **Read foreign keys** — the schema's own, enforced map of real relationships; more
   trustworthy than any external documentation, since a foreign key constraint can't drift out
   of sync with reality the way a wiki page can
3. **Check for a migrations table/history** (`supabase_migrations`, or Rails/Django-style
   migration tracking) — if present, it's the closest thing to a real changelog of *why* the
   schema looks the way it does, in the exact order changes happened
4. **Look for naming conventions that hint at soft-deleted or denormalized data** —
   `deleted_at`, `is_active`, `_cache`/`_snapshot` suffixed columns all signal a design decision
   worth understanding before writing a query against that table
5. **Sample actual data**, not just the schema — a column's *declared* type and its *actual*
   observed values can diverge in ways only real data reveals (a `status` column with an
   enum-like set of values never formally constrained as an enum, for instance)

## Common mistakes
- **Trusting external documentation over the schema itself** when they disagree — exactly the
  same "code doesn't lie, docs can" instinct from `codebase-reverse-engineering-series`,
  applied to database schemas specifically.
- **Not checking row counts before assuming a table matters** — a table with zero or ancient
  rows is a real signal it's legacy/unused, the schema-level equivalent of this repo's own
  `apps/worker/` "do not use" folder.

## Mental model
**A live database's actual foreign keys and real data are more honest than any wiki page about
it will ever be — read the schema the way you'd read a repository's real CI pipeline over its
README, per `codebase-reverse-engineering-series`' own core lesson, just one layer further
into the data itself.**

## Cheat sheet
```
Row counts first → distinguishes active tables from abandoned/legacy ones instantly
Foreign keys → the schema's own enforced, trustworthy map of real relationships
Migration history (if present) → the closest thing to a real changelog of WHY, in order
Sample real data, not just declared types → actual observed values can diverge from the schema's promise
```

## Exercise
Without reading `docs/`, use only `supabase/migrations/`'s file list and a mental "read them
in order" pass to reconstruct this repo's actual table relationships from scratch — then
verify your reconstruction against `supabase-engineering-masterclass` Book 1's real coverage
of the same schema.

---

# Series Complete
- Book 1 — Relational Databases Deep Dive
- Book 2 — NoSQL & Caching
- **Book 3 (this book)** — Scaling, Resilience & Operations
