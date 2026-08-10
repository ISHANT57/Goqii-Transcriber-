# QA Engineering & Testing Masterclass
## Book 3 — Non-Functional & Production Testing

**Cross-references:** CI pipeline design is fully covered in `GIT_DOCKER_DEVOPS.md`;
canary/blue-green and progressive delivery tooling in `devops-engineering-masterclass` Book 3;
OWASP basics in `BACKEND_FUNDAMENTALS.md` §4.4. This book covers what none of those do:
performance testing methodology, security testing as its own discipline (beyond knowing the
vulnerability categories), and testing *in* production, not just before it.

---

## Production Story
A feature passes every functional test — correct output, every edge case handled, 100% green
CI. It goes live and the app becomes unusably slow under real concurrent load within an hour,
because nobody ever tested what happens when 200 users hit it simultaneously instead of one.
**Functional correctness and performance correctness are entirely separate questions** —
passing every unit, integration, and E2E test in this whole documentation set's testing
coverage says nothing about whether the system holds up under real traffic, which is exactly
what this book's Part I is for.

---

# Part I — Performance Testing

## The four real categories, and what each actually answers
| Type | Question it answers |
|---|---|
| **Load testing** | Does the system meet its performance target (latency, throughput) at *expected* traffic? |
| **Stress testing** | Where does the system actually *break* — at what load does it stop functioning correctly? |
| **Soak testing** | Does performance degrade over a *long* sustained run (a memory leak, a slowly filling connection pool) that a short test wouldn't reveal? |
| **Spike testing** | Does the system survive a *sudden* traffic surge, not just gradually ramped load? |

**Each is a genuinely different test, not variations on the same theme** — a system can pass
load testing (handles expected traffic fine) and fail stress testing (breaks unpredictably
past that point rather than degrading gracefully) and separately fail soak testing (works fine
for an hour, degrades over eight as a connection leak accumulates) — three independent
failure modes, each needing its own dedicated test to catch.

## Real tools and what they measure
Tools like k6, JMeter, or Locust simulate concurrent virtual users hitting real endpoints,
measuring latency percentiles (p50/p95/p99 — `BACKEND_FUNDAMENTALS.md`'s own emphasis on
percentiles over averages applies directly here) and throughput under configurable load
patterns (ramp-up, sustained, spike).

## Connecting back to this repo's own real architecture
This repo's own rate limiter (`backend-engineering-masterclass` Book 1) and in-process circuit
breaker are **exactly the kind of code performance/stress testing is designed to validate** —
does the rate limiter actually protect the system at real load, does the circuit breaker
actually open when the ASR provider genuinely can't keep up? A rate limiter's correctness
(the *logic*) is a unit-test concern; whether it actually *works* under real concurrent load
is a performance-test concern — two different kinds of confidence, neither substituting for
the other.

## Common mistakes
- **Testing only "does it work" and never "does it work under load"** — exactly the Production
  Story; functional tests and performance tests answer genuinely different questions.
- **Treating average latency as sufficient**, ignoring p95/p99 — `BACKEND_FUNDAMENTALS.md`
  already makes this point generally; performance testing is where it becomes concretely
  actionable, since load-testing tools report percentiles directly.
- **Only load testing, never stress or soak testing** — passing at expected load says nothing
  about the breaking point or long-run degradation, two separate real risks.

## Mental model
**Load testing asks "does this hold under normal weight." Stress testing asks "how much
weight before it collapses, and does it collapse gracefully or catastrophically." Soak testing
asks "does it hold up over a marathon, not just a sprint." Three different questions about the
same system, none answerable by the others.**

## Cheat sheet
```
Load → expected traffic, meets targets? Stress → where does it actually break?
Soak → long-run degradation (leaks)? Spike → survives a sudden surge, not just gradual ramp?
k6/JMeter/Locust → simulate concurrent load, measure p50/p95/p99 latency and throughput
```

## Exercise
Design a load test for this repo's `/api/sessions/:id/chunks` endpoint (chunked audio upload,
a real hot path per the rate limiter's own documented reasoning). What load pattern would you
use, and what specific metric would tell you the rate limiter's per-doctor keying is actually
working correctly under concurrent multi-doctor traffic?

---

# Part II — Security Testing

> Vulnerability *categories* (injection, broken access control, XSS, SSRF) are in
> `BACKEND_FUNDAMENTALS.md` §4.4. This section is the testing *discipline* around finding them.

## SAST vs. DAST — two fundamentally different approaches
- **SAST (Static Application Security Testing)** — analyzes source code **without running
  it**, looking for known-dangerous patterns (string-concatenated SQL, hardcoded secrets, use
  of a known-vulnerable function). Fast, runs in CI on every commit, but has real false
  positives (a pattern that looks dangerous but is actually safe in context) and structurally
  **cannot** find vulnerabilities that only manifest at runtime (a genuine logic-level auth
  bypass that no static pattern would flag).
- **DAST (Dynamic Application Security Testing)** — attacks a **running** application from the
  outside, the same way a real attacker would — genuinely finds runtime-only issues SAST
  can't, at the cost of being slower and needing a live, running target.

**Neither replaces the other** — the same layered-defense principle from
`genai-engineering-masterclass`'s guardrails discussion, applied to security testing tooling
specifically: SAST catches known-bad patterns early and cheaply; DAST catches what only shows
up when the system is actually running and interacted with.

## Penetration testing — the human layer neither automated approach fully replaces
A skilled human, deliberately trying to break a system using creativity and domain knowledge
neither SAST's pattern-matching nor DAST's automated attack scripts have — the security-testing
equivalent of Book 1's exploratory manual testing, and for the identical underlying reason:
automation checks for what it was told to check for; a human tester finds what nobody thought
to specify in advance.

## This repo's own real security testing example — worth naming directly
`RESUME_DEFENSE_PACK.md`'s own break-it drills (attempting cross-user access, testing 401 vs
403 behavior) **are a lightweight, manual form of security testing**, applied specifically at
the authorization-boundary layer — a real, if informal, instance of exactly this book's Part II,
already present in this documentation set's own methodology for validating this repo's claims.

## Common mistakes
- **Relying on SAST alone** and assuming static analysis is sufficient security coverage —
  misses the whole class of runtime-only, logic-level vulnerabilities.
- **No security testing at all until a real incident forces it** — the same "shift left"
  argument this whole testing series makes for functional bugs applies with even more force
  to security issues, where the cost of a late discovery is categorically higher.
- **Treating automated security scanning as equivalent to human penetration testing** — both
  matter; neither substitutes for the other, especially for a system handling genuinely
  sensitive data.

## Mental model
**SAST reads the blueprint looking for a design flaw. DAST tries the doors and windows of the
actual building. A human penetration tester does what a determined burglar would actually
do — creative, adaptive, and not limited to a checklist either automated tool was given.**

## Cheat sheet
```
SAST → analyzes source code, no execution, fast/cheap, misses runtime-only issues
DAST → attacks a RUNNING app externally, catches what SAST structurally can't
Penetration testing → human creativity, catches what neither automated approach was told to check
This repo's own break-it drills (RESUME_DEFENSE_PACK.md) → a real, lightweight manual security test
```

## Exercise
Design a break-it drill (per this repo's own real methodology) for a hypothetical new endpoint
this repo doesn't have yet — a bulk-export feature for a doctor's session history. What
specific cross-user and privilege-escalation attempts would you manually try before trusting
the endpoint is correctly scoped?

---

# Part III — CI Testing Strategy (Bridge, Not a Rebuild)

`GIT_DOCKER_DEVOPS.md` already covers this repo's exact CI pipeline (lint → typecheck → test →
build, in cost-ascending order) and `devops-engineering-masterclass` Book 2 covers matrix
builds and reusable workflows in depth. **The one genuinely new connection worth making here:**
CI is where every testing layer in this entire series actually gets **enforced**, not just
written — a test suite that exists but isn't wired into CI (or is wired in but allowed to fail
without blocking a merge) provides none of the confidence this whole book assumes it does.
**A test that can be skipped or ignored in CI is, functionally, not a test** — it's
documentation of intent that nobody's actually checking.

## Exercise
Audit this repo's real `ci.yml` — confirm every test type covered across this whole QA series
(unit, E2E) actually runs in CI and actually blocks a merge on failure, not just locally on a
developer's machine.

---

# Part IV — Production Quality Engineering: Testing *In* Production

> Canary/blue-green mechanics are fully covered in `devops-engineering-masterclass` Book 3.
> This section covers the testing philosophy behind deliberately testing live traffic, not the
> deployment tooling that implements it.

## Why "tested before shipping" is necessary but not sufficient
No pre-production test environment perfectly replicates real production traffic patterns,
real data shapes, and real user behavior — some classes of bugs genuinely only surface under
real conditions. **This isn't a failure of pre-production testing** (Books 1-2 of this series
remain essential) — it's an acknowledgment that "tested" and "verified safe at real scale"
are different claims, and production quality engineering exists to close that specific gap.

## Chaos engineering — deliberately injecting failure to verify resilience
Deliberately terminating a real instance, injecting artificial latency, or simulating a
dependency outage **in a controlled way**, to verify the system actually behaves the way its
design claims it does — this repo's own circuit breaker and durable job queue
(`RESUME_DEFENSE_PACK.md` claim 1) make specific resilience claims ("survives a process
restart," "retries transient failures") that chaos-engineering-style testing would directly
verify, rather than trusting the design reasoning alone.

## Synthetic monitoring — continuous testing against production, forever
Automated scripts that periodically exercise real production endpoints (a scheduled "can a
user actually log in and create a session, right now, in prod") — distinct from Book 1's
alerting on real user-triggered metrics, because synthetic checks run **proactively**, on a
schedule, independent of whether a real user happens to be triggering that exact path at that
moment — catching a broken flow before a real user does, not just alerting after they do.

## Common mistakes
- **Treating pre-production test coverage as a complete substitute for any production-level
  verification** — a real, common overconfidence, given real traffic and real failure modes
  a staging environment often cannot fully replicate.
- **Running chaos experiments with no rollback plan** or without first confirming the specific
  resilience mechanism (this repo's own circuit breaker, its retry logic) actually exists to
  handle the injected failure — chaos testing a system with no resilience mechanism just
  causes an outage, it doesn't validate anything.
- **No synthetic monitoring on the actual critical path** — relying solely on real user traffic
  to reveal a broken flow means the first "test run" of a regression is a real user hitting it.

## Mental model
**Pre-production testing asks "did we build it correctly." Production quality engineering asks
"does it actually survive contact with reality, continuously, forever" — the second question
never fully closes, which is why it's an ongoing practice, not a phase that finishes.**

## Cheat sheet
```
Chaos engineering → deliberately inject failure to VERIFY resilience claims, not just assume them
Synthetic monitoring → scheduled, proactive checks against real prod endpoints — catches breaks before users do
"Tested before shipping" and "verified safe at real production scale" are DIFFERENT claims
```

## Exercise
Design a chaos engineering experiment for this repo's own durable job queue — what real
failure would you deliberately inject (kill the process mid-job, simulate a database
connection drop), and what specific behavior from `RESUME_DEFENSE_PACK.md` claim 1's design
would you be verifying actually holds under that injected failure?

---

# Series Complete
- Book 1 — Testing Strategy
- Book 2 — Tools & Frameworks
- **Book 3 (this book)** — Non-Functional & Production Testing
