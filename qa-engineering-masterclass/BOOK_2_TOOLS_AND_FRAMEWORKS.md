# QA Engineering & Testing Masterclass
## Book 2 — Tools & Frameworks: Selenium, Playwright, Cypress, Jest, Vitest

**Cross-reference:** `TESTING_MASTERY.md` already covers this repo's `playwright.config.ts`
decisions (fake media device, `forbidOnly`, CI-only retries) and `config.test.ts`'s Vitest
patterns. **This book goes further** — comparing the actual tools against real alternatives,
and walking through a genuinely new real example: `apps/web/e2e/consultation.spec.ts`,
with network mocking and a CI-skip decision neither prior file covers.

---

## Production Story
A team's E2E suite is flaky — tests fail intermittently, not because the app is broken, but
because the test clicks a button before the page has actually finished rendering it. The team
adds `sleep(2000)` calls everywhere to "fix" it — the suite gets slower and *still*
occasionally flaky, because a fixed sleep is either too short (still races) or wastes time
being longer than necessary. **This is exactly the class of problem modern frameworks
(Playwright, Cypress) solve structurally** — auto-waiting for an element to be actionable, not
a fixed timer — which is the single biggest reason they've displaced Selenium for new projects.

---

# Part I — Selenium vs. Playwright vs. Cypress

## The auto-waiting distinction — the actual reason this comparison matters
- **Selenium** — the original, most widely-adopted browser automation standard (WebDriver
  protocol, works across nearly every browser/language combination). **No built-in
  intelligent waiting** — a click on an element not yet interactable just fails; tests need
  explicit wait conditions hand-written, exactly the Production Story's `sleep()` anti-pattern
  this often degrades into without discipline.
- **Playwright** (this repo's real choice) — built with **auto-waiting** as a core design
  principle: an action (`click`, `fill`) automatically waits for the target element to be
  visible, stable, and actionable before executing — eliminating the entire class of flaky
  timing bugs Selenium leaves to the test author to solve by hand.
- **Cypress** — also auto-waits, with a genuinely different architecture: it runs **inside**
  the browser (not driving it externally via a protocol like WebDriver/Playwright's own
  protocol) — faster for same-origin testing, historically more limited for multi-tab/
  multi-origin scenarios (a real, if narrowing, gap versus Playwright's cross-context support).

## Why this repo chose Playwright — a real, inferable reason
This repo's own `playwright.config.ts` deliberately launches Chromium with a fake media-device
flag specifically to test `getUserMedia()`/`MediaRecorder` (`TESTING_MASTERY.md`) — Playwright's
first-class support for launch-time browser flags and permission mocking is a genuine,
concrete reason it fits this specific testing need better than Cypress's more constrained
browser-launch model.

## Common mistakes
- **Choosing Selenium for a new project today without a specific cross-browser-matrix reason**
  — for most modern web testing, Playwright/Cypress's auto-waiting alone removes enough
  flakiness-debugging time that starting with Selenium is a real, avoidable cost, absent a
  concrete reason (an unusual browser/language combination Selenium's ecosystem uniquely covers).
- **Fighting flakiness with manual `sleep()` calls** in a framework that already auto-waits —
  reintroducing exactly the problem the framework was chosen to eliminate.

## Mental model
**Selenium hands you the steering wheel and pedals, with no cruise control — you write every
wait condition by hand. Playwright and Cypress both include the equivalent of adaptive cruise
control: the tool waits for the road (the page) to actually be ready before acting.**

## Cheat sheet
```
Selenium → WebDriver protocol, broadest browser/language coverage, NO built-in intelligent waiting
Playwright → auto-waiting, strong multi-tab/cross-origin support, launch-flag control (this repo's real choice)
Cypress → auto-waiting, runs inside the browser, historically narrower multi-origin support
```

## Exercise
Explain, precisely, why this repo's fake-media-device testing strategy specifically favors
Playwright's launch-flag model over an alternative framework — what would testing
`getUserMedia()` look like without that capability?

---

# Part II — This Repo's Real Playwright Test, Walked Through

## The full real strategy — quoted directly
```ts
// apps/web/e2e/consultation.spec.ts
/**
 * Auth is real (Supabase middleware gates every non-public route server-side,
 * so a fake token can't get past it) — set E2E_EMAIL / E2E_PASSWORD to a
 * doctor account... it's skipped otherwise rather than failing CI that
 * hasn't wired up a test account. Everything past login is mocked: session
 * creation, chunk upload, and finalise-audio are stubbed via page.route so
 * this suite needs no real ASR/LLM pipeline and never leaves a session
 * behind in the DB.
 */
```
**Three real, deliberate testing-strategy decisions here, worth understanding individually:**

1. **Real auth, mocked backend — a hybrid, not all-real or all-mocked.** Testing against a
   fake token would be meaningless — Supabase's own middleware genuinely enforces auth
   server-side (`supabase-engineering-masterclass` Book 1's JWKS verification), so a test
   bypassing real auth wouldn't actually be testing the auth-gated flow at all. But
   session creation, chunk upload, and note generation are mocked — running the *real* ASR/LLM
   pipeline in every CI run would be slow, costly (real API calls), and would leave test data
   behind in the actual database, exactly the kind of environment pollution E2E suites need
   to avoid.

2. **`page.route()` — network-level mocking, not UI-level.**
```ts
await page.route("**/api/**", async (route) => {
  if (method === "POST" && pathname === "/api/sessions") {
    await route.fulfill({ json: { id: FAKE_SESSION_ID, ... } });
    return;
  }
  ...
});
```
Intercepting at the **network** layer (not stubbing a JS function or mocking a React hook)
means the test exercises the **real** frontend networking code — the actual `fetch` calls,
error handling, and response parsing — with only the *backend's response* faked. This is a
meaningfully more thorough test than UI-level mocking, which would skip testing the frontend's
actual network-handling code entirely.

3. **Skip, don't fail, when the test account isn't configured.** *"it's skipped otherwise
rather than failing CI that hasn't wired up a test account"* — a deliberate, mature choice:
CI environments without `E2E_EMAIL`/`E2E_PASSWORD` configured (a fork's PR, a fresh clone)
get a **skipped** test, not a **failed** one. A failing test with no way to configure it
correctly trains a team to ignore CI failures (`GIT_DOCKER_DEVOPS.md`'s alert-fatigue
principle, applied to CI status instead of production alerts); a skip is honest about "this
specific check didn't run here," rather than false-alarming.

## Common mistakes
- **Mocking everything, including auth**, producing a test that passes without ever
  exercising the real, security-critical auth-gating logic — a fast but meaningless test.
- **Mocking at the UI/component level instead of the network level** — skips testing the
  actual `fetch` calls and response-handling code, the exact part most likely to have a real bug.
- **Failing CI outright when a test's prerequisites (a configured test account) aren't met**,
  training the team to distrust or ignore CI status rather than honestly reflecting "this
  check didn't run" via a skip.

## Mental model
**This test's design answers "what's actually worth testing for real, and what's safe to
fake" deliberately, per component — not an all-or-nothing choice.** Auth is real because it's
the security-critical, hard-to-fake-meaningfully part; the backend response is faked because
re-running the real pipeline adds cost and risk without adding confidence in what THIS test
is actually checking (the frontend's recording UI flow).

## Cheat sheet
```
Real auth + mocked backend → hybrid testing, not all-real or all-mocked — decide per component
page.route() → network-level mocking, exercises real frontend fetch/networking code
Skip (not fail) a test when its prerequisites (env vars, a test account) aren't configured
```

## Exercise
Read `apps/web/e2e/consultation.spec.ts` in full. Identify one more API endpoint being mocked
via `page.route()` and explain why mocking it (rather than hitting the real backend) was the
right call for this specific test's purpose.

---

# Part III — Jest vs. Vitest

## Why Vitest exists as an answer to Jest
Jest predates modern build tooling (Vite, esbuild) and uses its own transform pipeline —
correct, mature, but a genuinely separate configuration surface from a project's actual build
tool. **Vitest (this repo's real choice) reuses Vite's own config and transform pipeline
directly** — the same `vite.config.ts` (or, for this monorepo, the equivalent build
configuration) that builds the app also runs the tests, meaning no separate babel/webpack
transform setup to maintain in parallel with the app's real build tooling.

## The practical difference that shows up daily
Vitest's tight Vite integration means **near-instant test re-runs** on file change via the
same native-ESM, on-demand transform model `frontend-engineering-masterclass` Book 2 covers
for Vite's dev server — Jest's separate transform pipeline is meaningfully slower to start
and re-run, especially in a large TypeScript codebase.

## Common mistakes
- **Choosing Jest for a new Vite-based project "because it's more established"** — real
  inertia-based reasoning that ignores a concrete, measurable cost (slower test runs, a
  duplicated transform configuration) with no corresponding benefit for a project already
  using Vite.
- **Not knowing Vitest is largely Jest-API-compatible** — most Jest knowledge (matchers,
  mocking patterns) transfers directly, so the switching cost is lower than it might seem.

## Mental model
**Jest is a testing framework that happens to also handle its own build transform. Vitest is
a testing framework that deliberately reuses the build tool you're already running** — for a
Vite-based project, that reuse is close to a strictly-better default, not just a preference.

## Cheat sheet
```
Jest → mature, ubiquitous, own separate transform pipeline (independent of the app's build tool)
Vitest (this repo's real choice) → reuses Vite's own config/transform, near-instant re-runs
Vitest is largely Jest-API-compatible → low switching cost from existing Jest knowledge
```

## Exercise
Confirm this repo's `apps/api` Vitest config reuses relevant TypeScript/build configuration
rather than duplicating it — what would you expect to see duplicated if this repo had chosen
Jest instead?

---

# Series Roadmap
- Book 1 — Testing Strategy
- **Book 2 (this book)** — Tools & Frameworks
- **Book 3** — Non-Functional & Production Testing
