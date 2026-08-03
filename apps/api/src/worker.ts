/**
 * @gooqi/api — standalone worker process.
 *
 * Runs only the durable job runner (lib/jobs.ts), with no HTTP server. Lets
 * the API and the background workload scale/restart independently — e.g. an
 * API deploy no longer drops an in-flight transcription job, and a stuck
 * Gemini call no longer risks the process Render health-checks for /health.
 * Run this instead of index.ts's in-process runner by setting
 * ENABLE_JOB_RUNNER=false on the API deployment (see lib/config.ts).
 */
import "./lib/env.js"; // must be first — loads .env before any env reads
import { loadConfig } from "./lib/config.js";
import { initSentry } from "./lib/sentry.js";
import { startJobRunner } from "./lib/jobs.js";
import { logger } from "./lib/logger.js";

loadConfig(); // fail fast on missing/invalid config, same as index.ts
// error.ts (imported by index.ts) does this for the API process — this
// process never imports error.ts, so job-processing exceptions need it here.
initSentry();

startJobRunner()
  .then(() => logger.info("worker: job runner started"))
  .catch((err) => {
    logger.error("worker: job runner failed to start", { err: String(err) });
    process.exit(1);
  });

// startJobRunner's poll timer is unref'd — correct for index.ts, which stays
// alive via app.listen(), but this process has nothing else pinning the event
// loop open, so it would exit immediately after the first drain otherwise.
setInterval(() => {}, 1 << 30);
