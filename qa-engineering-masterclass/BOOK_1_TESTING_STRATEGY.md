# QA Engineering & Testing Masterclass
## Book 1 — Testing Strategy: Manual vs Automated, and What to Automate First

**Cross-reference:** the test pyramid's technical shape (why fewer E2E, more unit) is in
`interview-material/TESTING_MASTERY.md` §1. This book restates it as a **strategy and ROI**
question — not the mechanics, the decision-making — and covers manual testing, which that file
doesn't address at all.

---

## Production Story
A team automates E2E coverage for every single page in an app, including a rarely-touched
internal admin settings page nobody has changed in a year. Meanwhile, the actual core user
flow — the one that generates revenue and changes weekly — has thin coverage, because
"we'll get to it." **This is a strategy failure, not an execution failure** — the automation
effort was real and competent, aimed at the wrong target. Testing strategy is deciding *what*
deserves automated coverage before deciding *how* to write it.

## The Business Problem
Testing has a real cost — writing it, maintaining it, and the opportunity cost of the feature
work not done while writing it. Every hour spent automating a test is an hour not spent
elsewhere, so "should this be tested, and how" is fundamentally a resource-allocation
question, not just a technical one.

---

# Part I — Manual Testing: Not Automation's Poor Cousin

## Why manual testing still has a real, permanent place
Automated tests verify **known** expected behavior — you write an assertion because you
already know what "correct" looks like. **Exploratory manual testing finds what you didn't
think to check** — a human genuinely poking at an app, following curiosity rather than a
script, catches classes of bugs automation structurally cannot: confusing UX, a workflow that
technically works but feels wrong, an edge case nobody wrote a test for because nobody thought
of it.

## Where manual testing is still the *right* choice, not just a fallback
- **New, rapidly-changing features** — writing automated tests against UI/behavior that's
  still being actively redesigned means rewriting the tests as often as the feature, often net
  negative on time invested
- **Genuinely subjective quality** — "does this feel smooth," visual polish, whether an error
  message is actually helpful to a confused user — automation can check that an error message
  *exists*, not that it's genuinely clear
- **Exploratory/adversarial testing** — deliberately trying to break something in ways a
  scripted test never would, precisely because a human's curiosity isn't bounded by a
  pre-written script

## Test case design for manual testing — still a real discipline
Manual testing done well isn't unstructured clicking — a real test case still specifies
preconditions, steps, and expected results, just executed by a human instead of code.
**Boundary value analysis** (test at the edges — exactly 0, exactly the max, one below/above
the max) and **equivalence partitioning** (group inputs into classes that should behave
identically, test one representative per class instead of every possible value) are real,
transferable techniques whether the test is manual or automated.

## Common mistakes
- **Treating manual testing as automation's poor cousin**, to be eliminated entirely as soon
  as possible — a real category error; some quality dimensions are only checkable by a human,
  permanently, not as a temporary gap until "real" automation catches up.
- **No structure to manual test cases** — unstructured, undocumented manual testing isn't
  reproducible, and a bug found this way is much harder to hand off to someone else to verify
  a fix against.

## Mental model
**Automated tests are a checklist someone follows perfectly, every time, without getting
bored or curious. Manual testing is someone actually using the product with real human
attention — each catches what the other structurally cannot.**

## Cheat sheet
```
Automated tests → verify KNOWN expected behavior, fast, repeatable, can't find the unexpected
Manual/exploratory testing → finds what nobody thought to check, catches subjective quality issues
Boundary value analysis → test at the edges (0, max, max±1)
Equivalence partitioning → group inputs into classes, test one representative per class
```

## Exercise
For this repo's recording flow (start → pause → resume → stop → upload), design three manual
exploratory test scenarios that an automated E2E test (like the real one in Book 2) would be
unlikely to catch — justify why each specifically needs human judgment, not just more assertions.

---

# Part II — The Test Pyramid as an ROI Decision, Not Just a Shape

> Technical mechanics already covered: `TESTING_MASTERY.md` §1. Here: the actual resource-
> allocation reasoning behind it.

## The real cost model per layer
| Layer | Cost to write | Cost to maintain | Cost to run (per test, per CI run) |
|---|---|---|---|
| Unit | Low | Low — isolated, rarely broken by unrelated changes | Milliseconds |
| Integration | Medium | Medium — breaks when component contracts change | Seconds |
| E2E | High | High — breaks on any UI change, even unrelated ones | Seconds to minutes |

**This cost table, not just "E2E is slow," is the actual justification for the pyramid's
shape** — a large E2E suite isn't just slow to run, it's expensive to *maintain*, because a
UI restructuring having nothing to do with the tested behavior can still break dozens of
brittle E2E tests referencing old selectors — a maintenance tax unit tests almost never incur.

## What to automate first — a real prioritization framework
1. **The core revenue/critical path** — this repo's own recording → upload → note generation
   flow, not a rarely-touched settings page (the Production Story's actual lesson)
2. **Anything that has broken in production before** — a regression test for a real past bug
   is close to the highest-ROI test possible; it's proven to matter, not hypothetically useful
3. **Complex business logic with many branches** — exactly the kind of code `TESTING_MASTERY.md`
   already identifies as highest-value for unit tests (validation rules, state transitions)
4. **Boilerplate/glue code** — lowest priority; a function that just calls two other
   already-tested functions in sequence rarely justifies its own dedicated test

## Common mistakes
- **Automating breadth-first** (every page gets minimal E2E coverage) instead of
  **depth-first on the critical path** (the core flow gets thorough coverage at every layer) —
  the Production Story's actual mistake, restated as a general anti-pattern.
- **No regression test written after a real production bug is fixed** — the single
  highest-ROI test opportunity, routinely skipped once the immediate fire is out.
- **Treating "more tests" as an unambiguous good** without weighing the real maintenance cost
  each additional test — especially at the E2E layer — against the coverage it actually adds.

## Mental model
**Testing budget is a real budget, not an infinite good — spend it depth-first on what
actually matters (the critical path, proven past failures) before spending it breadth-first on
everything else.**

## Cheat sheet
```
Unit: cheap to write AND maintain. Integration: medium both. E2E: expensive both — spend it carefully.
Prioritize: critical path > regression tests for real past bugs > complex branching logic > glue code
A UI restructuring can break dozens of unrelated E2E tests — this maintenance tax is the REAL pyramid justification
```

## Exercise
For this repo, rank its actual features (recording, patient management, note review, sign-off,
analytics) by testing priority using this book's framework. Justify the ranking using both
"is this the critical path" and "has this broken before" as criteria.

---

# Part III — Test Automation as a Build-vs-Buy Decision

## When to write your own automation vs. adopt a tool wholesale
The same minimalist-vs-opinionated tradeoff this whole documentation set keeps returning to,
applied to test tooling: hand-rolled test scripts (maximum flexibility, real maintenance
burden) vs. a mature framework (Playwright, Cypress — Book 2) that handles waiting, retries,
and browser automation mechanics for you, at the cost of learning its specific model.
**Nearly always the framework wins** for anything beyond the most trivial automation — the
mechanics a mature testing framework handles (auto-waiting for elements, network interception)
are genuinely hard to get right by hand and have already been solved well by existing tools.

## Common mistakes
- **Hand-rolling browser automation** (raw WebDriver calls, manual `sleep()`-based waiting)
  instead of using a mature framework's built-in auto-waiting — a real, common source of flaky
  tests that a framework's own retry/wait logic would have avoided entirely.

## Exercise
List three specific mechanics (waiting strategies, network mocking, parallel execution) a
mature testing framework gives you for free that you would need to hand-build if writing
browser automation from raw WebDriver calls.

---

# Series Roadmap
- **Book 1 (this book)** — Testing Strategy
- **Book 2** — Tools & Frameworks
- **Book 3** — Non-Functional & Production Testing
