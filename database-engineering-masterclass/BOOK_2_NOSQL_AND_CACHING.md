# Database Engineering Masterclass
## Book 2 — NoSQL & Caching: MongoDB, Redis's Real Internals, Cross-Paradigm Data Modeling

**Grounding note:** MongoDB is 🌐 — not used anywhere in this repo. Redis is real in spirit —
`backend-engineering-masterclass` Book 1 covers this repo's rate limiter's real
Upstash-Redis-as-shared-store fallback, and `PRODUCTION_OPERATIONS_MASTERY.md` covers exactly
when this repo would reintroduce Redis. **Neither covers Redis's own internal data structures
or persistence model** — genuinely new here.

---

## Production Story
A team stores a user's shopping cart as a JSON blob in a relational column, because modeling
it as proper relational rows (a `cart_items` table with foreign keys) felt like overkill for
something so simple. Six months later, they need to query "which carts contain product X
across all users" — a query the JSON-blob design makes genuinely painful, requiring either
scanning every row's JSON in application code or a database-specific JSON-query feature bolted
on after the fact. **This is a data-modeling mismatch, not a bug** — the data's actual access
patterns were relational all along; the JSON blob just deferred, rather than avoided, that
reality.

---

# Part I — MongoDB: The Document Model, Properly

## What "document" actually means, architecturally
Each record is a self-contained JSON-like document (BSON, a binary variant) — related data
that would be **separate, joined tables** in a relational model is instead **embedded
directly** inside one document:
```js
// A session, with its patient info embedded directly — no join needed to read it
{
  _id: "abc123",
  patientName: "Demo Patient",
  status: "recording",
  transcript: { text: "...", segments: [...] }  // embedded, not a separate table
}
```
**The real tradeoff, precisely:** reading this session requires **zero joins** — the entire
related dataset needed for a typical "show me this session" query arrives in one document
fetch. The cost: if patient data needs to be updated **once** and reflected across every
session document that embedded it, MongoDB has no native join to do that update centrally —
either the data is duplicated and must be updated in multiple places, or a **reference**
(MongoDB's own approximation of a foreign key) is used instead, reintroducing something
closer to a join-like lookup.

## Embedding vs. referencing — the actual design decision
- **Embed** when the related data is read together **almost always**, and doesn't need
  independent updating — read performance wins, at the cost of some duplication or update
  complexity if the embedded data does need to change.
- **Reference** (store an ID, look it up separately) when related data is large, updated
  independently, or needed **without** its parent in some access patterns — closer to a
  relational foreign key, trading the single-document read-performance win for update
  flexibility.

## When MongoDB is genuinely the right choice, restated as this documentation set's recurring theme
The same relational-vs-NoSQL decision `DATA_LAYER_MASTERY.md` and this series' own Book 1
already frame: MongoDB fits data with a natural, self-contained document shape, read together
far more often than it's updated in fragments, and where the schema itself may genuinely vary
between documents (a real MongoDB strength — no rigid schema enforced at the database level,
useful for evolving or heterogeneous data). **This repo's own clinical data is a strong
counter-example** — sessions, patients, and notes have real relational structure with
genuinely independent update patterns (a patient's name changes independently of any specific
session), which is exactly why this repo correctly uses a relational database instead.

## Common mistakes
- **Embedding data that's actually updated independently and frequently** — the Production
  Story's exact trap, just via MongoDB's embedding mechanism instead of a relational JSON
  column; the underlying mismatch is identical regardless of which database technology hosts it.
- **Choosing MongoDB "because it's schema-flexible" for data that's actually rigidly
  structured and relational** — this repo's own clinical schema (21 real migrations, each
  adding structured, related tables) is a genuine counter-example to reach for in an interview.

## Mental model
**A relational database is a filing system where related facts live in separate, cross-
referenced folders — update one fact once, every reference sees it. A document database is
handing someone the complete folder every time they ask a question — fast to read, but if the
same fact lives in ten folders, updating it means finding and changing all ten.**

## Cheat sheet
```
Document model → related data embedded directly, no join needed to read the whole thing together
Embed → read together always, rarely updated independently. Reference → large/independent/shared data.
No rigid schema enforced → real strength for genuinely heterogeneous/evolving data
This repo's own relational, cross-referenced clinical schema → a real counter-example for when NOT to embed
```

## Exercise
Design a MongoDB document schema for this repo's `sessions`/`patients`/`transcripts`
relationship. Decide, for each relationship, embed vs. reference — and justify each choice
against this repo's real update patterns (a patient's info can change independently of any
one session; a transcript is created once and rarely edited after finalization).

---

# Part II — Redis: The Actual Data Structures, Not Just "a Cache"

## Why "Redis is a cache" undersells what it actually is
Redis is an **in-memory data structure server** — caching is the most common *use*, not the
only *capability*. Every data structure below is a real, native Redis type, not something
bolted on:

| Structure | Real use case |
|---|---|
| **String** | Simple key-value — a session token, a counter (`INCR`) |
| **Hash** | A field-value map under one key — an object's fields without separate keys per field |
| **List** | An ordered sequence — a simple message queue (push/pop), an activity feed |
| **Set** | Unique unordered members — tag membership, "has this user done X" checks |
| **Sorted Set** | Members with a score, kept in sorted order — **leaderboards**, and — directly relevant — **rate limiting by score/timestamp**, exactly what `backend-engineering-masterclass` Book 1's rate limiter's Redis fallback would actually use under the hood |

## Persistence — Redis is not purely ephemeral, if configured for it
- **RDB (snapshotting)** — periodic full-dataset snapshots to disk. Fast to restore from, but
  data since the last snapshot is lost on a crash.
- **AOF (Append-Only File)** — logs every write operation, replayed on restart to reconstruct
  state — much better durability (configurable to fsync as often as every write), at the cost
  of a larger file and slower restart (replaying every logged operation).
- **The real, common choice:** many production Redis deployments use **both**, or accept
  Redis as a genuinely ephemeral cache layer with no persistence at all — the right choice
  depends entirely on whether Redis holds the *only* copy of some data, or is purely a
  disposable cache in front of a database that remains the actual source of truth.

## This repo's own real relationship with Redis, restated precisely
This repo's rate limiter (`backend-engineering-masterclass` Book 1) uses Redis (via Upstash)
purely as a **shared, disposable cache** for rate-limit counters — never the source of truth
for anything; if that Redis instance vanished entirely, the system would fall back to
in-memory limiting (per-instance, degraded, but not data-loss) rather than losing anything
irreplaceable. **This is exactly the right way to use Redis when persistence guarantees aren't
actually needed** — no RDB/AOF configuration required at all for genuinely disposable,
recomputable data like rate-limit windows.

## Common mistakes
- **Treating Redis purely as "a cache" and never considering its actual data structures** —
  missing genuinely useful, purpose-built types (Sorted Sets for rate limiting/leaderboards,
  Lists for simple queues) in favor of hand-rolling the equivalent behavior over plain
  key-value strings.
- **Storing genuinely irreplaceable data in Redis with no persistence configured** — fine for
  a disposable cache (this repo's real rate-limit counters), a real data-loss risk for
  anything that's actually the only copy of important state.

## Mental model
**Redis is a Swiss Army knife of in-memory data structures, not a single-purpose cache box —
knowing which blade (String/Hash/List/Set/Sorted Set) fits a given problem is the actual
skill, the same way knowing which SQL data type or index type fits a given column is a real
relational-database skill, not incidental trivia.**

## Cheat sheet
```
Sorted Set → the real structure behind rate limiting and leaderboards — scored, ordered members
RDB → periodic snapshots, fast restore, loses data since last snapshot on crash
AOF → logs every write, better durability, slower restart, larger file
This repo's real Redis use (rate limiter) → purely disposable cache, no persistence needed at all
```

## Exercise
Design the exact Redis Sorted Set structure you'd use to implement this repo's own per-doctor
rate limiting (per `backend-engineering-masterclass` Book 1's real rate limiter) — what would
the score represent, and how would you query "how many requests has this doctor made in the
last 60 seconds" using it?

---

# Part III — Cross-Paradigm Data Modeling: The Same Question, Every Time

## The one question that actually decides relational vs. document vs. key-value
Not "which database is more modern" — **"how is this data actually going to be read and
updated, and how often do those patterns change?"** Relational wins when relationships are
genuine, queried in varied and evolving ways, and updated independently. Document wins when
data is naturally self-contained and read together far more than updated in fragments.
Key-value (Redis) wins for genuinely simple, fast-access, often-disposable data with well-known
access patterns.

## Common mistakes
- **Picking a data model based on trend rather than this repo's own actual, demonstrated
  discipline** — 21 relational migrations, a purely-disposable Redis cache, no document store
  at all — every choice in this repo traces back to this one question, asked honestly, not to
  which technology was fashionable at the time.

## Exercise
For each of this repo's three real data stores in principle (Postgres for clinical data,
Redis for rate-limit counters, and hypothetically MongoDB if it were ever added), state the
one-sentence "how is this data read/updated" answer that justifies each choice — confirming
none of the three could correctly swap places with either of the others.

---

# Series Roadmap
- Book 1 — Relational Databases Deep Dive
- **Book 2 (this book)** — NoSQL & Caching
- **Book 3** — Scaling, Resilience & Operations
