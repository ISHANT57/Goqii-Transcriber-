# Testing Mastery

**Grounded in real files**: [apps/api/src/lib/config.test.ts](../apps/api/src/lib/config.test.ts)
(Vitest) and [apps/web/playwright.config.ts](../apps/web/playwright.config.ts) (Playwright E2E)
are quoted below, not paraphrased. This complements `RESUME_DEFENSE_PACK.md` claim 6 (which
covers *what's tested and what isn't*) — this file is about testing as a discipline, the kind
of question a "walk me through your testing philosophy" round asks independent of your
specific numbers.

---

# 1. The test pyramid — and why it's a pyramid, not a square

```
        /\
       /E2E\        few — slow, expensive, brittle, but tests the real system
      /------\
     /  Integ. \     some — tests components together
    /------------\
   /   Unit tests  \  many — fast, cheap, isolated, precise failure location
  /------------------\
```

**Why fewer at the top:** an E2E test spins up a real browser, a real server, real navigation
— seconds per test, and it can fail for reasons unrelated to the thing you're testing (a
flaky network call, a timing race, a CI runner under load). A unit test runs in milliseconds
and fails for exactly one reason: the function under test is wrong. You want the bulk of your
confidence coming from the cheap, precise layer, with E2E covering only the handful of
critical paths that only make sense end-to-end.

**Your own numbers make a case study of this:** 96 unit tests (Vitest) vs a much smaller
Playwright E2E suite — that ratio isn't an accident, it's the pyramid in practice.

---

# 2. Unit testing — what you're actually grounded in

## Your real config test
```ts
// apps/api/src/lib/config.test.ts
it("rejects a missing GEMINI_API_KEY — note generation always needs it
    regardless of ASR_PROVIDER", () => {
  const { GEMINI_API_KEY, ...rest } = BASE_ENV;
  void GEMINI_API_KEY;
  const parsed = envSchema.safeParse(rest);
  expect(parsed.success).toBe(false);
});
```

**What makes this a good unit test, worth pointing to unprompted:**
- **One behavior per test** — the test name states exactly what's being verified and *why*
  (not just "rejects missing key" but the reasoning: Gemini is needed regardless of ASR
  provider). A failing test tells you precisely what broke without reading the implementation.
- **Tests the boundary, not the happy path alone** — this file is validating a Zod schema,
  which is precisely the runtime-validation boundary discussed in `JAVASCRIPT_TYPESCRIPT_
  MASTERY.md` §5. Testing that invalid input is *rejected* is as important as testing that
  valid input is accepted — an under-tested validator is a validator that silently degrades
  into a formality.
- **No mocking needed** — `envSchema.safeParse` is a pure function; you removed a key and
  called it. This is why config/schema validation is some of the easiest, highest-value code
  to reach 100% coverage on.

## Mocking — when and why
Mock the **boundary**, not the logic. If a function calls an external API, mock the API
client, not the function's internal logic — otherwise you're testing your mock, not your code.

**The trap:** over-mocking. If every dependency is mocked, you're only testing that your code
calls the mocks correctly — not that it behaves correctly against anything real. This is
precisely the gap that leads to the situation your own `docs/TESTING_STRATEGY.md` names: **96
passing unit tests with mocked dependencies, and zero route-level integration tests** exercising
real HTTP request/response cycles. A green test suite full of mocks can hide a broken route
wiring that no unit test would ever catch.

### Follow-up
"If your unit tests all pass, why would you still want integration tests?" — unit tests
validate a function in isolation; they can't catch a wiring problem (wrong middleware order,
a route registered under the wrong path, a status code that never actually gets set on the
response object) because none of that logic lives inside the unit under test. This is exactly
the honest gap you should volunteer from claim 6 in `RESUME_DEFENSE_PACK.md`.

---

# 3. Integration testing

Tests multiple units together — a real database (often a test/throwaway instance), a real
HTTP layer, but usually still an external boundary mocked (a third-party API, an LLM call).
`supertest` (in your `apps/api` devDependencies) is built for exactly this: it drives your
actual Express app with real HTTP requests, without needing a running server bound to a port.

```ts
import request from "supertest";
import app from "./app";

it("returns 401 with no Authorization header", async () => {
  const res = await request(app).get("/api/sessions");
  expect(res.status).toBe(401);
});
```

**This is what's missing from your suite today** — not because it's hard to write (the
example above is five lines), but because it wasn't prioritized yet. Naming the *exact* tool
already in your dependency tree that would close the gap is a much stronger answer than a
vague "I'd add integration tests."

---

# 4. E2E testing — your real Playwright config

```ts
// apps/web/playwright.config.ts
/**
 * Free-tier friendly: one browser (Chromium), launched with fake media
 * devices so getUserMedia() in RecordingPanel resolves with a synthetic
 * audio stream instead of needing real hardware or OS-level permission
 * prompts.
 */
export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  ...
});
```

**Three real decisions here, all worth explaining unprompted:**

1. **`getUserMedia()` with a fake device flag, not a real microphone.** Testing a media-
   capture flow in CI is a classic hard problem — there's no real hardware, and OS-level
   permission dialogs can't be scripted. Chromium's `--use-fake-device-for-media-stream` flag
   makes `getUserMedia()` resolve with a synthetic audio stream, so the *code path* (permission
   request → stream → MediaRecorder) is genuinely exercised without needing real audio
   hardware in a CI runner.
2. **`forbidOnly: !!process.env.CI`** — `.only()` on a test is a common local-debugging habit
   (run just this one test) that's easy to accidentally commit. This setting makes CI **fail
   the build** if any test is left with `.only()`, so a debugging leftover can't silently
   skip the rest of the suite in production CI.
3. **`retries: process.env.CI ? 1 : 0`** — one retry in CI only, none locally. This is a
   pragmatic acknowledgment that E2E tests carry inherent flakiness (network timing, browser
   rendering timing) that unit tests don't — retrying once in CI absorbs that noise without
   masking a truly broken test (which will still fail on the retry too).

### Follow-up
"Isn't retrying a flaky test just hiding a bug?" — a fair pushback, and the honest answer is:
it depends on *why* it's flaky. A test failing because of a genuine race condition in the
*application* should never be silently retried away. A test failing because of CI-runner
timing noise (a browser render taking 50ms longer under load) is a test-infrastructure
problem, not an application bug, and one retry is a reasonable tradeoff — as long as a
**consistently** flaky test gets investigated, not just retried forever.

---

# 5. Test doubles — the taxonomy interviewers use precisely

| Term | What it does |
|---|---|
| **Dummy** | Passed to satisfy a signature, never actually used |
| **Stub** | Returns canned answers to calls made during the test |
| **Spy** | A stub that also records how it was called (args, call count) |
| **Mock** | Pre-programmed with expectations; the test itself fails if those expectations aren't met |
| **Fake** | A working but simplified implementation (e.g., an in-memory DB instead of Postgres) |

Most people say "mock" for all five loosely — knowing the precise distinction, and using it
correctly under questioning, reads as someone who's actually thought about testing rather than
cargo-culted `vi.mock()`.

---

# 6. What good test coverage actually measures — and its limits

**Coverage percentage tells you what code *ran* during tests, not what was *correctly
verified*.** A test that calls a function and asserts nothing meaningful still counts as
"covered." 100% coverage with weak assertions is worse than 70% coverage with assertions that
actually pin down behavior — it creates false confidence.

**What's worth testing, roughly in priority order:**
1. Business logic with real branching (validation rules, state transitions — like your job
   queue's `settle()` outcomes)
2. Boundaries — anything parsing untrusted input (your Zod schemas)
3. Bug regressions — any bug that shipped gets a test pinning down the fix, so it can't
   silently reappear
4. Glue code (a function that just calls three other already-tested functions in sequence) is
   genuinely low value to unit test in isolation

---

# Exit check

- [ ] Explain the test pyramid and why your own numbers (96 unit vs a small E2E suite) reflect it
- [ ] Walk through the `GEMINI_API_KEY` test and explain what makes it a *good* unit test, not
      just *a* unit test
- [ ] Explain why 96 passing mocked unit tests don't prove the routes are wired correctly
- [ ] Explain the fake-media-device trick and why it's necessary for testing `getUserMedia()` in CI
- [ ] Explain the dummy/stub/spy/mock/fake distinction with an example of each
- [ ] Defend "one CI retry, zero local retries" as a decision, not a default
