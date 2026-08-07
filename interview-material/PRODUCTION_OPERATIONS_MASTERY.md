# Production Operations & Decision-Making

**The gap this closes:** every other file prepares you to answer a question well. None of
them prepare you for *"walk me through a production incident,"* *"how would you monitor
this,"* or *"how do you decide whether this is safe to ship"* — a distinct interview category
at this tier, often folded into system design or behavioral rounds rather than asked as its
own thing, which is exactly why it's easy to be underprepared for.

**Grounded in real code** — [apps/api/src/lib/logger.ts](../apps/api/src/lib/logger.ts) and
[apps/api/src/index.ts](../apps/api/src/index.ts) (the `/health` vs `/ready` split) are quoted
below, not paraphrased. You've already made several of these decisions correctly; this file
is mostly about being able to *name* and *defend* judgment you've already exercised.

---

# 1. Observability — the three pillars, and what you've actually built

**Logs, metrics, and traces** are the standard three pillars — each answers a different
question, and knowing which one to reach for is the actual skill:

| Pillar | Answers | Cost |
|---|---|---|
| **Logs** | "What happened, in detail, for this one event?" | Cheap to add, expensive to search at scale without structure |
| **Metrics** | "How is the system behaving in aggregate, over time?" | Cheap to store (pre-aggregated numbers), coarse — no per-request detail |
| **Traces** | "Where did the time go, across services, for this one request?" | Most setup cost, most valuable for diagnosing latency in a multi-service system |

## Your real logger — the problem it names precisely

```ts
// apps/api/src/lib/logger.ts
/**
 * PROBLEM IT SOLVES: apps/api previously had 25+ raw console.log/
 * console.error calls with ad-hoc [tag] prefixes and no way to correlate
 * them — a single request's log lines had no shared identifier tying them
 * together. Diagnosing "what happened for this one doctor's request" meant
 * reading everything and guessing by timestamp.
 */
```

**Two decisions here worth explaining unprompted, not just describing:**

1. **Correlation IDs via `AsyncLocalStorage`, not a manually-threaded parameter.** Every log
   call inside a request — including a background job that request kicked off — automatically
   carries the same `correlationId`, without every function in the call chain needing to
   accept and forward an extra parameter. This is the actual answer to "how do you trace one
   user's request through a system with async, decoupled work" — a real, non-trivial design
   decision, not boilerplate.
2. **Structured JSON lines to stdout, not a log aggregator.** The comment is explicit about
   *why this is currently correct and when it stops being enough*: Render's free tier gives
   stdout capture and nothing else. JSON lines are queryable by any aggregator you'd point at
   that stream later (the code names Datadog, Better Stack) without changing a single call
   site — the investment was in a **format that scales forward**, not in infrastructure you
   don't need yet.

### Follow-up
"Why not just add a real APM tool now instead of writing your own logger?" — because at this
scale and budget, a hosted APM's value (dashboards, alerting, long retention) doesn't yet
outweigh its cost, and the JSON-lines format is specifically chosen so that adopting one later
costs nothing at the call sites — only the sink changes. This is "build for the scale you
have, in a shape that doesn't block the scale you might need" — a genuinely mature answer.

## Liveness vs readiness — you've already made this distinction correctly

```ts
// apps/api/src/index.ts
// Liveness: cheap, unconditional. This is what Render's healthCheckPath hits
// to decide whether to restart the instance — it must NOT depend on
// Supabase/Gemini reachability, or a transient upstream blip would cause
// Render to kill and restart a perfectly healthy process.
app.get("/health", (_req, res) => { res.json({ ok: true }); });

// Readiness: actually checks the dependencies a request would need.
app.get("/ready", async (_req, res) => {
  const checks = { database: ..., gemini_configured: ... };
  res.status(ready ? 200 : 503).json({ ready, checks });
});
```

**This is a genuinely important distinction, and most junior engineers get it wrong in
exactly one of two directions** — either one endpoint checks everything (so a database blip
causes the orchestrator to kill and restart a perfectly healthy process, which can't fix a
database being down and just adds churn), or `/health` always returns `{ok:true}`
unconditionally regardless of real dependency health (which is the exact bug your own
`docs/PRODUCTION_ENGINEERING.md` documents fixing).

- **Liveness** — "is the process itself alive and not deadlocked?" Used by an orchestrator to
  decide whether to **restart** the instance. Must stay cheap and dependency-free.
- **Readiness** — "can this instance actually serve a real request right now?" Used to decide
  whether to **route traffic** to it. Should check real dependencies.

**Conflating them is the actual failure mode to name if asked:** a database outage would cause
every instance's combined health check to fail, triggering a restart storm across your whole
fleet — restarting processes that were never the problem, adding load to a database that's
already struggling, and potentially taking the whole service down harder than the original
outage would have.

## Metrics and alerting — what you don't have, and how to talk about it honestly

Your system currently has Sentry for error capture (see `jobs.ts` — errors during job
processing are captured with `sessionId`/`jobId`/`jobType` tags), but no dedicated metrics
pipeline (Prometheus/Grafana-style dashboards, custom counters/gauges/histograms). **Say this
directly if asked** — "I have error tracking via Sentry, tagged with enough context to find a
specific failing job, but no dashboarded metrics yet — job queue depth, processing latency
p50/p95, ASR provider error rate by vendor are the ones I'd add first, since those are exactly
the numbers that would tell me the system is degrading before a user reports it."

### What makes a good alert vs a noisy one
- **Alert on symptoms users feel, not every internal event.** "Error rate on the notes
  endpoint exceeded 5% for 5 minutes" is a good alert. "A single job retry happened" is not —
  that's the *system working as designed* (your queue's whole point is that transient failures
  retry silently).
- **Every alert should have an obvious next action.** An alert nobody knows how to respond to
  trains people to ignore alerts — the single biggest cause of alert fatigue, which is more
  dangerous than having no alerts at all, because it hides the ones that matter.
- **SLIs / SLOs / error budgets, briefly:** an SLI (Service Level Indicator) is a measured
  number — e.g., "% of requests under 500ms." An SLO (Objective) is the target — "99% of
  requests under 500ms, measured over 30 days." The **error budget** is the allowed slack
  (1% here) — spend it on shipping riskier changes faster; when it's exhausted, prioritize
  reliability work over new features. This reframes "reliability vs velocity" as a number,
  not a vibe-based argument between teams.

---

# 2. Incident response — the framework, not just "fix it"

## The standard shape of handling a live incident
1. **Detect** — via alert or a user report. (Note: a user report *is* a valid detection
   mechanism, but it means your monitoring has a gap — worth flagging as a follow-up action,
   not just moving past it.)
2. **Triage severity** — is this affecting all users or a subset? Is data being lost, or just
   delayed? This decides urgency, not vibes.
3. **Mitigate first, root-cause later.** Restart the bad instance, roll back the bad deploy,
   flip a feature flag off — **stop the bleeding before you understand why it happened.** A
   surprisingly common mistake under pressure is spending the first 20 minutes trying to fully
   understand a bug instead of just rolling back the change that shipped 10 minutes before the
   alert fired.
4. **Communicate** — even a short "we're aware, investigating" beats silence, for both users
   and any internal stakeholders.
5. **Root-cause once mitigated** — now you have time to actually understand *why*, without the
   pressure of live user impact.
6. **Blameless postmortem** — write down what happened, why, and what changes (not who to
   blame) prevent recurrence. "Blameless" isn't a nicety — it's what makes people report
   honestly instead of covering up near-misses, which is the only way an organization actually
   learns from incidents instead of just punishing the last person who touched the code.

### Follow-up — a real, honest example from your own system
"Tell me about an incident, real or hypothetical, in your own system." — the honest, strong
answer is the one your own STAR story already contains: jobs silently lost on Render's
free-tier idle spin-down, discovered via **testing, not a live incident** (a real strength —
catching it before a doctor lost data). Walk through it using this exact framework: detection
(you noticed during testing, not via alerting — an honest gap), mitigation (the durable
Postgres queue design), and what a *real* postmortem-style fix looked like:
`recoverOrphaned()` at boot plus `reapStuckJobs()` on every poll tick, covering both the
crashed-at-boot case and the hung-but-alive-process case.

## Rollback strategy — know the actual mechanisms, not just "we'd roll back"
- **Revert the deploy** — simplest, works when the previous version is known-good and the
  database schema is backward-compatible with it
- **Feature flag kill switch** — turn off the *feature*, not the deploy, if the bad code is
  gated behind a flag — faster than a full redeploy, and doesn't require reverting unrelated
  changes that shipped in the same release
- **Database migration rollback** — the hard case. This is exactly why `DATA_LAYER_MASTERY.md`
  §2 stresses forward-only migrations: rolling back *code* is easy; rolling back a *schema
  change that's already been written to* by the new code is not — you can't un-write data a
  rolled-back version doesn't know how to read. This is why risky migrations get split into
  safe, sequenced steps (add nullable column → backfill → make it required → remove old column
  in a *later*, separate deploy) rather than one atomic all-or-nothing change.

---

# 3. Safe rollout strategy

## Feature flags
Ship code **dark** (deployed but inactive), then turn it on independently of deployment —
decoupling "is this code in production" from "is this code active for users." Lets you: test
in production safely, roll out to a percentage of users, and turn a bad feature off instantly
without a redeploy (which is the actual fast rollback path, faster than a revert-and-redeploy
cycle).

## Canary and blue-green deploys — the decision between them
- **Canary** — route a small percentage of real traffic to the new version, watch its error
  rate/latency, ramp up gradually if healthy. Catches problems with real traffic before they
  hit everyone, at the cost of running two versions simultaneously for a while (which is
  exactly why backward-compatible schema changes matter — both versions may be live at once).
- **Blue-green** — two complete environments; traffic switches atomically. Faster full
  rollback (flip back instantly) but doesn't catch a bug gradually — everyone hits the new
  version at once, the moment you switch.

**When to reach for canary over blue-green:** when you want to limit blast radius on a genuine
unknown (a risky change, an unfamiliar dependency) rather than just wanting a fast on/off
switch between two known-good states.

## Database migrations in production — the operational half of the schema question
`DATA_LAYER_MASTERY.md` covered the SQL/schema side; the operational question is **when** to
run it relative to a deploy. A migration that locks a large table during a schema change can
itself cause an outage — for a genuinely large table, prefer additive, non-locking changes
(add a column, don't rewrite one) and run heavier changes (like adding an index) with
`CREATE INDEX CONCURRENTLY` in Postgres specifically to avoid locking writes during the build.

---

# 4. Technical decision-making frameworks

## Build vs. buy
Build when the capability is close to your actual differentiator (your ASR provider
abstraction — swapping vendors is core to your product's flexibility). Buy/use a managed
service when it's genuinely undifferentiated infrastructure (you didn't build your own auth
provider — Supabase Auth; you didn't build your own error tracking — Sentry). **The actual
skill being tested:** can you articulate *why* a specific piece was worth building versus
reaching for an existing tool, not just that you made a choice.

## When to introduce a new dependency
Every new dependency is an ongoing maintenance/security-patch burden and a new supply-chain
trust boundary — and often unnecessary if a smaller tool, the standard library, or a few lines
of code already covers it. **A good answer names the real cost**, not just "it seemed
useful" — the same "no unrequested abstractions, reuse before you add" instinct good
engineers are graded on in code review, not just in an interview.

## Tech debt vs. shipping features
Tech debt is a legitimate trade-off, not automatically bad — the failure mode is *undisclosed*
debt, not debt itself. A team that consciously takes on debt to hit a deadline, and tracks it,
is making a reasonable engineering trade-off. A team that doesn't realize it has debt is the
one that gets surprised later. **The practical answer:** "I'd ship the faster version now,
write down explicitly what was cut and why, and treat paying it down as a scheduled decision —
not something that happens only when it becomes an emergency."

## Architecture Decision Records (ADRs) — worth naming
A short, versioned document capturing: the decision, the context that drove it, the
alternatives considered, and the consequences accepted. **Your `RESUME_DEFENSE_PACK.md` claims
are, structurally, ADRs after the fact** — "why Postgres queue over Redis/BullMQ" is exactly
an ADR's shape (context → alternatives → decision → consequences), just written retroactively
for interview prep instead of at decision time. Mentioning that you'd write these *prospectively*
on a real team, not just reconstruct them under interview pressure, is a mature answer.

---

# Exit check

- [ ] Explain the liveness/readiness distinction using your own `/health` vs `/ready` code,
      and the restart-storm failure mode that conflating them causes
- [ ] Explain why `AsyncLocalStorage`-based correlation IDs beat manually threading an ID
      through every function call
- [ ] Walk through the incident-response framework using your own Render spin-down story as
      the worked example — detection, mitigation, and the actual fix
- [ ] Explain why "mitigate first, root-cause later" is usually correct under live pressure
- [ ] Explain canary vs blue-green and when you'd choose each
- [ ] Explain why a migration needs to be split into safe sequential steps on a large,
      already-live table
- [ ] Give a real build-vs-buy call from one of your own projects, with the actual reasoning
