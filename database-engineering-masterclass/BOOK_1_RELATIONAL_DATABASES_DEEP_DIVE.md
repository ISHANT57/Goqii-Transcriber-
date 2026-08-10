# Database Engineering Masterclass
## Book 1 — Relational Databases Deep Dive: PostgreSQL Internals, MySQL, SQLite

**Cross-reference:** indexing, transactions, isolation levels, and `EXPLAIN ANALYZE` are in
`BACKEND_FUNDAMENTALS.md` §4.1. SQL fundamentals and migrations are in `DATA_LAYER_MASTERY.md`.
This repo's own real Postgres/RLS architecture is in `supabase-engineering-masterclass`. **This
book covers what none of those do:** how Postgres's MVCC actually works underneath the
isolation levels you already know the names of, and two real comparison points — MySQL and
SQLite — this documentation set has never discussed, having stayed Postgres-only throughout.

---

## Production Story
A table gets `VACUUM`-related warnings in its logs, and a query that used to be fast is now
slow, despite no schema or index changes. **This is a genuinely Postgres-specific phenomenon**
— MVCC's own mechanism (Part I) is *why* this happens, and understanding it is the difference
between "restart the database and hope" and actually knowing what `VACUUM` is for and why
skipping it has a real, measurable cost.

---

# Part I — PostgreSQL's MVCC: What's Actually Happening Underneath Isolation Levels

## Why Postgres doesn't just lock rows for concurrent reads
`BACKEND_FUNDAMENTALS.md` already covers *what* Read Committed guarantees (a fresh snapshot
per statement). **MVCC (Multi-Version Concurrency Control) is *how*:** an `UPDATE` doesn't
overwrite a row in place — it writes a **new version** of the row and marks the old version as
superseded, keeping both around. A reader's transaction sees whichever version was current at
the time its snapshot was taken — **readers never block writers, and writers never block
readers**, because they're literally looking at different row versions, not contending for the
same lock.

## Why this means old row versions need active cleanup
Every `UPDATE` and `DELETE` leaves a **dead tuple** behind — the old row version, no longer
visible to any new transaction, but still physically occupying disk space until something
reclaims it. **`VACUUM`** is that reclaiming process — without it running regularly, dead
tuples accumulate indefinitely, tables bloat on disk, and — the Production Story's actual
mechanism — **index scans get slower**, because the index still has to skip over dead tuples
it encounters, even though they're invisible to any live query.

## `VACUUM FULL` vs. autovacuum — a real, practical distinction
Postgres runs **autovacuum** automatically in the background by default, triggered by a
table's dead-tuple ratio — usually sufficient. **`VACUUM FULL`** is a much heavier,
table-locking operation that physically rewrites the table to reclaim space at the OS level
(autovacuum reclaims space *within* the table's existing file for reuse, but doesn't shrink
the file on disk) — right for a rare, deliberate cleanup after a mass deletion, wrong to run
routinely given its locking cost.

## Common mistakes
- **Disabling or never tuning autovacuum** "because it seems to slow things down" — the
  opposite of the actual tradeoff; skipping it accumulates dead-tuple bloat that makes every
  future query slower, a cost that compounds rather than disappears.
- **Reaching for `VACUUM FULL` routinely** instead of trusting autovacuum for normal operation
  — pays a real table-lock cost for a problem regular autovacuum already handles adequately.
- **Not connecting "why is this query suddenly slow with no code changes" to table bloat** as
  a real, first-class hypothesis alongside "did the data grow" or "did statistics go stale."

## Mental model
**MVCC is Postgres keeping a full photo album instead of one photo it keeps erasing and
redrawing — every reader gets to look at whichever photo was current when they opened the
album, without anyone fighting over the one photo. `VACUUM` is the janitor who eventually
throws away photos nobody can possibly still be looking at.**

## Cheat sheet
```
MVCC → UPDATE/DELETE write a NEW row version, don't overwrite in place — readers/writers never block each other
Dead tuples → old row versions, invisible to new transactions, still occupying disk until VACUUMed
Autovacuum → automatic, routine, sufficient for normal operation
VACUUM FULL → heavy, table-locking, reserved for rare deliberate cleanup after mass deletion
```

## Exercise
For this repo's own `audio_chunks` table (real, frequently updated during a recording),
explain why its `UPDATE`-heavy access pattern makes it a genuinely reasonable candidate to
monitor for dead-tuple bloat, and what you'd check in `pg_stat_user_tables` to confirm autovacuum
is actually keeping up with it.

---

# Part II — MySQL: A Real Comparison Point

## InnoDB's locking model — the real, structural difference from Postgres's MVCC
MySQL's default engine, InnoDB, **also** implements MVCC — the concept isn't Postgres-exclusive.
**The real, practical difference worth knowing:** InnoDB's default isolation level is
**Repeatable Read** (not Postgres's Read Committed) — meaning a transaction's snapshot is taken
once, at the transaction's start, not refreshed per-statement — directly the opposite default
behavior from what `BACKEND_FUNDAMENTALS.md` already establishes as Postgres's real, sometimes-
surprising per-statement snapshot behavior. **The same isolation-level vocabulary, genuinely
different default behavior** — worth stating precisely if a comparison ever comes up.

## Replication — historically the more differentiating factor
MySQL's replication tooling (binary log-based) is historically simpler and more widely
supported across managed hosting than Postgres's WAL-based streaming replication — a real,
practical factor in MySQL's continued popularity for high-read-replica-count deployments,
though Postgres's own replication has matured substantially and this gap has narrowed
significantly in recent years.

## When MySQL is a real, defensible choice over Postgres
Existing team expertise, an existing MySQL-centric toolchain (WordPress and much of the PHP
ecosystem defaults to MySQL), or genuinely needing MySQL-specific replication tooling — **not**
because Postgres is somehow deficient; this repo's own choice of Postgres reflects Supabase's
own platform choice as much as any feature comparison, worth being honest about as a real,
non-technical driver of database choice in practice.

## Common mistakes
- **Assuming MVCC is Postgres-exclusive** — InnoDB implements it too; the real distinction is
  default isolation level and specific implementation details, not the underlying concept.
- **Treating "Postgres vs MySQL" as a technical superiority debate** rather than what it
  usually actually is in practice — team familiarity, ecosystem fit, and platform/hosting
  defaults, at least as much as any feature-by-feature comparison.

## Mental model
**Postgres and MySQL are both fluent in the same underlying language (relational SQL, MVCC-
based concurrency) — the real differences are more like regional dialects and defaults than a
fundamentally different way of thinking about data.**

## Cheat sheet
```
InnoDB → also MVCC-based. Default isolation: Repeatable Read (snapshot at transaction START, not per-statement)
Postgres default: Read Committed (fresh snapshot per STATEMENT) — genuinely different default behavior
MySQL's real edge, historically: simpler binary-log replication — this gap has narrowed significantly
Choice is often ecosystem/team/platform-driven, not a pure feature comparison
```

## Exercise
Explain precisely how the SAME query, run twice within one transaction, could return
different results under Postgres's default Read Committed but identical results under MySQL's
default Repeatable Read — walk through what each isolation level's snapshot timing actually
guarantees.

---

# Part III — SQLite: The Embedded Database

## What makes it genuinely architecturally different, not just "a smaller Postgres"
SQLite isn't a client-server database at all — **the database is a single file, and the
"server" is a library linked directly into your application process** — no separate process,
no network round trip, no connection pooling concern (`BACKEND_FUNDAMENTALS.md` §4.1's whole
pooling discussion simply doesn't apply, because there's no separate server process to
connect to at all).

## Where this is genuinely the right choice
Mobile/embedded apps (this repo's own `mobile/` shell could plausibly use SQLite for local,
offline-first data — a real, concrete application of exactly this repo's own architecture),
local development/testing (zero setup, no server to run), and any single-process application
where multi-client concurrent write access was never actually a requirement.

## The real limitation — concurrent writes
SQLite historically locks the **entire database file** during a write (older versions) —
newer SQLite (WAL mode) allows concurrent reads during a write, but genuinely concurrent
*writers* still serialize. **This is the actual reason it's wrong for this repo's real
multi-doctor, multi-request API** — many concurrent doctors writing session data
simultaneously is exactly the workload SQLite's single-writer model handles poorly, and
exactly why this repo correctly uses a real client-server database (Postgres via Supabase)
instead.

## Common mistakes
- **Choosing SQLite for a genuinely multi-client, concurrent-write server workload** — the
  direct mismatch this repo's own real architecture correctly avoids.
- **Dismissing SQLite as "just a toy database"** — it's the most widely deployed database
  engine in the world by installation count (embedded in essentially every mobile OS, browser,
  and countless applications) — genuinely production-grade for the single-process,
  embedded use case it's actually designed for.

## Mental model
**A client-server database (Postgres, MySQL) is a shared library everyone in a building calls
to borrow books, with a librarian coordinating who gets what. SQLite is a personal bookshelf
in one specific room — no coordination needed because, by design, it was never meant to serve
a building full of simultaneous, competing borrowers.**

## Cheat sheet
```
SQLite → embedded, single-file, no separate server process — connection pooling doesn't even apply
Right fit: mobile/embedded apps, local dev, genuinely single-process workloads
Wrong fit: multi-client concurrent-write servers (this repo's real API) — single-writer serialization
Most widely deployed DB engine by install count — genuinely production-grade for its actual use case
```

## Exercise
Argue for or against using SQLite for local, offline-first data storage in this repo's own
`mobile/` shell (per its real crash-safe recording discussion in `RESUME_DEFENSE_PACK.md`
claim 5) — what would it be storing, and does that workload's write-concurrency profile
actually fit SQLite's single-writer model?

---

# Series Roadmap
- **Book 1 (this book)** — Relational Databases Deep Dive
- **Book 2** — NoSQL & Caching
- **Book 3** — Scaling, Resilience & Operations
