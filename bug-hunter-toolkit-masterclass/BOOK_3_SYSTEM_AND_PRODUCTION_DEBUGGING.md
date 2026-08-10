# Bug Hunter Toolkit Masterclass
## Book 3 — System & Production Debugging: Docker, SQL, Logs, Incident Response

**Cross-references, heavy in this book:** `PRODUCTION_OPERATIONS_MASTERY.md` owns the
incident-response framework and this repo's real correlation-ID logger. `BACKEND_FUNDAMENTALS.md`
§4.1 owns `EXPLAIN ANALYZE` mechanics. `supabase-engineering-masterclass` Book 3 owns RLS
impersonation debugging. This book is the tool-level "how do you actually drive these" layer
underneath all three, plus Docker debugging (🌐, this repo doesn't use Docker) and the
synthesis of everything in this whole series into one final root-cause-analysis method.

---

## Production Story
A production incident: the API is returning 500s intermittently. Logs show the error, but not
*why* — a database connection error with no further context. Is it a genuine outage, a
connection-pool exhaustion, a slow query timing out, or a bad deploy? **Each of these four
hypotheses needs a different tool from this book to confirm or rule out** — logs alone
narrowed it to "database-related," not to a specific, actionable cause. This chapter is about
having the right next tool ready for each hypothesis, not just staring harder at the same log line.

---

# Part I — Docker Debugging 🌐

> Not used in this repo (`codebase-reverse-engineering-series` Book 2 already confirms this) —
> general pattern, real and standard practice elsewhere.

## The real commands, and what each actually reveals
```bash
docker logs -f <container>          # stream a container's stdout/stderr live
docker exec -it <container> sh       # get an actual shell INSIDE the running container
docker stats                          # live CPU/memory/network usage per container
docker inspect <container>             # full config: env vars, mounts, network, resource limits
```
**`docker exec -it ... sh` is the single most valuable one** — it lets you actually poke around
inside a running container's filesystem and process list exactly as if you'd SSH'd into a real
machine, which is often the fastest way to confirm "is the config file actually what I think
it is, inside the container" rather than guessing from the Dockerfile alone.

## The specific failure modes worth knowing
- **OOMKilled** — the container was killed by the OS for exceeding its memory limit (visible
  via `docker inspect`'s exit code / Kubernetes' equivalent pod status,
  `devops-engineering-masterclass` Book 1) — a real, common production failure that looks like
  a crash but is actually a resource-limit configuration issue.
- **A container that starts and immediately exits** — usually means the main process itself
  crashed on startup; `docker logs` on the stopped container (it still has logs even after
  exiting) is the first thing to check, before assuming anything about the orchestrator.

## Common mistakes
- **Debugging a containerized app's behavior purely from outside** (guessing at what's inside
  from the Dockerfile) instead of `docker exec`-ing in to check directly — the container-level
  equivalent of trusting documentation over reading the actual running system.
- **Not checking `docker logs` on an already-exited container** — logs persist after exit;
  this is often the fastest, first diagnostic step for a container that won't stay up.

## Cheat sheet
```
docker exec -it <container> sh → an actual shell inside the running container — the most valuable command
docker logs -f <container> → live streaming logs, including on an already-exited container
OOMKilled → died from exceeding its memory limit, looks like a crash, is actually a config issue
```

## Exercise
For a hypothetical containerized version of this repo's own API, write the exact debugging
sequence (which commands, in what order) you'd run if the container kept restarting every
few minutes.

---

# Part II — SQL Debugging (Bridge, Not a Rebuild)

`BACKEND_FUNDAMENTALS.md` §4.1 already covers reading `EXPLAIN ANALYZE` output — seq scan vs
index scan, the "estimated vs actual rows" mismatch signal. `supabase-engineering-masterclass`
Book 3 already covers the specific RLS-debugging technique (impersonation via Studio's SQL
editor). **The one genuinely new addition here:** lock investigation.

## Diagnosing a stuck query — is it slow, or is it blocked?
A query that "hangs" is either genuinely slow (a missing index, a huge table scan) or **blocked
waiting on a lock** held by a different transaction — two completely different problems with
completely different fixes, easily confused from the outside since both just look like "the
query never returns."
```sql
-- Postgres: what's currently running, and is anything waiting on a lock?
SELECT pid, state, wait_event_type, query FROM pg_stat_activity WHERE state != 'idle';
-- what's blocking what, specifically:
SELECT blocked.pid AS blocked_pid, blocking.pid AS blocking_pid, blocked.query
FROM pg_locks blocked JOIN pg_locks blocking
  ON blocked.locktype = blocking.locktype AND blocked.granted = false AND blocking.granted = true
JOIN pg_stat_activity blocked_a ON blocked_a.pid = blocked.pid
JOIN pg_stat_activity blocking_a ON blocking_a.pid = blocking.pid;
```
**This directly connects to `BACKEND_FUNDAMENTALS.md` §4.1's deadlock discussion** — a query
"stuck" waiting on a lock isn't a deadlock (which Postgres detects and resolves automatically
by killing one transaction) — it's a **normal**, legitimate wait for a lock that will
eventually be released when the *holding* transaction commits or rolls back, which can still
look identical to a hang from the waiting query's perspective if that other transaction is
itself stuck (an open transaction left idle by a bug, never committed).

## Common mistakes
- **Assuming a slow query is always a missing-index problem** without first checking whether
  it's actually blocked on a lock — `EXPLAIN ANALYZE` on a lock-blocked query shows a
  perfectly reasonable plan, because the plan isn't the problem; the wait is.
- **Not checking for a long-running idle transaction** holding a lock — a genuinely common
  real cause: a transaction opened, a lock acquired, and then the application code never
  actually commits or rolls back (a missed `finally` block, an unhandled early return).

## Cheat sheet
```
pg_stat_activity → what's currently running, and its wait state
pg_locks (joined against itself) → exactly WHAT is blocking WHAT — the blocking pid, specifically
A "stuck" query: rule out LOCK-BLOCKED before assuming it's a missing-index/slow-plan problem
```

## Exercise
Simulate a lock-blocked query locally (open a transaction, don't commit it, run a conflicting
query from a second connection). Use the queries above to identify the blocking transaction.

---

# Part III — Log Analysis (Bridge, Not a Rebuild)

`PRODUCTION_OPERATIONS_MASTERY.md` already covers this repo's real `AsyncLocalStorage`-based
correlation-ID logger in depth. **The tool-level addition here:** actually querying logs at
scale, once you have more than a screen's worth to search through.

## `grep`/`jq` for structured JSON logs — this repo's actual log format
```bash
# this repo's logger emits JSON lines — find every log line for one correlation ID
grep '"correlationId":"abc-123"' app.log | jq .
# find every ERROR-level log in the last hour, sorted by timestamp
jq 'select(.level == "error")' app.log | jq -s 'sort_by(.timestamp)'
```
**Why JSON-lines logging (this repo's real choice, per `PRODUCTION_OPERATIONS_MASTERY.md`)
specifically enables this:** plain-text logs need fragile regex to extract structured fields;
JSON-lines logs are queryable with `jq` directly, field by field, without guessing at a log
line's exact format — the same "structured beats plain text for machine querying" principle
that makes the whole correlation-ID system actually usable at real log volume.

## Log aggregation query patterns, generalized beyond one file
At real scale (a log aggregator like Datadog/Better Stack, per `PRODUCTION_OPERATIONS_
MASTERY.md`'s own "when this stops being enough" note), the same `jq`-style field queries
become the aggregator's own query language — filtering by correlation ID, level, or a specific
field value is the exact same *mental* operation, whether you're running `jq` against a local
file or a hosted aggregator's search bar.

## Common mistakes
- **Grepping plain-text log lines with fragile regex** when the actual logs are already
  structured JSON — reinventing field extraction `jq` already does natively and reliably.
- **Searching logs without a correlation ID to filter by** — exactly the problem this repo's
  own logger comment describes solving; without it, finding "every log line for this one
  request" means guessing by approximate timestamp instead of a precise, reliable filter.

## Cheat sheet
```
JSON-lines logs + jq → queryable by field directly, no fragile regex needed
grep '"correlationId":"X"' | jq . → the actual, real pattern for finding one request's full log trail
At scale, a log aggregator's query bar ≈ the same jq-style field filtering, just hosted
```

## Exercise
Using this repo's real logger format (`apps/api/src/lib/logger.ts`), write the exact `jq`
command to find every `error`-level log line for a specific `sessionId` field value.

---

# Part IV — Incident Response & Root Cause Analysis: The Synthesis

> The full incident-response framework (detect → mitigate → root-cause → prevent, blameless
> postmortems) is in `PRODUCTION_OPERATIONS_MASTERY.md` Part 2. This is the final synthesis —
> which tool from this entire toolkit answers which specific diagnostic question, in order.

## The actual decision tree, tool by tool
```
1. Something's wrong — WHERE? Check logs (Part III) with the correlation ID from the report
2. Is it slow, or actually broken? Network tab (Book 1) or curl -w (Book 2) for timing
3. Database-related? Check pg_stat_activity/pg_locks (Part II) — blocked, or genuinely slow?
4. Memory-related? Heap snapshot comparison (Book 1, Part III)
5. Can't reproduce locally? Intercepting proxy (Book 2, Part III) to see the EXACT real request
6. Container/infra-related? docker logs / exec (Part I), or the platform's own equivalent
7. Root cause found — is it recoverable NOW (mitigate first) or does it need code (root-cause after)?
```
**This is the actual point of this whole three-book series** — not memorizing every tool in
isolation, but having a fast, confident answer to "which tool answers THIS specific question"
under real incident pressure, when guessing wrong costs real time.

## Root cause analysis — the "5 Whys" technique, briefly
A simple, real technique for pushing past the first, shallow explanation: ask "why" five times,
each answer becoming the next question. *"The API returned 500s" → why? "Database connection
failed" → why? "Connection pool exhausted" → why? "A slow query held connections too long" →
why? "Missing index on a filtered column" → why did that ship? "No load testing on this
endpoint caught it"* — the fifth "why" is usually where a genuine **process** fix lives
(`qa-engineering-masterclass` Book 3's performance-testing gap), not just a technical patch —
exactly the distinction `PRODUCTION_OPERATIONS_MASTERY.md`'s blameless-postmortem discussion
cares about: fixing the missing index resolves *this* incident; fixing the missing load test
prevents the *next* one.

## Common mistakes
- **Stopping at the first plausible explanation** instead of continuing to ask why, missing
  the actual process gap that let the technical cause ship in the first place.
- **Reaching for a random tool from this toolkit without first narrowing the hypothesis space**
  via logs — the decision tree above exists specifically to avoid "let's fire up Wireshark" as
  a first move when the correlation ID in the logs would have narrowed it in ten seconds.

## Mental model
**This entire three-book toolkit is a set of specialized lenses, and incident response is
knowing which lens answers which specific question, in the right order — logs first (they're
free and instant), then the specific tool that confirms or rules out your leading hypothesis,
never reaching for every tool at once out of panic.**

## Cheat sheet
```
Decision order: logs (narrow WHERE) → timing (network/curl) → DB locks → heap → proxy → container
5 Whys → push past the first shallow explanation to the actual PROCESS gap, not just the technical one
Fixing the immediate cause resolves THIS incident. Fixing the process gap prevents the NEXT one.
```

## Exercise
Using the Production Story at the top of this book (intermittent 500s, database-related error,
unclear cause), walk the full decision tree step by step — name the exact tool/command from
this series you'd reach for at each step, in order, to narrow from "database-related" down to
one of the four specific hypotheses named in the story.

---

# Series Complete
- Book 1 — Browser & Application Debugging
- Book 2 — API & Network Debugging
- **Book 3 (this book)** — System & Production Debugging
