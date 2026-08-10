# System Design Engineering Masterclass
## Book 1 — CAP Theorem & Distributed Systems Fundamentals

**Cross-reference:** the HLD framework and back-of-envelope numbers are in `SYSTEM_DESIGN_
WORKBOOK.md`. CAP gets exactly one line there ("during a partition, choose availability or
consistency"). **This book is that one line, actually explained**, plus consensus, two-phase
commit, and idempotency at real distributed scale — none of which appear anywhere else in this
documentation set.

---

## Production Story
This repo's own real scaling document has a rule stated at the very top: *"no Kubernetes, no
Kafka, no Redis Cluster, no multi-region — until a tier's own numbers actually demand it."*
Every concept in this book — CAP, consensus, distributed transactions — is exactly the
machinery that rule is deliberately deferring. **Understanding these concepts isn't about
using them prematurely — it's about knowing precisely what problem each one solves, so you
can correctly recognize the moment you actually need one**, which is the entire discipline
this repo's own scaling document already practices.

---

# Part I — CAP Theorem, Actually Explained

## The three properties, precisely
- **Consistency** — every read receives the most recent write, or an error. Not the same
  "consistency" as ACID's C (constraint enforcement) — a genuinely common conflation worth
  avoiding explicitly in an interview.
- **Availability** — every request receives a (non-error) response, without guarantee it
  contains the most recent write.
- **Partition tolerance** — the system continues operating despite network partitions (nodes
  unable to communicate with each other).

## The actual theorem — what it claims, precisely
**During a network partition, a distributed system must choose between consistency and
availability — it cannot provide both.** This is *not* "pick any two of three" as it's often
casually stated — partition tolerance isn't optional for any system that's genuinely
distributed across more than one node; a network partition is a fact about physical reality
(networks fail), not a design choice. **The real, only choice is CP vs. AP, during an actual
partition** — outside of a partition, a well-designed system can be both consistent and
available simultaneously; CAP only forces a tradeoff in that specific failure condition.

## CP vs. AP, concretely
- **CP (Consistent, not Available during a partition)** — on a partition, the system refuses
  to serve a request it can't guarantee is current, returning an error instead of stale data.
  Right for: financial transactions, inventory counts — anywhere serving stale data is worse
  than serving no data.
- **AP (Available, not Consistent during a partition)** — on a partition, the system keeps
  serving requests using whatever data each partition currently has, accepting the risk of
  temporarily stale or divergent reads. Right for: social media feeds, this repo's own
  read-mostly patient/session lists — anywhere brief staleness is a far smaller cost than an
  outright error to the user.

## Where this repo actually sits, and why that's a legitimate, deliberate answer
This repo runs a **single Postgres instance** (per `docs/FUTURE_SCALING.md`) — a single-node
database has no internal partition to reason about; CAP's tradeoff genuinely doesn't apply
until the system becomes multi-node (a read replica, a multi-region deployment). **This is a
real, correct thing to say in an interview:** "CAP isn't a live tradeoff for us today because
we're single-node by design — it becomes relevant exactly at the point `FUTURE_SCALING.md`'s
100,000-user tier introduces read replicas," rather than reciting CAP theory disconnected from
whether it actually applies to the system being discussed.

## Common mistakes
- **Saying "pick any two of three"** — the actual, precise claim is narrower: partition
  tolerance isn't optional, and the real choice is CP vs. AP, specifically during a partition.
- **Confusing CAP's "Consistency" with ACID's "Consistency"** — genuinely different concepts
  sharing a word; conflating them is a real, common interview stumble.
- **Discussing CAP as if it applies to every system**, including ones that are genuinely
  single-node — CAP is a property of *distributed* systems specifically; a single-instance
  database doesn't have an internal partition to trade off against.

## Mental model
**CAP isn't a menu you order from freely — it's a fact about what happens when the network
between two rooms of the same building briefly goes down. You can either lock both rooms until
the line is fixed (CP), or let each room keep operating on what it already knows, accepting
they might briefly disagree (AP). There's no third option where both rooms stay open AND
perfectly agree, the instant the line is down.**

## Cheat sheet
```
C → every read gets the latest write, or an error. A → every request gets SOME response.
P → survives network partitions. NOT optional for a genuinely multi-node system.
The real tradeoff: CP vs AP, DURING a partition only. Not "pick any two" in general.
This repo → single Postgres node → CAP doesn't apply yet, correctly, per FUTURE_SCALING.md
```

## Exercise
Using `docs/FUTURE_SCALING.md`'s own tiers, identify the exact point where CAP's tradeoff
first becomes real for this repo (read replicas entering the picture) — and argue whether
the read path should be CP or AP at that tier, given what a stale patient-session read would
actually cost a doctor using the system.

---

# Part II — Consensus & Two-Phase Commit

## The problem both solve — multiple nodes needing to agree
**Consensus** — getting multiple distributed nodes to agree on a single value or decision,
even if some nodes fail or messages are delayed — the foundation underneath leader election
(which node is currently "in charge") and distributed configuration agreement. Real
algorithms (Raft, Paxos) exist specifically because "just have everyone vote" turns out to be
genuinely hard to get right under real failure conditions (a node crashing mid-vote, a message
arriving late) — these algorithms are the proven-correct answer to a problem that's easy to
get subtly wrong by hand.

## Two-Phase Commit (2PC) — coordinating a transaction across multiple systems
```
Phase 1 (prepare): coordinator asks every participant "can you commit this?"
                     each participant locks resources, replies yes/no
Phase 2 (commit):    if ALL said yes, coordinator tells everyone to commit
                       if ANY said no, coordinator tells everyone to abort
```
**The real problem 2PC has, worth knowing precisely:** if the coordinator crashes **after**
phase 1 but **before** phase 2 completes, participants are left holding locked resources
indefinitely, unsure whether to commit or abort — a genuine, unresolved blocking problem 2PC
doesn't itself solve (more advanced protocols exist specifically to address this).

## Why this repo avoids needing either, entirely — a real, honest architectural fact
This repo's own transactional operations (per `docs/FAILURE_SCENARIOS.md`'s cascade-delete
discussion) stay within a **single Postgres database**, using Postgres's own native ACID
transaction — no cross-system coordination, no 2PC needed, because there's only ever one
system involved. **This is the exact reason distributed consensus/2PC don't appear anywhere
in this repo's real architecture** — they solve a problem (multi-system transactional
coordination) this repo has deliberately never had, by keeping everything transactional inside
one database rather than splitting state across services that would then need to coordinate.

## Idempotency at distributed scale — beyond a single retry
`RESUME_DEFENSE_PACK.md`'s at-least-once job processing already covers idempotency at the
single-queue level. **At genuine multi-node scale**, the same principle needs a durable,
shared idempotency-key store (not just an in-memory check) — because the retry attempting the
same operation twice might now be handled by a **different node** than the one that handled
the first attempt, meaning any idempotency check confined to one node's memory is worthless.

## Common mistakes
- **Reaching for 2PC or a consensus algorithm without checking whether the operation can stay
  within a single database's native transaction** — exactly the check this repo's own
  architecture already passes, by design, not by accident.
- **Implementing idempotency as an in-memory check** in a system that might scale to multiple
  nodes — works only as long as the same node handles every retry, a fragile, silently-broken
  assumption once a second instance enters the picture.

## Mental model
**Consensus and 2PC are what you need when the truth lives in multiple places and they all
have to agree. This repo's real answer, at its current scale, is simpler: keep the truth in
one place (one Postgres instance) so there's nothing to reconcile in the first place** —
exactly `FUTURE_SCALING.md`'s own stated philosophy, restated for this specific problem.

## Cheat sheet
```
Consensus (Raft/Paxos) → multiple nodes agreeing on a value/decision under real failure conditions
2PC → coordinates a transaction across multiple systems; has a real coordinator-crash blocking problem
This repo needs NEITHER — all transactional ops stay inside ONE Postgres database, by design
Idempotency at multi-node scale → needs a SHARED, durable key store — an in-memory check breaks silently
```

## Exercise
Using `docs/FUTURE_SCALING.md`'s tiers, identify the specific point (if any) where this repo's
architecture would first need cross-system transactional coordination — does introducing a
second LLM/ASR provider, a read replica, or a managed queue (SQS) at any tier actually require
2PC or consensus, or does the existing single-database-transaction design continue to suffice?

---

# Series Roadmap
- **Book 1 (this book)** — CAP Theorem & Distributed Systems Fundamentals
- **Book 2** — Architectural Styles
- **Book 3** — Fault Tolerance, Sharding & the HLD↔LLD Skill
