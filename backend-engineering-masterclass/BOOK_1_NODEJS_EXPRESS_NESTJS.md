# Backend Engineering Masterclass
## Book 1 — Node.js, Express, NestJS

**Cross-references, not duplication:** the Node.js event loop as a *language* mechanism is
already in `interview-material/JAVASCRIPT_TYPESCRIPT_MASTERY.md` §1. Auth theory (JWT/OAuth2),
caching strategy, and REST semantics are in `BACKEND_FUNDAMENTALS.md`. This book covers what
neither does: **the event loop under real server load** (not just microtask ordering),
**Express's actual middleware mechanics**, grounded in this repo's real API, and **NestJS** —
an entirely different architectural philosophy for the same language, useful precisely because
contrasting it against what this repo *actually chose* teaches more than either alone.

---

## Production Story

Your Express API is handling 200 requests/second fine. Someone adds one new endpoint that does
`crypto.pbkdf2Sync(...)` — a synchronous, CPU-heavy password hash — inline in the request
handler. Within minutes, **every other endpoint** on the same process starts timing out, even
ones with zero relation to the new code. Nobody touched those routes. **This is a Node.js
runtime fact, not an application bug**: one blocking synchronous call on the single JS thread
stalls every concurrent request being served by that process, because there's only one thread
running your JS, full stop.

## The Business Problem
A backend framework choice isn't aesthetic — it's a bet on how the team will scale, both in
request volume and in engineer headcount. Express's minimalism is fast to start with and easy
to reason about at small scale; it also means **every team invents its own conventions** for
error handling, validation, and module structure — which becomes a real onboarding cost once
more than a couple of engineers touch the codebase. NestJS trades that flexibility for an
enforced structure. Neither is "correct" — the business problem each solves is different, and
picking wrong shows up as either "too much boilerplate for a small team" or "everyone
invented a different pattern and now nothing is consistent" months later.

## Why Node.js (as opposed to a thread-per-request server)
Node's whole value proposition is **non-blocking I/O on a single thread** — instead of
spinning up an OS thread per connection (expensive, memory-heavy at scale), one thread handles
many connections concurrently by never blocking on I/O; the moment an operation would block
(a DB query, a network call), Node hands it to **libuv**'s thread pool or the OS kernel and
moves on to the next piece of work, resuming this one via the event loop when the result is
ready. This is *why* Node genuinely excels at I/O-bound workloads (APIs, proxies, real-time
services) and is a poor fit for CPU-bound work (image processing, heavy computation) unless
that work is explicitly offloaded (worker threads, a separate service).

## How Senior Engineers Investigate an Unfamiliar Node Backend
1. Find the entry point (`app.listen`) and read middleware registration **in order** — Express
   executes middleware top-to-bottom, so order is semantically load-bearing, not stylistic
2. Find the error-handling middleware — is there exactly one central one, or scattered
   try/catch blocks with inconsistent response shapes?
3. Check for anything synchronous and CPU-heavy sitting in a hot request path — this is the
   single highest-value thing to grep for in an unfamiliar Node codebase, given the Production
   Story above
4. Identify what's stateful in-process (an in-memory rate limiter, a cache, a circuit
   breaker) — this is exactly what breaks the moment the service scales to multiple instances

---

# Part I — Node.js: The Event Loop Under Real Server Load

> The mechanical model (microtask vs macrotask queues, ordering) is in
> `JAVASCRIPT_TYPESCRIPT_MASTERY.md` §1. Here: what that model means for a **server handling
> concurrent requests**, which is a different question than "what order do these logs print."

## The single-thread consequence, restated for a server
Every request handler's **synchronous** code runs to completion before the event loop can
process anything else — including other requests already waiting. A handler that does
`for (let i = 0; i < 1e9; i++) {}` inline blocks *every other in-flight request* for the
duration, not just its own.

## libuv's thread pool — where the "async" I/O actually happens
Node's async I/O (file system, DNS lookups via `dns.lookup`, some crypto functions) is
implemented via **libuv**, which maintains its own small thread pool (default size 4) separate
from the single JS thread. Network I/O (HTTP calls, most database drivers) typically doesn't
even need this pool — it's handled by the OS's own async I/O primitives (epoll/kqueue/IOCP)
directly. **Knowing this distinction matters:** file-system-heavy work can exhaust the small
default thread pool and start queuing, even while network-bound work continues unaffected.

## Real production example — this repo's synchronous-work discipline
This repo's job processing deliberately runs **outside** the request/response cycle —
`apps/api/src/lib/jobs.ts`'s `claimNext()`/`runJob()`/`settle()` cycle is invoked by a poll
loop (`drain()`), not inline inside a route handler. A route that enqueues a job returns
immediately; the actual ASR/LLM work happens on a **separate tick of the event loop**,
triggered by `kickRunner()` — explicitly *not* awaited inline in the request handler
(documented in the code as "safe from request handlers"). **This is the direct architectural
answer to the Production Story above** — expensive work is structurally prevented from
blocking a request's response.

## The `cluster` module and worker threads — scaling within one machine
- **`cluster`** forks multiple **processes**, each with its own event loop and memory space,
  sharing a listening port — genuine parallelism for CPU-bound work spread across cores, at
  the cost of no shared memory (state must go through a shared store like Redis, or IPC).
- **Worker threads** (`node:worker_threads`) share memory more flexibly (via
  `SharedArrayBuffer`) and are lighter than full processes — the right tool for offloading a
  specific CPU-heavy computation without the full overhead of `cluster`.

**This repo runs single-instance** (Render free tier), which is exactly why its in-process
circuit breaker and rate limiter (Part III) work correctly today — and exactly what breaks the
moment `cluster` or multiple Render instances enter the picture (see `PRODUCTION_OPERATIONS_
MASTERY.md` and `SYSTEM_DESIGN_WORKBOOK.md` Design 2 #5 for the full failure mode).

## Common mistakes
- **Synchronous crypto/compression/JSON-parsing of large payloads inline in a hot route** —
  each blocks every concurrent request, not just its own.
- **Assuming `cluster` gives you shared in-memory state** — it doesn't; each forked process is
  fully isolated memory, a very common source of "why did my rate limiter/cache only catch
  half the traffic" bugs once `cluster` or multiple instances are introduced.
- **Confusing "async" with "runs in parallel."** A single Node process is still doing one
  thing at a time on its JS thread — async means *not blocking while waiting*, not literal
  parallel execution of your own JS.

## Mental model
**Node is one very fast waiter serving many tables, never standing at one table waiting for
the kitchen — but if a table asks the waiter to personally cook their meal at the table (a
synchronous CPU-heavy call), every other table waits until that's done.** Async I/O means
handing work to the kitchen (libuv/OS) and moving on; blocking a request means the waiter
personally stops serving everyone else.

## Cheat sheet
```
Single JS thread runs your code — one blocking sync call stalls EVERYTHING concurrent
libuv thread pool (default 4) → fs, dns.lookup, some crypto — NOT most network I/O
Network I/O → OS-level async primitives, not the libuv pool
cluster → separate PROCESSES, separate memory, shared port
worker_threads → shared-memory-capable, lighter than cluster, for CPU-bound offload
```

## Exercises
1. In this repo, trace `kickRunner()` in `apps/api/src/lib/jobs.ts` and confirm it's never
   `await`ed inside a route handler. Explain, in one paragraph, what would break if it were.
2. Write a route handler that deliberately blocks for 2 seconds synchronously
   (`Atomics.wait` or a busy loop). Fire two concurrent requests to it and a third to an
   unrelated endpoint. Confirm the third request also stalls — see it, don't just believe it.

---

# Part II — Express: Middleware Mechanics, Grounded in a Real API

## Why Express's model is "just functions in a chain"
Express has almost no built-in structure beyond one core idea: a request passes through an
ordered chain of functions (`(req, res, next) => ...`), each able to modify the request,
short-circuit with a response, or call `next()` to pass control forward. **This minimalism is
the whole design philosophy** — Express gives you the chain and nothing else; every convention
(where routes live, how errors are handled, how validation works) is a decision your team
makes, not one the framework makes for you.

## Real production example — this repo's actual middleware order
```ts
// apps/api/src/index.ts, in registration order
app.set("trust proxy", 1);
app.use(requestContext);       // correlation ID FIRST — every log line downstream needs it
app.use(helmet());             // security headers
app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.get("/health", ...);
app.get("/ready", ...);
// ...routers mounted after this point
```
**Order here is not stylistic — it's a dependency chain, exactly like the build-order
reasoning in `GIT_DOCKER_DEVOPS.md`'s CI pipeline discussion.** `requestContext` runs first
specifically because every middleware and route handler after it may want to log with a
correlation ID — registering it later would mean early middleware's logs have none. `helmet()`
runs before route handlers so security headers apply to every response, including error
responses.

## The error-handling middleware pattern — and the async gap it closes
```ts
// apps/api/src/middleware/error.ts
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
```
**Why this wrapper exists at all — a genuinely common Express footgun:** Express's error
handling was designed before `async`/`await` existed in the language. A **synchronous** throw
inside a route handler is caught automatically and routed to error middleware. An **async**
function's *rejected* promise is **not** — without `asyncHandler`, an unhandled rejection
inside an `async` route handler is silently swallowed (in older Express) or crashes the
process (Express 5 changes this, but this repo runs Express 4). `asyncHandler` exists purely
to bridge that gap: catch the rejection, forward it to `next(err)`, so it reaches the same
central error middleware every synchronous throw already reaches.

```ts
export class HttpError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) { ... }
}
```
A typed error class carrying its own HTTP status is what lets the **central** error middleware
respond correctly (`res.status(err.status)`) without every route needing to know response
formatting — route handlers just `throw new HttpError(404, "...")` and never touch `res`
directly on the error path.

## Real production example — stateful middleware and its scaling ceiling
```ts
// apps/api/src/middleware/rateLimit.ts (comment, quoted directly)
// DISTRIBUTED STORE: express-rate-limit's default store is in-memory, scoped
// to one process — fine for a single Render instance, but each instance in a
// multi-instance deploy would enforce its own separate budget instead of one
// shared across all of them. When UPSTASH_REDIS_REST_URL is set..., limits
// are enforced via @upstash/ratelimit against shared Redis instead...
```
**This is one of the best real examples of a general truth about Express middleware:** any
middleware holding state **in the process's own memory** (a rate limiter's counters, an
in-memory cache, a circuit breaker) is correct for exactly one instance and silently wrong the
moment a second instance joins — each gets its own independent copy of that state. This repo's
rate limiter explicitly documents both the current single-instance behavior *and* the
opt-in fix (a shared Redis store) — a genuinely mature way to handle a known scaling ceiling:
name it in the code, and provide the upgrade path, rather than silently letting someone
discover it in production.

**A second real, non-obvious decision from the same file:** the rate limiter's `keyGenerator`
decodes the JWT's `sub` claim **without verifying its signature** — deliberately, because the
limiter's job is only fair *bucketing*, not authentication (`requireAuth`, which does verify
the signature, still gates the route regardless). This lets per-doctor rate limiting work even
though the limiter runs *before* auth in the middleware chain — reading an unverified claim
for a non-security-critical purpose is a legitimate, deliberate tradeoff here, not a
vulnerability, precisely because nothing security-sensitive depends on that value being
authentic.

## Router composition
Express `Router()` instances let you group related routes and mount them at a path prefix:
```ts
app.use("/api/sessions", sessionsRouter);
```
This is Express's version of modular structure — each router file owns its own routes and
route-local middleware, composed together at the top level, without Express imposing any
particular folder convention (contrast with NestJS's enforced module system, Part III).

## Common mistakes
- **Forgetting `asyncHandler` (or equivalent) on an async route** — the single most common
  Express + async/await bug, and often invisible until the specific failure path that rejects
  actually fires in production.
- **Registering error middleware before other middleware/routes** — Express requires
  error-handling middleware (4-argument signature: `(err, req, res, next)`) to be registered
  **last**, after every route — registered earlier, it simply never gets reached for most errors.
- **Putting stateful logic in middleware without considering multi-instance deployment** — as
  above; correct locally, silently wrong at any scale beyond one process.
- **Not calling `next()` and not sending a response** — the request hangs forever with no
  response and no error; one of the most confusing Express bugs to diagnose because nothing
  visibly fails.

## Mental model
**Express middleware is an assembly line, and each station either does its job and passes the
part along (`next()`), or declares the part defective and pulls it off the line (sends a
response / throws to error middleware).** A station that does neither — forgets to call
`next()` and never responds — doesn't error, it just leaves the part on the belt forever,
which is exactly why a hung request with no error is such a distinctive Express failure mode.

## Cheat sheet
```
Middleware order = a dependency chain, not decoration — read top to bottom, seriously
asyncHandler(fn) — wrap every async route handler, or rejections vanish silently
Error middleware MUST be registered last, with 4 args: (err, req, res, next)
Stateful middleware (rate limits, caches, breakers) → check: does this survive 2 instances?
```

## Exercises
1. In this repo, read `apps/api/src/index.ts`'s middleware registration order top to bottom.
   For each middleware, write one sentence on why it's positioned where it is relative to the
   ones around it.
2. Write an Express route that `throw`s inside an `async` handler **without** `asyncHandler`.
   Confirm (by reading Express's actual behavior for your installed version) whether it's
   silently swallowed or crashes the process. Then wrap it and confirm the error reaches your
   central error middleware correctly.

---

# Part III — NestJS: The Opposite Philosophy, Same Language

## Why NestJS exists, as an answer to Express's minimalism
NestJS takes the position that Express's total lack of structure is a liability at scale —
every team reinvents conventions for modules, dependency injection, validation, and testing.
NestJS borrows heavily from Angular's architecture (decorators, dependency injection,
modules) and imposes it on the backend: **structure is enforced by the framework, not left to
convention.**

## The core building blocks
```ts
@Injectable()
export class SessionsService {
  constructor(private readonly db: DatabaseService) {}   // constructor injection
  async findOne(id: string) { return this.db.sessions.findUnique({ where: { id } }); }
}

@Controller("sessions")
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}
  @Get(":id")
  @UseGuards(AuthGuard)
  findOne(@Param("id") id: string) { return this.sessions.findOne(id); }
}

@Module({ controllers: [SessionsController], providers: [SessionsService] })
export class SessionsModule {}
```
- **`@Injectable()` + constructor injection** — NestJS's built-in **IoC (Inversion of Control)
  container** resolves and injects `SessionsService` automatically wherever it's requested,
  rather than each file manually constructing and passing its own dependencies. This is the
  same Dependency Inversion principle from `OOD_LLD_MASTERY.md`'s SOLID section, enforced by
  framework tooling rather than left to developer discipline.
- **`@Module`** — the explicit, enforced structural unit Express never gives you. Every
  feature groups its controllers and providers into a module, and modules compose into the
  app — directly comparable to this repo's own `apps/`/`packages/` monorepo boundaries, just
  enforced at the framework level within a single service instead of at the repo level.
- **Guards, Interceptors, Pipes** — NestJS's *typed*, *class-based* equivalents of Express
  middleware, each with a specific, framework-enforced responsibility:
  - **Guards** — authorization: can this request proceed? (`@UseGuards(AuthGuard)` is
    structurally identical in intent to this repo's own `requireAuth` middleware — same job,
    enforced via a class implementing a specific interface instead of a plain function)
  - **Pipes** — validation/transformation of incoming data (NestJS's built-in equivalent of
    this repo's Zod-before-database discipline — a `ValidationPipe` with a DTO class plays the
    same role `envSchema.safeParse` plays here)
  - **Interceptors** — wrap a handler's execution (logging, response transformation, caching)
    — roughly Express middleware that can also act *after* the handler runs, which plain
    Express middleware can only do awkwardly

## The real tradeoff — grounded in why this repo chose Express instead
This repo is a small team building a focused clinical tool with Express, raw SQL/Supabase, and
hand-rolled resilience primitives (a real circuit breaker, a real Postgres job queue) — NestJS's
enforced DI container and module system would add real structural overhead for a system of
this size, where the team already agrees on conventions because there are few enough people to
agree informally. **NestJS earns its overhead at a different point:** a larger team, many
services, and enough churn in personnel that *enforced* consistency (not just documented
convention) becomes worth the boilerplate. Neither choice is more "senior" — recognizing which
constraint you're actually under is the senior judgment call.

## Common mistakes
- **Choosing NestJS's structure for a small, single-team project "because it's more
  professional."** The overhead is real, and it isn't automatically worth paying — this repo's
  own choice of plain Express is a legitimate, defensible decision at its actual scale, not a
  gap.
- **Choosing plain Express for a large multi-team backend "to move fast," then re-inventing
  half of NestJS's conventions informally, inconsistently, per team.** The opposite mistake,
  and just as real.
- **Treating Guards/Pipes/Interceptors as just "NestJS's middleware" without understanding
  each has a distinct, framework-enforced responsibility** — mixing authorization logic into a
  Pipe, or validation logic into a Guard, defeats the structural clarity NestJS exists to provide.

## Mental model
**Express hands you a blank workshop with the tools on the wall — you decide where everything
goes. NestJS hands you a pre-organized toolbox with labeled drawers — faster to onboard a new
person into ("the validation logic is always in a Pipe"), slower to deviate from when you
genuinely need to.**

## Cheat sheet
```
@Injectable() + constructor injection  → NestJS's DI container resolves dependencies for you
@Module({ controllers, providers })     → the enforced structural unit Express never provides
Guards      → authorization ("can this proceed?")
Pipes       → validation/transformation of input (NestJS's Zod-equivalent role)
Interceptors → wrap execution (logging, response shaping, caching)
```

## Exercises
1. Take this repo's `requireAuth` middleware (Express, plain function) and sketch — in
   comments, no need to actually run NestJS — what the equivalent `AuthGuard` class would look
   like, using `@UseGuards`.
2. Take this repo's `envSchema.safeParse` pattern from `apps/api/src/lib/config.ts` and sketch
   the equivalent as a NestJS `ValidationPipe` + DTO class. Note what's structurally enforced
   in the NestJS version that's only convention in the Express/Zod version.

---

# Series Roadmap
- **Book 1 (this book)** — Node.js, Express, NestJS
- **Book 2** — FastAPI, Django, Spring Boot: cross-language framework philosophy
- **Book 3** — REST/GraphQL API design, auth/authz per framework, message queues (Kafka/
  RabbitMQ/SQS), background jobs beyond this repo's own queue, framework-specific security,
  scaling patterns
