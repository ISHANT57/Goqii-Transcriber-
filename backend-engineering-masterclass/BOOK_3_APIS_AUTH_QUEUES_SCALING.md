# Backend Engineering Masterclass
## Book 3 — REST/GraphQL Design, Auth, Background Jobs, Message Queues, Caching, Security, Scaling

**Cross-references:** `BACKEND_FUNDAMENTALS.md` owns HTTP semantics, pagination mechanics,
JWT/OAuth2 theory, and cache strategy (cache-aside, stampedes). `PRODUCTION_OPERATIONS_
MASTERY.md` owns rollout strategy and scaling judgment calls. `SYSTEM_DESIGN_WORKBOOK.md`
explicitly flagged message queues as "a known gap — you have never used Kafka/RabbitMQ/SQS."
**This book closes that gap specifically**, plus everything else here that's genuinely new:
API design *philosophy* (not just HTTP mechanics), framework-specific auth, and this repo's
real Postgres queue contextualized against the broader background-job landscape.

---

## Production Story
Your API works perfectly for one client. A second client — a partner integration — starts
hitting it and immediately breaks: they expected the list endpoint to return every field, your
team quietly started omitting nulls to save bandwidth six months ago, undocumented. **API
design isn't about making today's client happy — it's a contract with clients you haven't met
yet**, and an accidental breaking change (nothing crashed, no error, just different data) is
exactly the failure mode good API design exists to prevent.

## The Business Problem
Every topic in this book is really about **coordination cost** — between services (REST/
GraphQL), between a request and eventual work (background jobs, queues), between requests and
their cost (caching), and between the system and people trying to break it (security). Get
these wrong and the cost doesn't show up as a crash — it shows up as an integration partner
quietly working around your API instead of trusting it, or a queue silently backing up until
someone notices hours later.

---

# Part I — REST API Design (Beyond HTTP Mechanics)

> `BACKEND_FUNDAMENTALS.md` §4.3 covers status codes, safe/idempotent methods, and pagination.
> This is API design *judgment*, one level up from those mechanics.

## Resource modeling — the actual hard part
REST's core idea is that a URL identifies a **resource** (a noun), and HTTP methods are the
verbs acting on it. The design skill is picking the right nouns:
```
GOOD:  POST /sessions/:id/signoff          — signoff is a real, named transition
BAD:   POST /sessions/:id?action=signoff   — action-as-query-param smuggles a verb through a noun-shaped URL
```
**This repo's real routes are a strong worked example** —
`POST /sessions/:id/erase-audio`, `POST /sessions/:id/finalise-audio`,
`POST /sessions/:id/retry` — each is a **named sub-resource/action**, not a generic `PATCH`
with a mystery body field describing what kind of update this actually is. This matters
because it makes the API **self-documenting from the route list alone** — `grep` the router
file and you can describe what the API does without reading a single handler body.

## Versioning strategies
| Strategy | Example | Tradeoff |
|---|---|---|
| URI versioning | `/v1/sessions` | Explicit, cacheable, easy to route — but "leaks" into every client's code |
| Header versioning | `Accept: application/vnd.api+json;version=2` | Cleaner URLs — but invisible in logs/browser address bar, harder to debug casually |

**No universal right answer** — URI versioning is far more common in practice specifically
because of its debuggability (you can `curl` a specific version directly, see it in any log
line, share a version-pinned link) — a real, practical reason beyond "it's simpler."

## Idempotency keys — the pattern that makes `POST` safely retryable
`POST` is neither safe nor idempotent by HTTP's own definition (`BACKEND_FUNDAMENTALS.md`
§4.3) — retrying a failed `POST /orders` risks creating two orders. An **idempotency key**
(a client-generated unique ID sent in a header, `Idempotency-Key: abc123`) lets the server
recognize "I've already processed this exact request" and return the original result instead
of creating a duplicate on retry — the same **at-least-once + idempotency** principle from
this repo's own job queue (`RESUME_DEFENSE_PACK.md` claim 1), applied at the API layer instead
of the queue layer. Same underlying idea, different layer of the stack.

## Common mistakes
- **Verbs disguised as query params** (`?action=...`) instead of named routes/sub-resources.
- **Breaking clients silently** — removing a field, changing a type, without versioning —
  exactly the Production Story above.
- **Treating `POST` as safely retryable without an idempotency mechanism**, then being
  surprised by duplicate side effects when a client's retry logic (or a flaky network) fires
  twice.

## Mental model
**A good REST API reads like a sentence when you look at the route list: `POST
/sessions/:id/signoff` says exactly what it does. A bad one requires opening the handler to
find out what the `action` query param secretly controls.**

## Cheat sheet
```
Named actions as sub-resources (/signoff), not ?action=signoff query params
URI versioning (/v1/...) — debuggable, common in practice, despite the "leak"
Idempotency-Key header → same principle as at-least-once delivery + idempotent processing
```

## Exercises
1. List every route in this repo's `apps/api/src/routes/sessions.ts`. For each non-CRUD
   action route (`erase-audio`, `finalise-audio`, `retry`, `signoff`), explain why it's a
   named sub-resource rather than a generic `PATCH` with a body field.
2. Design an idempotency-key mechanism for this repo's `POST /sessions` (create session)
   endpoint — what would the server need to store, and for how long, to make a retried request
   safe?

---

# Part II — GraphQL

## Why it exists, restated for this book's audience
REST's common pain point at scale: a mobile client needing a session's `id`, `patientName`,
and `status` either **over-fetches** (a full session object with fields it'll never use) or
the backend team builds a **new, narrower endpoint** per client need — multiplying endpoints
over time. GraphQL inverts this: one endpoint, and the **client** specifies exactly which
fields it needs in the query itself.

```graphql
query {
  session(id: "abc") { id status patient { name } }
}
```

## Resolvers — where GraphQL's actual logic lives
Each field in a GraphQL schema is backed by a **resolver function** — a query for
`session { patient { name } }` triggers a resolver for `session`, then a separate resolver for
`patient` on the result, then one for `name`. This nested-resolver model is exactly *why*
GraphQL is uniquely prone to the N+1 problem.

## The N+1 problem — the same concept from `BACKEND_FUNDAMENTALS.md` §4.1, now at the API layer
Querying 20 sessions, each resolving its own `patient` field naively, fires **1 query for the
sessions + 20 separate queries for each session's patient** — the identical N+1 pattern
already covered for a plain SQL ORM, just triggered by GraphQL's per-field resolver model
instead of a loop in application code.

**DataLoader — the standard fix:** batches and deduplicates requests made within a single
tick — instead of 20 separate `getPatient(id)` calls, DataLoader collects all 20 IDs requested
during that resolution pass and issues **one** batched `WHERE id IN (...)` query, then
distributes results back to each individual resolver call. Same underlying fix as fetching
with `include`/an explicit join in an ORM — different mechanism, identical intent (batch
instead of query-per-item).

## Query complexity as a real security concern
Unlike REST (fixed, predictable response shapes per endpoint), a GraphQL client can request an
arbitrarily deep, arbitrarily wide query in one call — `{ session { patient { sessions {
patient { sessions { ... } } } } } }` nested indefinitely, or requesting thousands of fields at
once — a genuine denial-of-service vector unique to GraphQL's flexibility. Production GraphQL
servers enforce **query depth limits** and **complexity scoring** (assigning a "cost" per
field, rejecting queries above a budget) specifically to close this.

## Common mistakes
- **Shipping GraphQL resolvers without DataLoader-style batching** — the N+1 problem, silently,
  at the API layer, often worse than the equivalent REST+ORM version because nested resolvers
  compound depth-wise.
- **No query depth/complexity limiting** — treating GraphQL's flexibility as free, when it's
  a genuine, GraphQL-specific attack surface REST doesn't have in the same way.
- **Choosing GraphQL reflexively** for a system with few, well-known client needs — REST's
  simplicity (and native HTTP caching, which GraphQL's single-endpoint model complicates) is
  often the better fit when over-fetching was never actually a real problem.

## Mental model
**GraphQL trades a fixed, REST-shaped contract for a flexible, client-specified one — and
every bit of that flexibility becomes something the server must now defend against, not just
serve.** The N+1 problem and query-complexity attacks are two faces of the same tradeoff.

## Cheat sheet
```
Resolver → the function backing each field, triggered per query shape
N+1 in GraphQL → identical concept to ORM N+1, triggered by nested resolvers instead of a loop
DataLoader → batches + dedupes same-tick requests into one query
Query depth/complexity limits → REQUIRED in production GraphQL — arbitrary nesting is a real DoS vector
```

## Exercises
1. Sketch a GraphQL schema for this repo's `sessions`/`patients`/`transcripts` relationship.
   Identify every resolver that would need DataLoader batching to avoid N+1.
2. Write a query-depth-limiting rule (pseudocode is fine) that would reject a query nested
   more than 5 levels deep.

---

# Part III — Auth/Authz Across Frameworks

> JWT/OAuth2 theory is in `BACKEND_FUNDAMENTALS.md` §4.4. Here: how each framework actually
> *implements* that theory — the missing, practical half.

| Framework | Auth mechanism | Where the check happens |
|---|---|---|
| Express (this repo) | Hand-written `requireAuth` middleware, JWKS verification | Explicit middleware, wherever the team registers it |
| NestJS | `@UseGuards(AuthGuard)` — Passport.js strategies underneath | Framework-enforced Guard layer |
| Django | `permission_classes` on a DRF view, or `LoginRequiredMixin` | Framework-enforced, declared per view |
| Spring Boot | `SecurityFilterChain` bean, `@PreAuthorize` annotations | Framework-enforced filter chain + method-level annotations |

**The real pattern, stated once and applying everywhere:** every framework answers "where does
auth get checked" with some version of "an ordered interception layer, declared once,
enforced automatically" — Express is the outlier in requiring the team to wire it explicitly
and consistently themselves, which is exactly the *cost* of Express's minimalism this whole
series keeps returning to.

## Common mistakes
- **Checking auth inconsistently across routes** in a minimalist framework — one of the
  clearest real costs of no enforced structure; a single forgotten `requireAuth` on one route
  is a genuine, real vulnerability class.
- **Confusing authentication (who are you) with authorization (what can you do)** — a
  correctly authenticated user hitting an endpoint they're not authorized for should get 403,
  not be silently allowed through because "they're logged in."

## Exercise
Find every route in `apps/api/src/routes/*.ts` and confirm `requireAuth` (or the correct
ownership check) is present on every one that touches non-public data. This is exactly the
kind of audit an enforced-framework (NestJS Guards, Django's `permission_classes`) makes
structurally hard to skip — and exactly what a minimalist framework leaves to human diligence.

---

# Part IV — Background Jobs, Contextualized Against the Landscape

> This repo's own Postgres-backed queue is covered in full in `RESUME_DEFENSE_PACK.md` claim
> 1 — compare-and-swap claiming, exponential backoff, orphan recovery. Here: where it sits
> among the broader ecosystem of background-job tools.

| Tool | Ecosystem | Model |
|---|---|---|
| **This repo's own queue** | Postgres, hand-rolled | A table + polling, CAS claim — no extra infrastructure |
| **Celery** | Python | Broker-backed (Redis/RabbitMQ) task queue, mature retry/scheduling |
| **BullMQ** | Node.js | Redis-backed, similar retry/backoff/priority feature set to Celery |
| **Sidekiq** | Ruby | Redis-backed, historically the reference implementation this whole category modeled itself on |

**The real, defensible reason this repo doesn't use any of them:** every tool in that table
requires a **broker** (Redis, RabbitMQ) as a new piece of infrastructure to run and operate.
At this repo's actual job volume, a Postgres table the app already needs anyway does the same
job with **zero new infrastructure** — the honest tradeoff (stated in `RESUME_DEFENSE_PACK.md`
already) is throughput ceiling: a polling-based Postgres queue doesn't scale to the request
rate a dedicated broker handles, and that's exactly the point where you'd migrate.

## Common mistakes
- **Reaching for Celery/BullMQ by default** without checking whether the actual job volume
  justifies a new piece of infrastructure — the same "no unrequested abstractions" instinct
  from `OOD_LLD_MASTERY.md`, applied to infrastructure choices instead of code.
- **Not knowing when you'd outgrow a Postgres-backed queue** — the honest answer, restated:
  when polling latency or claim-query throughput becomes the bottleneck, not before.

## Exercise
Estimate this repo's actual job volume (from `RESUME_DEFENSE_PACK.md`'s numbers, or reasonable
assumptions) and calculate roughly what polling interval and claim-query load that implies.
At what multiple of current volume would you seriously start evaluating Celery/BullMQ?

---

# Part V — Message Queues: Closing the Flagged Gap

> `SYSTEM_DESIGN_WORKBOOK.md` explicitly named this as a known gap. This section exists
> specifically to close it.

## Kafka — a distributed log, not a traditional queue
Kafka doesn't "queue and remove" messages the way RabbitMQ/SQS do — it's an **append-only,
partitioned log** that consumers read from at their own pace, and messages persist for a
configured retention period **regardless of whether they've been consumed**. This enables:
**replayability** (a new consumer can re-read history from the beginning), and **multiple
independent consumer groups** reading the same stream for entirely different purposes (one
group indexing for search, another triggering notifications, from the same events).
**Partitioning** — a topic splits across partitions, each independently ordered — gives
horizontal scalability, with the tradeoff that ordering is only guaranteed *within* a
partition, not across the whole topic.

## RabbitMQ — a traditional broker, built for routing
Messages are published to an **exchange**, routed to one or more **queues** based on rules
(direct, topic, fanout routing), and **removed** once a consumer acknowledges them — the
classic "queue" mental model, unlike Kafka's persistent log. RabbitMQ's strength is flexible,
sophisticated routing logic (route by message type, priority, or a pattern-matched key) — a
genuinely different design goal than Kafka's high-throughput, replayable log.

## SQS — managed simplicity
AWS's fully-managed queue — no infrastructure to run, at-least-once delivery, a **visibility
timeout** (a message becomes invisible to other consumers once claimed, reappears if not
deleted/acknowledged in time — directly the same **lease-based claim mechanism** as this
repo's own `JOB_LEASE_MS`/`reapStuckJobs()` pattern, just implemented by AWS instead of
hand-rolled in Postgres). The right choice when you want message-queue semantics with zero
operational burden and don't need Kafka's replay/partition-ordering guarantees.

## The decision table
| Need | Reach for |
|---|---|
| Replayability, multiple independent consumers, very high throughput | Kafka |
| Sophisticated routing (by type/priority/pattern) | RabbitMQ |
| Zero ops burden, standard queue semantics, already on AWS | SQS |
| Low volume, want zero NEW infrastructure | A durable DB-backed queue (this repo's own approach) |

## Common mistakes
- **Reaching for Kafka's complexity for a use case that's really just "a simple queue."**
  Kafka's operational overhead (partitions, consumer group coordination, retention tuning)
  is real, and unjustified for a workload RabbitMQ or SQS would serve more simply.
- **Not understanding Kafka's ordering guarantee is per-partition, not global** — a common,
  genuinely confusing source of subtle bugs when someone assumes total topic ordering.

## Mental model
**Kafka is a shared, persistent ledger multiple readers can replay independently. RabbitMQ is
a smart mail-routing post office. SQS is a mailbox you don't have to build or maintain
yourself.** Three different answers to "how do services hand work to each other
asynchronously," each earning its complexity in a different scenario.

## Cheat sheet
```
Kafka    → partitioned, persistent, replayable log. Ordering per-partition only.
RabbitMQ → broker + exchange + queue, sophisticated routing, messages removed on ack
SQS       → managed, simple, visibility timeout = the same lease/claim idea as this repo's own queue
DB-backed queue → zero new infra, right at low-to-moderate volume (this repo's real choice)
```

## Exercises
1. Explain, precisely, why Kafka's per-partition-only ordering guarantee means a naive
   "process events in the order they happened globally" assumption can be wrong.
2. Compare SQS's visibility timeout mechanism directly against this repo's own
   `JOB_LEASE_MS`/`reapStuckJobs()` in `apps/api/src/lib/jobs.ts` — write one paragraph on
   why both need a lease/timeout mechanism at all (what failure it prevents).

---

# Part VI — Caching, Security, Scaling (Framework-Specific Layer)

> Strategy (cache-aside, stampedes, TTL) is in `BACKEND_FUNDAMENTALS.md` §4.5. OWASP basics
> are in §4.4. `PRODUCTION_OPERATIONS_MASTERY.md` owns scaling judgment. This is the
> framework-specific implementation layer for all three.

## Caching, per framework
- **Django** — a built-in cache framework (`@cache_page`, or the low-level `cache.set/get`
  API), pluggable backends (in-memory, Redis, Memcached) — the caching **strategy** is yours,
  the framework just gives you a consistent interface across backends.
- **Spring Boot** — `@Cacheable`/`@CacheEvict` annotations — declarative caching, the method's
  result is cached/evicted based on annotation config, no manual cache-check boilerplate in
  the method body itself.
- **This repo** — no application-level cache today (a genuine, honest gap already named in
  `PRODUCTION_OPERATIONS_MASTERY.md`'s "what you'd add" section) — worth connecting explicitly:
  the framework-level tools above are *what* you'd reach for, once the "when would you add
  Redis back" answer from that file's caching discussion actually triggers.

## Security, per framework
- **CORS** — this repo configures it explicitly (`cors({ origin: config.WEB_ORIGIN,
  credentials: true })`, Book 1 Part II); Django and Spring Boot both have equivalent
  middleware/filter-based CORS configuration — same concept, framework-specific syntax.
- **CSRF** — relevant mainly for cookie-authenticated, server-rendered flows; Django enables it
  by default (a real signal that a Django app doing pure JSON API work should deliberately
  reconsider it, not leave default behavior unexamined); Spring Security has explicit
  CSRF configuration; a JWT-Bearer-token API like this repo's own is generally **not**
  CSRF-vulnerable in the classic sense, because CSRF specifically exploits ambient
  cookie-based auth a browser sends automatically — know *why* that distinction matters, not
  just that "we don't need CSRF protection."
- **`helmet()`** (this repo, Book 1) — sets a bundle of security headers in one call; Spring
  Security and Django both have equivalent default-secure-headers configuration, just
  expressed as framework config instead of an Express middleware call.

## Scaling, per framework
Every framework in this series ultimately hits the same wall covered in `PRODUCTION_
OPERATIONS_MASTERY.md` and `SYSTEM_DESIGN_WORKBOOK.md`: **in-process state doesn't survive
multiple instances.** Framework-specific scaling knobs (Node's `cluster`, Spring Boot's
default embedded Tomcat thread pool sizing, Django's WSGI worker count via Gunicorn) all
control **one machine's concurrency** — none of them solve the cross-instance state problem;
that's always solved the same way regardless of framework: externalize the state (Redis, a
shared database) or make the component genuinely stateless.

## Common mistakes
- **Assuming a framework's scaling knobs (worker count, thread pool size) solve a
  distributed-state problem** — they only ever increase single-machine concurrency, never fix
  state that lives in one process's memory.
- **Leaving default security middleware unexamined** (Django's default-on CSRF for a pure API,
  a permissive default CORS config) rather than deliberately configuring it for the actual
  auth model in use.

## Mental model
**Every framework gives you levers for one machine's throughput. None of them give you levers
for correctness across many machines — that's always an architecture decision, sitting above
any framework's own configuration.**

## Cheat sheet
```
Django: cache framework (pluggable backends) + CSRF on by default (reconsider for pure APIs)
Spring: @Cacheable/@CacheEvict (declarative) + SecurityFilterChain (CORS/CSRF/headers)
Express (this repo): helmet() + explicit cors() config, no default cache layer yet
Scaling knobs (cluster, thread pools, worker counts) → single-machine only, never cross-instance
```

## Exercises
1. Explain precisely why this repo's Bearer-token JWT auth model is not classically
   CSRF-vulnerable, while a cookie-session-authenticated app (like default Django) is —
   tie back to what CSRF actually exploits.
2. Pick one in-process stateful piece of this repo (the rate limiter, the circuit breaker).
   Name the framework-agnostic fix (externalize to Redis/shared store) — confirm it's the same
   fix regardless of which framework in this entire series the app were rewritten in.

---

# Series Complete
- Book 1 — Node.js, Express, NestJS
- Book 2 — FastAPI, Django, Spring Boot
- **Book 3 (this book)** — REST/GraphQL design, auth/authz, background jobs, message queues,
  caching/security/scaling across frameworks
