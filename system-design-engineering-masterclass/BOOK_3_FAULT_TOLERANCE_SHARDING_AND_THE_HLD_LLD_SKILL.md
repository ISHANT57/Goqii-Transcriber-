# System Design Engineering Masterclass
## Book 3 — Fault Tolerance, Sharding & the HLD↔LLD Skill

**Cross-reference:** this repo's real circuit breaker is covered in depth in
`interview-material/PYTHON_FASTAPI_MASTERY.md`'s sibling files and `OOD_LLD_MASTERY.md`
(the State pattern). This book extends fault tolerance beyond the breaker into bulkheads and
redundancy, covers sharding (never covered elsewhere), and — the genuinely new close — the
practical skill of moving between HLD and LLD altitude within a single interview.

---

## Production Story
An interviewer asks you to design a URL shortener. You spend 40 minutes drawing boxes — a load
balancer, an API layer, a database, a cache — a solid high-level design. Then the interviewer
asks: *"okay, now show me the actual class that generates the short code."* **You freeze,
because you never practiced the transition** — HLD and LLD each got their own separate
practice, but never in the same session, moving fluidly between them the way a real interview
actually demands. Part III of this book is built entirely around that transition.

---

# Part I — Fault Tolerance Beyond the Circuit Breaker

## Bulkheads — isolating failure to one compartment
Named after a ship's bulkheads — physical compartments that keep one flooded section from
sinking the entire vessel. In software: **isolating resources (thread pools, connection pools)
per dependency**, so a slow or failing one can't exhaust resources needed by unrelated,
healthy parts of the system. **A real, concrete failure this prevents:** if every outbound
call (to the ASR provider, to Gemini, to Supabase) shares one connection pool, a slow ASR
provider can exhaust the entire pool, starving even the Supabase calls that have nothing to do
with the actual problem — bulkheading gives each dependency its own resource budget,
specifically so one dependency's failure can't cascade into unrelated ones.

## Redundancy — this repo's real dual-provider pattern
`AI_SYSTEMS_DEEPDIVE.md` already covers CampusAgent's dual-LLM-provider fallback. **The
general pattern, restated for system design specifically:** redundancy means having more than
one way to accomplish a critical function, so a single provider's outage doesn't become a
total outage — this repo's own `ASRProvider`/`LLMProvider` abstractions (`OOD_LLD_MASTERY.md`'s
Strategy pattern) are the actual **architectural precondition** that makes redundancy cheap to
add later — a second provider is a new class, not a rewrite, precisely because the interface
was designed for exactly this from the start.

## Graceful degradation — failing partially, not totally
When a non-critical dependency fails, the system should degrade the *specific* feature that
depends on it, not the whole request. **This repo's own `/ready` endpoint** (`PRODUCTION_
OPERATIONS_MASTERY.md`) is a real, if narrow, instance of this thinking — distinguishing
what's actually required to serve a request from what merely makes it fully functional.

## Common mistakes
- **Sharing one resource pool across every dependency** — the bulkhead anti-pattern; one
  slow/failing dependency starves resources needed by everything else.
- **Building redundancy without first building the abstraction that makes it cheap** — adding
  a second provider is trivial with this repo's own `ASRProvider` interface already in place;
  it would be a genuine rewrite without it, which is *why* the interface existed before the
  second provider did.

## Mental model
**A circuit breaker stops calling a failing dependency. A bulkhead makes sure that failing
dependency can't drag down healthy ones by starving shared resources. Redundancy means there's
a second way to get the job done at all. Three different, complementary layers of the same
overall resilience goal.**

## Cheat sheet
```
Bulkhead → isolate resources (pools) PER dependency — one slow dependency can't starve others
Redundancy → more than one way to accomplish a critical function — cheap when the abstraction already exists
Graceful degradation → fail the SPECIFIC dependent feature, not the whole request
```

## Exercise
Design a bulkheading scheme for this repo's real outbound dependencies (Supabase, the
configured ASR provider, Gemini) — how would you size separate resource budgets for each, and
what would you observe (per `devops-engineering-masterclass` Book 3's Prometheus chapter) to
confirm a bulkhead is actually preventing cross-dependency starvation?

---

# Part II — Database Sharding Strategies

## Why shard at all — the problem past a single-node ceiling
A single database instance has a real ceiling — storage, write throughput, or query
concurrency — past which vertical scaling (a bigger machine) stops being cost-effective or
even possible. **Sharding** splits data across multiple database instances, each holding a
subset — trading single-node simplicity for horizontal scalability.

## Real sharding strategies, and their tradeoffs
- **Range-based** — shard by a value range (users A-M on shard 1, N-Z on shard 2). Simple, but
  risks **hot shards** if data/traffic isn't evenly distributed across the ranges.
- **Hash-based** — shard by `hash(key) % N`. Even distribution, but **resharding is painful** —
  changing the shard count reshuffles nearly every key's assignment, unless a more advanced
  scheme (consistent hashing, `SYSTEM_DESIGN_WORKBOOK.md`'s vocabulary section) is used
  specifically to minimize reshuffling.
- **Directory-based** — a lookup service maps each key to its shard explicitly. Most flexible
  (rebalancing is a directory update, not a rehash), at the cost of the directory itself
  becoming a new, critical dependency needing its own availability guarantees.

## The cross-shard query problem — sharding's real, ongoing cost
Once data is sharded, a query needing data from **multiple shards** (a join, an aggregate
across all users) can no longer be a single simple query — it needs either scatter-gather
(query every shard, merge results in application code) or careful schema design that keeps
related data co-located on the same shard specifically to avoid this. **This is the actual,
ongoing tax of sharding**, not just the one-time migration cost — every future query needs to
be designed with shard boundaries in mind.

## Why this repo doesn't need this, at its current scale — and when it would
`FUTURE_SCALING.md`'s own table introduces **read replicas** at the 100,000-user tier — a
simpler, different solution to read-scaling than sharding (a full copy of the data, not a
partition of it). **Sharding specifically becomes necessary past the point a single primary's
write throughput or storage genuinely becomes the ceiling** — a later, more severe tier than
read replicas alone address, and one this repo's own scaling document doesn't need to reach
for at any tier it currently names.

## Common mistakes
- **Sharding before checking whether read replicas (a much simpler fix) would suffice** — read
  replicas solve read-scaling; sharding solves write-throughput/storage ceilings — genuinely
  different problems, and sharding's cross-shard-query tax isn't worth paying for a
  read-scaling problem alone.
- **Choosing hash-based sharding without consistent hashing** in a system expected to grow —
  makes every future resharding event unnecessarily painful.
- **Not designing the schema with shard co-location in mind** — a naive shard-by-user-ID
  scheme that then needs cross-shard joins for a common query pattern reproduces the scatter-
  gather tax on every single request.

## Mental model
**Read replicas are photocopying the whole book so more people can read it at once — every
copy has everything. Sharding is tearing the book into chapters and giving each chapter to a
different librarian — nobody has the whole book anymore, and answering a question spanning
multiple chapters now means asking multiple librarians and combining their answers yourself.**

## Cheat sheet
```
Range-based sharding → simple, risks hot shards on uneven distribution
Hash-based sharding → even distribution, resharding is painful without consistent hashing
Directory-based → flexible rebalancing, the directory itself becomes a new critical dependency
Cross-shard queries → the ongoing tax, not just a one-time migration cost — design schema around it
Read replicas solve READ scaling. Sharding solves WRITE throughput/storage ceilings. Different problems.
```

## Exercise
For a hypothetical version of this repo at true enterprise scale (`FUTURE_SCALING.md`'s
1,000,000-user tier), design a sharding key for the `sessions` table — justify your choice
against the cross-shard-query problem, given that "list all of one doctor's sessions" is this
repo's single most common real query pattern.

---

# Part III — The HLD↔LLD Altitude Shift: The Skill Neither Prior File Teaches

## Why this is a distinct, practicable skill, not just "know both"
`SYSTEM_DESIGN_WORKBOOK.md` trains HLD in isolation (boxes, data flow, scale numbers).
`OOD_LLD_MASTERY.md` trains LLD in isolation (classes, SOLID, design patterns). **A real
interview moves between them, often without warning, mid-session** — and the specific skill of
noticing *when* to shift altitude, and shifting cleanly, is never practiced by doing each in
isolation.

## The two directions, and their different triggers
- **HLD → LLD** — the interviewer says "now go deeper on X" (the Production Story's exact
  moment). **The trigger to recognize:** any component you drew as a single box in your HLD
  diagram is a legitimate LLD target — the short-code generator, the rate limiter, the cache
  eviction logic. Before this moment arrives, **mentally flag** which 1-2 boxes in your own
  diagram you could defend at the class level if asked — don't wait to be surprised.
- **LLD → HLD** — starting from a class design (a rate limiter's `TokenBucket` class,
  `OOD_LLD_MASTERY.md`) and being asked "how does this fit into the larger system — where does
  it actually live, how many instances, does state need to be shared." **The trigger to
  recognize:** any state your LLD class holds (the token bucket's current count) is a
  legitimate HLD question the moment more than one instance enters the picture — Book 1 and 2's
  entire "in-process state breaks past one instance" theme, now approached from the LLD side
  inward, instead of the HLD side outward.

## A worked example — moving both directions on one component
**HLD:** "The rate limiter sits in the API layer, before the route handler, protecting
downstream ASR/LLM calls from being overwhelmed."
**→ LLD, on request:** "Concretely, it's a `RateLimiter` class holding a `Map<clientId,
TokenBucket>` — one bucket per client, refilled on a time-based schedule, per
`OOD_LLD_MASTERY.md`'s rate-limiter LLD chapter."
**→ back to HLD, on request:** "That in-process `Map` is correct for one instance. The moment
we scale to two (`FUTURE_SCALING.md`'s 1,000-user tier), it needs to move to shared Redis —
exactly this repo's own real rate limiter's documented scaling ceiling
(`backend-engineering-masterclass` Book 1)."
**This one exchange demonstrates system design, class design, AND scaling judgment in under
two minutes — the actual, compressed skill this whole altitude-shift chapter is training.**

## Common mistakes
- **Treating HLD and LLD as two separate interview rounds** in your own practice, never
  rehearsing the transition — leaves you exactly as unprepared as the Production Story's
  candidate the first time a real interviewer moves fluidly between them.
- **Going too deep into LLD unprompted**, burning the limited HLD time budget on class-level
  detail nobody asked for yet — the altitude shift should be interviewer-triggered or
  deliberately offered ("I could go deeper on the rate limiter's actual class design if
  useful") not defaulted into.
- **Forgetting to shift back UP after a deep LLD dive** — ending on a class diagram with no
  return to "and here's how this fits the whole system's scale story" leaves the interviewer's
  original HLD question unresolved.

## Mental model
**HLD is the view from an airplane — you see the whole city's layout. LLD is standing inside
one specific building, looking at its wiring. A strong candidate can point at any building
from the plane and say "let's go look inside," walk through it fluently, and then walk back
outside and point at the plane again — never getting stuck at one altitude.**

## Cheat sheet
```
HLD→LLD trigger: "go deeper on X" — pre-flag 1-2 boxes in your own diagram you could defend at class level
LLD→HLD trigger: any state your class holds is an HLD question once >1 instance enters the picture
Practice BOTH directions on the SAME component, not just each skill in isolation
Shift back UP after a deep LLD dive — resolve the original HLD-level question, don't just stop in the building
```

## Exercise
Pick any HLD case study from `SYSTEM_DESIGN_WORKBOOK.md` (the notification service, or the
rate limiter). Do the full three-step exchange from this book's worked example yourself, out
loud, timed to under 3 minutes: HLD placement → LLD class design → back to HLD scaling
implication — using this repo's own real architecture as the grounding for the final step,
exactly as the worked example did.

---

# Series Complete
- Book 1 — CAP Theorem & Distributed Systems Fundamentals
- Book 2 — Architectural Styles
- **Book 3 (this book)** — Fault Tolerance, Sharding & the HLD↔LLD Skill
