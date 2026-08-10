# QA Engineering & Testing Masterclass

**Cross-reference, heavily:** `interview-material/TESTING_MASTERY.md` already covers the test
pyramid, unit testing (grounded in this repo's real `config.test.ts`), the mocking-boundary
discipline, the integration-testing gap, E2E config decisions (the fake-media-device flag,
`forbidOnly`, CI-only retries), and the dummy/stub/spy/mock/fake taxonomy. **Not repeated
here.** This series covers manual testing strategy, a real tool-by-tool comparison (Selenium
vs Playwright vs Cypress, Jest vs Vitest), a genuinely new real example — this repo's actual
`consultation.spec.ts`, with network mocking and a real skip-vs-fail CI decision neither
`TESTING_MASTERY.md` nor `GIT_DOCKER_DEVOPS.md` covers — and non-functional testing
(performance, security) which exists nowhere else in this documentation set.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Testing Strategy](BOOK_1_TESTING_STRATEGY.md) | Manual testing's permanent role, the test pyramid as an ROI decision, what to automate first | ~165 lines |
| [Book 2 — Tools & Frameworks](BOOK_2_TOOLS_AND_FRAMEWORKS.md) | Selenium/Playwright/Cypress and Jest/Vitest compared; a full walkthrough of this repo's real `consultation.spec.ts` (network mocking, real auth, skip-vs-fail CI) | ~200 lines |
| [Book 3 — Non-Functional & Production Testing](BOOK_3_NON_FUNCTIONAL_AND_PRODUCTION_TESTING.md) | Load/stress/soak/spike testing, SAST vs DAST vs penetration testing, chaos engineering and synthetic monitoring | ~229 lines |

**Series complete.**
