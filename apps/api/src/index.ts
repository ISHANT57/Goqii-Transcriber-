/**
 * @gooqi/api — Express API server for the Gooqi clinical transcriber.
 *
 * Env: see lib/config.ts (validated + fail-fast at boot, so this comment
 * doesn't need to stay in sync with the schema by hand).
 */
import "./lib/env.js"; // must be first — loads .env before any env reads
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { sessionsRouter } from "./routes/sessions.js";
import { patientsRouter } from "./routes/patients.js";
import { doctorRouter } from "./routes/doctor.js";
import { remindersRouter } from "./routes/reminders.js";
import { analyticsRouter } from "./routes/analytics.js";
import { templatesRouter } from "./routes/templates.js";
import { errorMiddleware } from "./middleware/error.js";
import { requestContext } from "./middleware/requestContext.js";
import { apiLimiter } from "./middleware/rateLimit.js";
import { loadConfig } from "./lib/config.js";
import { logger } from "./lib/logger.js";
import { startJobRunner } from "./lib/jobs.js";
import { supabase } from "./lib/supabase.js";

// Fail fast: refuses to start (process.exit(1)) on missing/invalid config,
// rather than booting, passing /health, and failing per-request later.
const config = loadConfig();

const app = express();

// Behind a single proxy in prod (Railway/Vercel) — trust it so express-rate-limit
// and req.ip see the real client address rather than the proxy's.
app.set("trust proxy", 1);

// Correlation ID first, so every subsequent log line in this request (and
// any background job it kicks off, once threaded through) can be found by
// the same ID — see lib/logger.ts.
app.use(requestContext);

// Baseline security headers (HSTS, X-Content-Type-Options, frameguard, etc.).
app.use((helmet as any)());

app.use(
  cors({
    origin: config.WEB_ORIGIN,
    credentials: true,
  }),
);
// JSON body parser. Multipart (chunk upload) is handled per-route by multer.
app.use(express.json({ limit: "2mb" }));

// Liveness: cheap, unconditional. This is what Render's healthCheckPath hits
// to decide whether to restart the instance — it must NOT depend on
// Supabase/Gemini reachability, or a transient upstream blip would cause
// Render to kill and restart a perfectly healthy process.
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Readiness: actually checks the dependencies a request would need. Meant
// for a human (or a load balancer in a multi-instance setup) asking "can
// this instance actually serve traffic right now", not for Render's
// restart-on-failure health check.
app.get("/ready", async (_req, res) => {
  const checks: Record<string, boolean> = {};

  try {
    const { error } = await supabase.from("doctors").select("id").limit(1);
    checks.database = !error;
  } catch {
    checks.database = false;
  }
  // Provider-specific keys are already fail-fast-validated at boot
  // (lib/config.ts) — nothing further to check about them per-request.
  checks.gemini_configured = Boolean(process.env.GEMINI_API_KEY);

  const ready = Object.values(checks).every(Boolean);
  res.status(ready ? 200 : 503).json({ ready, checks });
});

app.get("/", (_req, res) => {
  res.json({ message: "Gooqi API is running! Access endpoints at /api/*" });
});

// API versioning: /api/v1 is canonical; bare /api is kept as a compatibility
// alias so existing clients don't break. New client code should call
// /api/v1 — this is the seam a future breaking change would branch from
// (mount a *different* router at /api/v1 while /api keeps serving the old
// shape) instead of breaking every deployed client at once.
for (const prefix of ["/api", "/api/v1"]) {
  app.use(prefix, apiLimiter, sessionsRouter);
  app.use(prefix, apiLimiter, patientsRouter);
  app.use(prefix, apiLimiter, doctorRouter);
  app.use(prefix, apiLimiter, remindersRouter);
  app.use(prefix, apiLimiter, analyticsRouter);
  app.use(prefix, apiLimiter, templatesRouter);
}

// Central error handler (must be last).
app.use(errorMiddleware);

// Render/Heroku-style hosts inject the port to bind on via PORT; fall back to
// API_PORT (local dev, see .env.example) then the schema's own default.
const listenPort = config.PORT ?? config.API_PORT;

app.listen(listenPort, "0.0.0.0", () => {
  logger.info("api listening", { port: listenPort, webOrigin: config.WEB_ORIGIN });
  if (config.ENABLE_JOB_RUNNER) {
    // Recover orphaned jobs and begin draining the durable queue. Non-fatal if
    // it fails (e.g. table not yet migrated) — enqueue falls back to in-process.
    startJobRunner().catch((err) => logger.error("job runner failed to start", { err: String(err) }));
  } else {
    logger.info("job runner disabled (ENABLE_JOB_RUNNER=false) — expecting a separate worker process (start:worker)");
  }
});
