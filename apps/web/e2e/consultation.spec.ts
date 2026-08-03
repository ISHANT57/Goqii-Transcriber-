/**
 * E2E: new-consultation flow — patient step, consent-gate enforcement, and
 * the recording page's Start/Pause/Resume/Stop controls.
 *
 * Auth is real (Supabase middleware gates every non-public route server-side,
 * so a fake token can't get past it) — set E2E_EMAIL / E2E_PASSWORD to a
 * doctor account on the project's free-tier Supabase instance to run this
 * suite; it's skipped otherwise rather than failing CI that hasn't wired up
 * a test account. Everything past login is mocked: session creation, chunk
 * upload, and finalise-audio are stubbed via page.route so this suite needs
 * no real ASR/LLM pipeline and never leaves a session behind in the DB.
 * getUserMedia() resolves against a synthetic stream — see
 * playwright.config.ts's --use-fake-device-for-media-stream launch arg.
 */
import { test, expect, type Page } from "@playwright/test";

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

const FAKE_SESSION_ID = "e2e-fake-session-id";

async function mockBackend(page: Page): Promise<void> {
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    const method = req.method();

    if (method === "POST" && pathname === "/api/sessions") {
      await route.fulfill({
        json: {
          id: FAKE_SESSION_ID,
          session: { id: FAKE_SESSION_ID, status: "recording" },
          patient: { id: "e2e-fake-patient-id", name: "Demo Patient" },
        },
      });
      return;
    }
    if (method === "POST" && pathname.endsWith("/chunks")) {
      await route.fulfill({ json: { acknowledgedIndices: [0] } });
      return;
    }
    if (method === "GET" && pathname.endsWith("/chunks/acknowledged")) {
      await route.fulfill({ json: { acknowledgedIndices: [] } });
      return;
    }
    if (method === "POST" && pathname.endsWith("/finalise-audio")) {
      await route.fulfill({ json: { status: "audio_uploaded" } });
      return;
    }
    if (method === "GET" && pathname === `/api/sessions/${FAKE_SESSION_ID}`) {
      await route.fulfill({ json: { id: FAKE_SESSION_ID, status: "audio_uploaded" } });
      return;
    }
    await route.continue();
  });
}

async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: "Continue with Password" }).click();
  await page.locator("#pw-email").fill(EMAIL!);
  await page.locator("#pw").fill(PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/sessions");
}

test.beforeEach(async ({ page }) => {
  test.skip(
    !EMAIL || !PASSWORD,
    "Set E2E_EMAIL / E2E_PASSWORD (a doctor account on the free-tier Supabase project) to run this suite.",
  );
  await mockBackend(page);
  await login(page);
});

test("consent checkbox gates session creation", async ({ page }) => {
  await page.goto("/sessions/new?demo=1");

  // Demo mode prefills a placeholder patient so Continue is reachable
  // without typing anything.
  await expect(page.locator("#pt-name")).toHaveValue("Demo Patient");
  await page.getByRole("button", { name: "Continue" }).click();

  const confirmButton = page.getByRole("button", { name: /confirm & start recording/i });
  await expect(confirmButton).toBeDisabled();

  await page.getByRole("checkbox").check();
  await expect(confirmButton).toBeEnabled();
});

test("recording controls run through start/pause/resume/stop against a mocked session", async ({ page }) => {
  await page.goto("/sessions/new?demo=1");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /confirm & start recording/i }).click();

  const startButton = page.getByRole("button", { name: "Start Recording" });
  await expect(startButton).toBeVisible();
  await startButton.click();

  const pauseButton = page.getByRole("button", { name: "Pause" });
  const stopButton = page.getByRole("button", { name: "Stop" });
  await expect(pauseButton).toBeVisible();
  await expect(stopButton).toBeVisible();

  await pauseButton.click();
  const resumeButton = page.getByRole("button", { name: "Resume" });
  await expect(resumeButton).toBeVisible();

  await resumeButton.click();
  await expect(pauseButton).toBeVisible();

  // Stop triggers finalise() (mocked finalise-audio) then redirects to the
  // review page for the (fake) session id.
  await stopButton.click();
  await page.waitForURL(`**/sessions/${FAKE_SESSION_ID}`);
});
