# Database Engineering Masterclass

**Cross-references, heavy for the overlapping topics:** `BACKEND_FUNDAMENTALS.md` §4.1 owns
indexing, transactions/isolation levels, and query-plan reading. `DATA_LAYER_MASTERY.md` owns
SQL fundamentals, migrations, and the ORM comparison. `supabase-engineering-masterclass` owns
this repo's real Postgres/RLS/Storage architecture in depth. `system-design-engineering-
masterclass` Book 3 already covers sharding strategies in full. **None of that repeated here.**

**Genuinely new territory:** MongoDB and Redis's own internals (not just "the cache this repo
removed"), SQLite and MySQL as real comparison points, the precise partitioning-vs-sharding
distinction, replication mechanics beyond a one-line mention, and — the best real find in this
volume — this repo's own backup script, which documents its own honest tradeoffs better than
most production backup systems ever do.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Relational Databases Deep Dive](BOOK_1_RELATIONAL_DATABASES_DEEP_DIVE.md) | Postgres MVCC and VACUUM (what's actually happening under the isolation levels), MySQL's InnoDB comparison, SQLite as embedded storage | ~190 lines |
| [Book 2 — NoSQL & Caching](BOOK_2_NOSQL_AND_CACHING.md) | MongoDB's embed-vs-reference decision, Redis's real data structures (not just "a cache"), cross-paradigm data modeling | ~189 lines |
| [Book 3 — Scaling, Resilience & Operations](BOOK_3_SCALING_RESILIENCE_AND_OPERATIONS.md) | The precise partitioning-vs-sharding distinction, replication lag and read-your-writes, a full breakdown of this repo's real backup script, schema reverse engineering | ~283 lines |

**Series complete.**
