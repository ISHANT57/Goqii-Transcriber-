# DevOps Engineering Masterclass
## Book 3 — Observability & Traffic Management

**Grounding note:** this repo has real, hand-rolled logging and health checks
(`PRODUCTION_OPERATIONS_MASTERY.md`) but no Prometheus, Grafana, OpenTelemetry, or Nginx —
those sections are 🌐 general pattern, teaching the tooling a team would reach for once
hand-rolled solutions (this repo's actual current stage) stop being enough.

---

## Production Story
An API's error rate has been climbing for three hours. Nobody noticed, because "check the
logs" means SSHing into a box and grepping — by the time a user complaint surfaces it, the
problem has been live long enough to affect hundreds of requests. **This is the gap between
"we have logs" and "we have observability"** — logs that exist are not the same as a system
that actively tells you something is wrong before a human goes looking.

## The Business Problem
Every tool in this book exists to close the gap between "the data needed to diagnose an issue
technically exists somewhere" and "someone is told about the issue before a customer is." That
gap is measured in minutes-to-detection during an incident, and minutes-to-detection is
usually the single largest lever on minutes-to-resolution.

---

# Part I — Monitoring, Logging, Observability: The Distinction

> `interview-material/PRODUCTION_OPERATIONS_MASTERY.md` already covers this repo's real
> structured logger (`AsyncLocalStorage` correlation IDs) and the three-pillars framework
> (logs/metrics/traces) in depth. Restated briefly, then extended into real tooling below.

- **Monitoring** — watching known metrics against known thresholds ("alert if error rate >5%")
- **Logging** — a record of discrete events, for detailed after-the-fact investigation
- **Observability** — the *capability* to answer novel questions about system behavior you
  didn't anticipate in advance, by combining and correlating signals — not a single tool, a
  property of the whole system's instrumentation

**The practical distinction that matters:** monitoring answers questions you thought to ask
in advance (a dashboard, a threshold alert). Observability is what lets you answer a question
you're asking for the first time, live, during an incident you didn't predict — which is
exactly why structured, correlated data (this repo's correlation-ID logger) matters more than
raw log volume.

---

# Part II — Prometheus: Metrics, Pull-Based

## The pull model — the actual architectural decision worth understanding
Unlike most logging pipelines (services push logs outward), Prometheus **scrapes** — it polls
each service's `/metrics` HTTP endpoint on an interval, pulling current values. **Why pull, not
push:** Prometheus itself controls the scrape schedule and can detect a target that's stopped
responding entirely (a service that's down produces *no* pushed metrics, indistinguishable
from "nothing to report"; a target Prometheus can no longer scrape is an unambiguous, directly
detectable signal).

```
# what a /metrics endpoint actually exposes — plain text, one line per sample
http_requests_total{method="GET",status="200"} 48213
http_request_duration_seconds{quantile="0.99"} 0.412
```

## The four metric types
| Type | Behavior | Example |
|---|---|---|
| **Counter** | Only ever increases (until a restart resets it to 0) | Total requests served |
| **Gauge** | Goes up or down freely | Current queue depth, memory usage |
| **Histogram** | Buckets observations, enables percentile queries | Request latency distribution |
| **Summary** | Similar to histogram, percentiles calculated client-side instead of server-side | Latency, when you want exact quantiles pre-computed |

**Connects directly to this repo's own real gap:** `PRODUCTION_OPERATIONS_MASTERY.md` names
job-queue depth and ASR provider latency p50/p95 as the first metrics it would add. A
histogram is precisely the metric type for "latency p95" — buckets of observed durations, with
percentile computed at query time across however many samples fell in each bucket.

## PromQL — the query language, briefly
```promql
rate(http_requests_total{status="500"}[5m])   # 500-error rate over a 5-minute rolling window
histogram_quantile(0.95, request_duration_seconds_bucket)  # p95 latency
```
`rate()` over a counter is the standard way to turn "always increasing total" into "how fast
is this actually happening right now" — a raw counter value alone tells you almost nothing
useful; its *rate of change* is where the signal lives.

## Common mistakes
- **Using a Gauge for something that should be a Counter** (or vice versa) — a counter that
  can decrease breaks `rate()`'s assumptions; a gauge treated as monotonic hides real
  fluctuation.
- **Alerting on a raw metric value instead of a rate or a percentile** — "500 total errors" is
  meaningless without knowing the time window and total request volume; "5% error rate over 5
  minutes" is actionable.
- **Scraping too infrequently for the metric's actual volatility** — a 5-minute scrape interval
  on a metric that spikes and recovers in 30 seconds simply never observes the spike at all.

## Mental model
**Prometheus doesn't wait to be told something's wrong — it walks around every few seconds,
checking on everyone, and immediately notices the moment someone stops answering the door.**

## Cheat sheet
```
Pull-based scraping → Prometheus polls /metrics; a silent target IS itself a detectable signal
Counter → only increases. Gauge → up or down freely. Histogram → bucketed, enables percentiles.
rate(counter[5m]) → the actual useful signal, not the raw ever-growing total
histogram_quantile() → the standard way to compute p95/p99 latency from bucketed data
```

## Exercise
Design a `/metrics` endpoint for this repo's real job queue (`apps/api/src/lib/jobs.ts`) —
name at least one Counter, one Gauge, and one Histogram you'd expose, and justify each type
choice.

---

# Part III — Grafana: Visualization

## What it adds on top of Prometheus
Grafana doesn't store data — it queries Prometheus (and other sources) and renders
**dashboards**: time-series graphs, single-stat panels, heatmaps. Its real value is making a
sprawling set of PromQL queries into something a human can glance at and immediately assess —
and **alerting rules** that trigger notifications (Slack, PagerDuty, email) when a query
crosses a threshold for a sustained period.

## The dashboard design principle that actually matters
A dashboard with 40 panels, all the same visual weight, teaches nobody anything at a glance —
the real skill is **hierarchy**: the 3-5 numbers that answer "is the system healthy right now"
at the top, in large panels, with drill-down detail available but not competing for attention.
**Directly the same instinct as `dataviz` design principles generally** — more data shown is
not the same as more insight communicated.

## Common mistakes
- **Alert rules with no sustained-duration requirement** — a metric crossing a threshold for
  one single scrape (a momentary blip) shouldn't page anyone; require the condition to hold
  for a real window (`for: 5m` in Prometheus alerting rules) to avoid alert fatigue — directly
  the same "every alert should have an obvious next action, and false alarms train people to
  ignore real ones" principle from `PRODUCTION_OPERATIONS_MASTERY.md`.
- **A dashboard nobody actually looks at** until an incident, at which point it's unfamiliar —
  a good dashboard is checked routinely enough that its normal baseline is already known before
  an incident, so a deviation is immediately recognizable as one.

## Mental model
**Grafana is the windshield, not the engine.** Prometheus does the actual sensing; Grafana is
what lets a human glance at the dashboard and instantly know whether to worry, the same way a
dashboard tells a driver "check engine" without them personally monitoring cylinder pressure.

## Cheat sheet
```
Grafana queries Prometheus (and others) — doesn't store data itself
Dashboard hierarchy: 3-5 top-level health numbers, large; detail available but not competing
Alert rules need a sustained-duration requirement (for: 5m) — momentary blips shouldn't page anyone
```

## Exercise
Sketch (as a list of panels, top to bottom) a dashboard for this repo's API — what 3-5 numbers
would you put at the very top to answer "is this healthy right now" at a glance?

---

# Part IV — OpenTelemetry: Traces Across Services

## Why tracing is the third pillar, and why it's the hardest to add after the fact
Logs and metrics are per-service. A **trace** follows one request across every service it
touches — this repo's own request-flow diagram
(`codebase-reverse-engineering-series/BOOK_2`, Part III, Q4) IS what a trace visualizes,
automatically, instead of hand-drawn: a span for the API route, a child span for the job
claim, a child span for the ASR provider call, each with its own duration, nested to show
exactly where time was actually spent across the whole request's lifetime — not just within
one process.

## OpenTelemetry's actual role — a vendor-neutral standard, not a backend
OTel is an **instrumentation** standard (SDKs, auto-instrumentation for common frameworks) that
exports traces/metrics/logs in a common format to *any* compatible backend (Jaeger, Honeycomb,
Datadog, Grafana Tempo) — the point is avoiding vendor lock-in on the instrumentation layer
itself, so switching observability backends later doesn't mean re-instrumenting the whole
codebase.

```js
const tracer = trace.getTracer("gooqi-api");
const span = tracer.startSpan("claimNextJob");
try { /* ... */ } finally { span.end(); }
```
**This repo's own correlation-ID logger (`AsyncLocalStorage`) is a lightweight, hand-rolled
precursor to exactly this idea** — a single ID threading through a request's lifetime, letting
you find every related log line. OpenTelemetry generalizes that same idea into a structured,
timed, nested tree spanning multiple services, with a UI built specifically for visualizing it.

## Common mistakes
- **Adding tracing only after a multi-service architecture already exists and is hard to
  diagnose** — the instrumentation is far cheaper to add from the start than retrofitted
  across services that already have inconsistent context-propagation.
- **Confusing OpenTelemetry (the standard/SDK) with a specific backend** — OTel exports data;
  you still need Jaeger/Tempo/a vendor to actually store and visualize it.

## Mental model
**If logs are individual diary entries and metrics are a fitness tracker's daily summary, a
trace is a GPS track of one specific trip — every stop, every duration, in order, across the
whole journey, not just one location's records.**

## Cheat sheet
```
Trace → follows ONE request across every service, as nested timed spans
OpenTelemetry → the vendor-neutral instrumentation standard, not a backend itself
This repo's correlation-ID logger → a real, hand-rolled precursor to the same core idea
```

## Exercise
Using this repo's own request-flow diagram (`codebase-reverse-engineering-series/BOOK_2`),
sketch what the equivalent OpenTelemetry trace's span tree would look like — name each span
and its parent.

---

# Part V — Nginx, Reverse Proxies & Traffic Management

## What a reverse proxy actually does
Sits in front of one or more backend servers, terminating client connections and forwarding
requests onward — the client only ever talks to the proxy, never directly to a backend
instance. Real jobs a reverse proxy handles: TLS termination (decrypt HTTPS once, at the edge,
rather than in every backend), load balancing across backend instances, and request routing
by path/host.

```nginx
upstream api_backend {
  server 10.0.1.1:4000;
  server 10.0.1.2:4000;
}
server {
  listen 443 ssl;
  location /api/ {
    proxy_pass http://api_backend;
  }
}
```
**Directly the same job Vercel/Render perform for this repo, automatically and invisibly** —
this config is what's happening underneath a managed platform's simple "deploy" button; the
book 1 discussion of why this repo doesn't need to configure any of this by hand applies here
too.

## Load balancing algorithms, briefly
Round-robin (simple rotation), least-connections (send to whichever backend has fewest active
connections — better when requests have uneven duration), IP-hash (same client always routes
to the same backend — needed for sticky sessions when session state isn't externalized).

## How Nginx actually implements blue-green and canary
This is the mechanical layer underneath `PRODUCTION_OPERATIONS_MASTERY.md`'s conceptual
canary/blue-green discussion:
```nginx
# Canary: 90% to stable, 10% to canary — via weighted upstream
upstream backend {
  server stable-v1.internal weight=9;
  server canary-v2.internal weight=1;
}
```
```nginx
# Blue-green: an instant, atomic cutover — just change which upstream "prod" points to
upstream prod { server blue.internal; }   # flip to green.internal to cut over instantly
```
**Weighted load balancing IS how a canary rollout is mechanically implemented** — gradually
shifting the weight from the old version toward the new one, watching error rates (via
Prometheus, Part II) at each step, and either continuing the ramp or rolling back the weight
to zero if metrics degrade. A Kubernetes-native version of the same idea uses a **service mesh**
(Istio, Linkerd) or an ingress controller supporting weighted routing natively, rather than
hand-editing Nginx config per rollout step.

## Common mistakes
- **Manually editing Nginx config per canary step** in a real production rollout — error-prone
  and slow; a proper progressive-delivery tool (Argo Rollouts, Flagger) automates the
  weight-ramp-and-watch-metrics loop this section describes by hand.
- **No health-based automatic rollback** — a canary that gets 10% of traffic and starts erroring
  needs its weight cut to zero **fast**, automatically, based on the same metrics Part II
  covers — a human watching a dashboard and manually intervening is too slow for a real
  incident.

## Mental model
**Canary deployment is exactly a dimmer switch, not an on/off switch — Nginx's weighted
upstream is the physical mechanism turning that dial, and Prometheus's metrics are what tells
you whether to keep turning it up or slam it back to zero.**

## Cheat sheet
```
Reverse proxy → TLS termination, load balancing, routing — what Vercel/Render do for this repo automatically
Round-robin / least-connections / IP-hash → load balancing strategies, different tradeoffs
Weighted upstream → the actual mechanism behind a canary rollout's traffic percentage
Blue-green → an atomic upstream swap, not a gradual weight ramp
```

## Exercises
1. Write an Nginx config implementing a 95/5 canary split between two upstream servers.
2. Explain, precisely, why blue-green's cutover is "atomic" while canary's is "gradual" —
   what real risk does each approach trade against the other?

---

# Part VI — Scaling & Progressive Delivery, Synthesized

Every concept in this book converges here. Restating `PRODUCTION_OPERATIONS_MASTERY.md`'s
canary/blue-green discussion with the tooling now attached:

| Concept | Mechanism | Tooling from this book |
|---|---|---|
| Detect a problem | Metrics crossing a threshold | Prometheus + Grafana alerting |
| Understand a problem across services | Correlated request tracing | OpenTelemetry |
| Roll out gradually | Weighted traffic split | Nginx / ingress / service mesh |
| Roll back automatically | Metrics-gated rollback | Argo Rollouts / Flagger, watching Prometheus |
| Scale to demand | Reconciliation loop on replica count | Kubernetes HPA (Book 1) |

**The actual synthesis, worth saying in an interview:** none of these tools is optional
independently — a canary rollout without metrics to watch is just an unmonitored partial
deploy; metrics without a rollback mechanism just tell you something's wrong after it's already
affecting real users. The value is in the **loop** all of them together form, not any single
piece.

## Exercise
Design the full progressive-delivery loop for a hypothetical scaled version of this repo's own
API — from "new version deployed at 5% traffic" to "either fully rolled out or automatically
rolled back" — naming which tool from this book handles each step.

---

# Series Complete
- Book 1 — Linux, Docker, Kubernetes, Helm
- Book 2 — Terraform, GitHub Actions, CI/CD
- **Book 3 (this book)** — Observability & Traffic Management
