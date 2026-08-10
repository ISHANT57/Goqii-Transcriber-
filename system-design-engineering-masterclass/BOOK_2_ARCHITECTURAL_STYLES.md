# System Design Engineering Masterclass
## Book 2 — Architectural Styles: Microservices vs. Monolith, Event-Driven Architecture

**Grounding note:** this repo is a real, working example of the "monolith by deliberate
choice" side of this entire debate — `apps/api` is one deployable, and its own documentation
(`docs/FUTURE_SCALING.md`, quoted extensively below) explains exactly why, in terms that
directly answer the classic "microservices vs. monolith" interview question with a real system
instead of textbook abstractions.

---

## Production Story
A team splits a young product into eight microservices on day one, anticipating scale they
don't have yet. Eighteen months later, every feature requires coordinating changes across
three to four services, deploys take longer (more moving pieces to release together), and
debugging a single user-facing bug means tracing a request across service boundaries that add
real latency and failure surface for no actual benefit — the traffic never came close to
justifying the split. **This repo took the opposite bet, explicitly** — Part I is built
entirely around why that bet was correct at this repo's actual scale.

---

# Part I — Microservices vs. Monolith: A Real Case Study, Not a Debate

## The real tradeoff, stated precisely
| | Monolith | Microservices |
|---|---|---|
| Deploy | One unit, simpler pipeline | Independent per service — faster iteration once the team is large enough to need it |
| Data consistency | Native database transactions across all features | Cross-service consistency needs the 2PC/consensus machinery from Book 1, or eventual consistency accepted deliberately |
| Team scaling | One codebase — coordination overhead grows with team size | Teams can own services independently, once genuinely large enough to need the isolation |
| Operational complexity | One thing to deploy, monitor, scale | Service discovery, inter-service auth, distributed tracing — real, added infrastructure |
| Failure isolation | A bug in one feature *can* affect the whole process | A failing service can be isolated — at the cost of the coordination complexity above |

**Neither is universally correct — this is a real engineering tradeoff, not a technology
maturity ranking.**

## This repo's real, documented reasoning — quoted directly
```
// docs/COMPLETE_ENGINEERING_CASE_STUDY.md
The honest answer to "how does this scale" is: this system's current bottlenecks are
almost all single-process assumptions, not fundamentally wrong architecture. The
durable-queue's claim/settle pattern, the state machine, the provider abstractions, and
the RLS-based authorization all continue to work correctly with more than one instance —
they just don't yet coordinate across instances.
```
**This is the single strongest real answer to "why isn't this microservices" available in
this entire documentation set.** The architecture isn't monolithic because nobody thought
about microservices — it's monolithic because the actual design patterns underneath it
(the job queue's compare-and-swap claim, the provider abstractions, RLS) were built to
**already be correct** at higher scale, needing only their **shared-state storage location**
to change (in-process → Redis → distributed), not a fundamental rewrite into separate services.

## The full scaling table, as the actual argument for "monolith, deliberately"
```
// docs/FUTURE_SCALING.md
| Users | What changes | What does NOT change |
|---|---|---|
| 1,000  | Add a second instance; move rate limiter + cache + circuit-breaker state to Redis | The core resilience PATTERNS — only their storage becomes shared |
| 10,000 | Consider a managed queue (SQS) IF Postgres claim throughput is the measured bottleneck | Still single-region |
| 1,000,000 | Full multi-region, managed broker, distributed tracing | The engineering JUDGMENT demonstrated throughout — knowing what problem each piece of infra solves — is the actual skill that scales |
```
**The single most important line in this whole table:** *"the core resilience patterns... only
their storage becomes shared."* This is the actual, concrete answer to "wouldn't you need
microservices eventually" — the answer is **no, not necessarily** — you need *shared
infrastructure* underneath the same architectural patterns, which is a fundamentally smaller,
more incremental change than a service-boundary rewrite, and it can be deferred, tier by tier,
until the numbers genuinely demand it.

## When microservices genuinely earn their cost — the honest other side
Not never — a real threshold exists: **team size** large enough that one shared codebase's
coordination overhead exceeds the cost of service boundaries, or a **specific component**
with genuinely different scaling/deployment needs than the rest of the system (this repo's
own ASR/LLM processing, if it ever needed independent scaling from the request-serving API,
is the most plausible candidate — worth naming specifically, not just gesturing at
"eventually").

## Common mistakes
- **Defaulting to microservices for a new product "because it's the modern way"** —
  exactly the Production Story; the coordination overhead is real and front-loaded, while the
  benefit (independent scaling, team isolation) often doesn't materialize until well past a
  young product's actual traffic and team size.
- **Treating "monolith" as synonymous with "not scalable"** — `FUTURE_SCALING.md`'s own table
  is direct evidence against this: the same monolithic architecture, with shared-state
  infrastructure layered underneath, scales to a stated 1,000,000-user tier without a
  service-boundary rewrite.

## Mental model
**A monolith with well-designed internal boundaries (this repo's own provider abstractions,
its state machine) is already most of the way to "microservices-ready" — the actual service
split, when it eventually happens, becomes drawing a line around code that was already
cleanly separated internally, not untangling a genuinely tangled system. That's the entire
value of building correctness patterns first and deferring the infrastructure split.**

## Cheat sheet
```
Monolith: simpler deploy/transactions/debugging, coordination overhead grows with team size
Microservices: independent deploy/scaling per service, real added infra cost (discovery,
  distributed tracing, cross-service consistency) — earns its cost at real team/scale thresholds
This repo's real answer: monolith, deliberately — "only storage becomes shared," not the architecture
The actual skill: knowing what problem each piece of infra solves, deferred until numbers demand it
```

## Exercise
Using `docs/FUTURE_SCALING.md`'s tiers, identify this repo's single most plausible future
microservice split (which component, and at what tier) — justify why that specific component,
and not the rest of the system, would be the first to actually earn the cost of separation.

---

# Part II — Event-Driven Architecture

## The core idea, and why this repo deliberately doesn't use it
An event-driven system reacts to events (`"session.created"`, `"note.finalized"`) published to
a stream/broker, with subscribers reacting **asynchronously and independently**, decoupled from
the publisher — the publisher doesn't know or care who's listening, or how many are.

**This repo's own job queue is deliberately NOT this pattern — a real, worth-stating
distinction.** The queue is a **direct, targeted work assignment** (a job with a specific
type, claimed by a worker) — not a broadcast event multiple independent subscribers react to.
**Knowing the difference between "a queue" and "event-driven pub/sub" precisely is itself a
real interview signal** — many engineers use the terms interchangeably when they describe
genuinely different architectural shapes.

## Choreography vs. orchestration — two ways to coordinate a multi-step flow
- **Choreography** — each service reacts to events and publishes its own next event, with **no
  central coordinator** — `"payment.completed"` triggers a shipping service to react and
  publish `"shipment.created"`, which triggers a notification service, and so on. Decoupled,
  but the overall flow's logic is scattered implicitly across every participating service —
  genuinely hard to trace "what happens when an order is placed" without reading every
  service's event handlers.
- **Orchestration** — a central coordinator explicitly calls each step in sequence, holding the
  overall flow's logic in one place — `agentic-ai-engineering-masterclass` Book 2's
  orchestrator-worker pattern is structurally this same idea, just for agents instead of
  microservices. Easier to trace and reason about; the coordinator becomes a real,
  single point of the flow's logic (though not necessarily a single point of *failure*, if
  built durably — `agentic-ai-engineering-masterclass` Book 3's workflow-engine discussion).

## Event sourcing — a related, distinct idea worth not conflating with event-driven architecture
Storing every state change as an **immutable event**, with current state derived by replaying
the full event history, rather than storing only the current state directly — genuinely
different from "using events to communicate between services" (this section's main topic);
event sourcing is about **how state itself is stored**, not how services talk to each other,
though the two are often used together in practice.

**A real, close cousin already in this repo:** the append-only `consent_log`
(`supabase-engineering-masterclass` Book 2) — immutable records of what happened, never
mutated — is structurally adjacent to event sourcing's core idea (state as an immutable log of
what occurred), even though this repo doesn't derive current application state by replaying it.

## Common mistakes
- **Calling a simple work queue "event-driven"** — a targeted job assignment and a broadcast
  event with independent subscribers are genuinely different architectural shapes, and the
  distinction matters for reasoning about coupling and failure modes.
- **Choosing pure choreography for a flow with genuinely complex, branching logic** — the
  implicit, scattered-across-services logic becomes very hard to trace and debug past a
  certain complexity, exactly the reason orchestration exists as the alternative.
- **Conflating event sourcing with event-driven architecture** — related, often paired, but
  answering genuinely different questions (how is state stored, vs. how do services communicate).

## Mental model
**A queue is handing one specific letter to one specific person. Event-driven pub/sub is
posting an announcement on a public board that anyone interested can read and react to,
without the poster knowing or caring who does.** This repo's job queue is the former,
deliberately — every job has exactly one intended handler, not an open broadcast.

## Cheat sheet
```
Event-driven pub/sub → publisher doesn't know/care who's listening. Queue → targeted, specific work assignment.
This repo's job queue → a QUEUE, not event-driven pub/sub — a real, precise distinction
Choreography → no central coordinator, logic scattered across services. Orchestration → central, traceable logic.
Event sourcing → state stored as an immutable event log, replayed to derive current state — DIFFERENT from pub/sub
```

## Exercise
Design a hypothetical event-driven extension to this repo — e.g., a `"note.signed_off"` event
that multiple independent subscribers (an analytics service, a notification service, an audit
log) could each react to without knowing about each other. Contrast this explicitly against
how the existing job queue handles a single, targeted piece of work — what changes about
failure handling once you move from "one queue, one worker" to "one event, many independent
subscribers"?

---

# Series Roadmap
- Book 1 — CAP Theorem & Distributed Systems Fundamentals
- **Book 2 (this book)** — Architectural Styles
- **Book 3** — Fault Tolerance, Sharding & the HLD↔LLD Skill
