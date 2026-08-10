# Cloud Engineering (AWS) Masterclass
## Book 2 — Storage, Data & Messaging: S3, CloudFront, RDS, DynamoDB, SNS, SQS, EventBridge

**Grounding note:** 🌐 throughout. SQS mechanics (visibility timeout as a lease/claim pattern)
are already compared against this repo's real job queue in
`backend-engineering-masterclass` Book 3 Part V — not repeated in full here, only bridged.

---

## Production Story
A team builds a notification feature: when an order ships, email the customer, update
inventory, and log an analytics event. They wire the order-service to call all three
downstream systems **directly, synchronously** — and the moment the email service has a bad
day, order completion itself starts failing, because a downstream dependency having nothing to
do with "was the order actually placed" is now on the critical path. **This is exactly the
problem SNS/EventBridge exist to prevent** — decoupling a publisher from needing to know, or
wait on, everyone who cares about what just happened.

---

# Part I — S3 & CloudFront

## S3 — object storage, and what "object" actually means
Not a filesystem — a flat key-value store for arbitrary blobs (a key like
`sessions/abc/audio.webm`, a value that's the file's bytes), with **eleven nines of
durability** (data replicated across multiple facilities automatically) as its actual headline
guarantee. **Directly the AWS-native equivalent of this repo's own `SupabaseStorageProvider`**
(`supabase-engineering-masterclass` Book 2) — same job (durable object storage, signed URLs
for private access), different vendor.

## Storage classes — a real, common cost lever
S3 Standard (frequent access) vs. Infrequent Access vs. Glacier (archival, retrieval takes
hours, dramatically cheaper per GB) — **this repo's own consideration** for old, rarely-
accessed session audio (per `docs/PRODUCTION_ENGINEERING.md`'s own lifecycle-policy note in
`interview-material/BACKEND_FUNDAMENTALS.md`) is exactly this lever, generalized: data that's
almost never read after 90 days doesn't need to sit in the most expensive, fastest-access tier.

## CloudFront — the CDN, and why it pairs with S3 specifically
A content delivery network — caches content at edge locations physically close to users,
directly the same concept `CS_FUNDAMENTALS_OS_NETWORKING.md`'s CDN section and
`frontend-engineering-masterclass` Book 3's hashed-asset-caching discussion already cover.
**CloudFront + S3 together is the classic pattern**: S3 holds the origin content, CloudFront
caches it at the edge — a static asset only needs to be fetched from S3 once per edge location,
not once per user request.

## Common mistakes
- **Making an S3 bucket public** when signed URLs would serve the same need with real access
  control — the identical mistake already flagged for Supabase Storage
  (`supabase-engineering-masterclass` Book 2), same failure mode, different vendor.
- **Never using storage classes** — paying Standard-tier pricing indefinitely for data that's
  genuinely, predictably rarely accessed after a known point.

## Mental model
**S3 is a vault with unlimited private lockers, each with its own key (the object key).
CloudFront is a chain of local pickup counters near every customer, so nobody has to travel all
the way to the vault just to grab something popular.**

## Cheat sheet
```
S3 → flat key-value object store, not a filesystem — eleven nines durability
Storage classes (Standard/IA/Glacier) → real cost lever for predictably-cold data
CloudFront → CDN, pairs with S3 as origin — same edge-caching concept as frontend-engineering-masterclass
```

## Exercise
Design an S3 lifecycle policy for this repo's own audio storage — at what age would you move a
session's audio to Infrequent Access, and would you ever move it to Glacier, given genuine
DPDP-driven retention requirements might conflict with archival retrieval delays?

---

# Part II — RDS & DynamoDB

## RDS — managed relational databases, the AWS-native Supabase-adjacent layer
Managed Postgres/MySQL/etc. — AWS handles backups, patching, and (via **Multi-AZ**) automatic
failover to a standby replica on a primary failure. **Directly comparable to what Supabase
already manages for this repo** (`supabase-engineering-masterclass` Book 1's architecture) —
RDS is AWS's version of "someone else runs Postgres for you," the same value proposition,
different vendor.

## DynamoDB — a genuinely different data model, not just "AWS's NoSQL option"
Key-value/document store, designed from the ground up for **massive horizontal scale with
predictable low latency** — but that scale comes from a real constraint: **you must design
your access patterns before designing your schema**, the opposite order from relational design.
A DynamoDB table's partition key and sort key determine what queries are efficient; a query
pattern not anticipated at design time is often genuinely hard or impossible to serve
efficiently later, unlike adding a new index to a Postgres table.

## The real decision — restated as this documentation set's recurring theme
The same relational-vs-NoSQL tradeoff `DATA_LAYER_MASTERY.md` already frames generally: RDS
(relational) for genuinely relational data with query patterns that evolve over time and
benefit from joins and ad-hoc queries; DynamoDB for a narrow, well-understood, extremely
high-scale access pattern (a session lookup by ID, a leaderboard) where the access pattern is
known upfront and unlikely to need arbitrary new query shapes later.

## Common mistakes
- **Choosing DynamoDB without designing access patterns first** — the single most common real
  DynamoDB mistake; a schema designed relationally-first, then forced into DynamoDB's key-value
  model, produces a system that can't efficiently serve queries nobody anticipated at design time.
- **Choosing RDS reflexively for a workload that's genuinely just key-value lookups at massive
  scale** — pays relational-database overhead for a problem that never needed joins or ad-hoc
  querying in the first place.

## Mental model
**RDS is a filing cabinet organized by category, browsable and re-sortable — you can ask new
questions of it later. DynamoDB is a phone book — blazing fast if you know the exact name
you're looking up, and nearly useless for "find everyone whose favorite color is blue" unless
you specifically built that lookup in from the start.**

## Cheat sheet
```
RDS → managed relational DB, Multi-AZ failover — the AWS-native "someone else runs Postgres"
DynamoDB → key-value/document, extreme scale, MUST design access patterns BEFORE schema
Relational: query patterns can evolve later. DynamoDB: query patterns are locked in at design time.
```

## Exercise
Design a DynamoDB table for this repo's own `sessions` data, assuming a hypothetical migration
— what would the partition key and sort key be, chosen specifically to serve "list all of one
doctor's sessions, most recent first" (this repo's actual most common real query pattern,
per `system-design-engineering-masterclass` Book 3's sharding exercise)?

---

# Part III — SNS, SQS, EventBridge

## SQS — bridge to already-covered material
Full comparison against this repo's real Postgres queue (the visibility-timeout-as-lease
pattern) is in `backend-engineering-masterclass` Book 3 Part V. **Restated in one line:** SQS
is a managed, standard queue — the natural AWS-native upgrade path this repo's own honest
scaling document (`docs/FUTURE_SCALING.md`) names explicitly at its 10,000-user tier, once
Postgres claim-query throughput genuinely becomes the measured bottleneck.

## SNS — the actual answer to this book's Production Story
A **pub/sub** service — one publisher, many independent subscribers, each notified
**directly** (email, SMS, another queue, a Lambda invocation) — structurally the exact
event-driven pub/sub pattern `system-design-engineering-masterclass` Book 2 Part II already
covers conceptually, now as a real, managed AWS service. **The fan-out pattern**: publish one
event to an SNS topic, and every subscribed SQS queue receives its own independent copy —
solving the Production Story's exact problem: the order service publishes "order shipped"
**once**, and email/inventory/analytics each subscribe independently, with a slow or failing
subscriber never blocking the others or the original publisher.

## EventBridge — SNS's more sophisticated sibling
Adds **content-based routing** (route an event to different targets based on its actual
payload, not just which topic it was published to) and **schema registry** (a real, discoverable
contract for what an event's shape looks like) — the practical difference from SNS: EventBridge
fits **complex routing logic across many event types and many possible consumers**; SNS fits
simpler, more direct fan-out to a known, smaller set of subscribers.

## Common mistakes
- **Synchronous direct calls between services for anything that isn't a hard, immediate
  dependency** — the Production Story's exact mistake; SNS/EventBridge exist specifically to
  decouple "did the core operation succeed" from "did every interested downstream system react."
- **Choosing SNS when EventBridge's content-based routing was actually needed** — forces
  routing logic into application code that EventBridge would have handled declaratively.
- **Not distinguishing SQS (a queue — one consumer per message) from SNS (pub/sub — every
  subscriber gets its own copy)** — genuinely different delivery semantics, the same precise
  distinction `system-design-engineering-masterclass` Book 2 draws between a queue and
  event-driven broadcast.

## Mental model
**SQS is a single mailbox — one letter, one recipient who picks it up. SNS is a public
announcement — one broadcast, and everyone who subscribed gets their own copy, independently,
without the broadcaster knowing or caring who's listening. EventBridge is that same
announcement system with a smart mail sorter, routing different announcements to different
audiences based on what's actually in them.**

## Cheat sheet
```
SQS → a queue. One message, one consumer. Same lease/visibility-timeout pattern as this repo's own queue.
SNS → pub/sub fan-out. One publish, EVERY subscriber gets an independent copy.
EventBridge → SNS + content-based routing + schema registry — for complex, many-event-type routing
Direct synchronous calls between services → avoid for anything not a hard, immediate dependency
```

## Exercise
Redesign the Production Story's order-shipped flow using SNS: one topic, three independent
subscribers (email, inventory, analytics). Explain precisely what happens to order completion
itself if the email subscriber's queue backs up for an hour — contrast this against the
original synchronous design.

---

# Series Roadmap
- Book 1 — Compute & Networking
- **Book 2 (this book)** — Storage, Data & Messaging
- **Book 3** — Identity, Operations & Production
