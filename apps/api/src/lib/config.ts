/**
 * Fail-fast configuration validation.
 *
 * PROBLEM IT SOLVES: previously, a missing SUPABASE_URL/KEY only logged a
 * console.warn (the comment above it even claimed "fail fast at boot" while
 * the code did not exit), and GEMINI_API_KEY was only checked lazily inside
 * getGemini() on the FIRST real LLM call. A misconfigured deploy would pass
 * Render's /health check, accept traffic, and only fail per-request in
 * production — the worst possible time to discover a typo'd env var.
 *
 * FAILURE SCENARIO PREVENTED: a fresh Render deploy with a copy-pasted env
 * var missing a character. Without this, the process boots "successfully",
 * /health returns {ok:true}, and the first real doctor to record a
 * consultation gets a 500 with no earlier signal anything was wrong. With
 * this, the process refuses to start at all, and the deploy log says
 * exactly which variable is missing or invalid.
 *
 * WHY VALIDATE-THEN-EXIT IS THE RIGHT AMOUNT OF RIGOR HERE: this is a schema
 * check against environment variables, not a config *service* — there's one
 * process reading its own env at boot, so a synchronous zod.parse() and a
 * process.exit(1) on failure is the complete solution, not a stepping stone
 * to something bigger. A fleet of services would want this centralized in a
 * config service / secrets manager with rotation — see
 * docs/PRODUCTION_ENGINEERING.md.
 */
import { z } from "zod";

const KNOWN_ASR_PROVIDERS = [
  "mock",
  "assemblyai",
  "sarvam",
  "sarvam_batch",
  "deepgram",
  "google_chirp",
  "faster_whisper",
  "goqii_vertex",
] as const;

/** Exported for testing — exercise the schema directly without loadConfig()'s process.exit side effect. */
export const envSchema = z.object({
  SUPABASE_URL: z.string().url({ message: "SUPABASE_URL must be a valid URL" }),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),
  SUPABASE_JWT_SECRET: z.string().optional(),
  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required (note generation always needs it, regardless of ASR_PROVIDER)"),
  ASR_PROVIDER: z.enum(KNOWN_ASR_PROVIDERS).default("mock"),
  WEB_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  PORT: z.coerce.number().int().positive().optional(),
  // Lets the API server skip starting the in-process job runner when it's
  // deployed as a decoupled API-only service and a separate `worker.ts`
  // process (start:worker) drains the queue instead. Defaults to true so a
  // single-process deploy (the common case) keeps working unchanged.
  ENABLE_JOB_RUNNER: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  // Provider-specific keys are validated conditionally below, not here —
  // they're only required for the provider actually selected.
  SARVAM_API_KEY: z.string().optional(),
  DEEPGRAM_API_KEY: z.string().optional(),
  ASSEMBLYAI_API_KEY: z.string().optional(),
  FASTER_WHISPER_URL: z.string().optional(),
  GOQII_VERTEX_CLIENT_ID: z.string().optional(),
  GOQII_VERTEX_CLIENT_SECRET: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

/** Env var(s) required for each non-mock ASR provider, checked after the base schema passes. */
const ASR_PROVIDER_REQUIRES: Partial<Record<AppConfig["ASR_PROVIDER"], (keyof AppConfig)[]>> = {
  sarvam: ["SARVAM_API_KEY"],
  sarvam_batch: ["SARVAM_API_KEY"],
  deepgram: ["DEEPGRAM_API_KEY"],
  assemblyai: ["ASSEMBLYAI_API_KEY"],
  faster_whisper: ["FASTER_WHISPER_URL"],
  goqii_vertex: ["GOQII_VERTEX_CLIENT_ID", "GOQII_VERTEX_CLIENT_SECRET"],
};

/** Pure — which env vars are missing for the config's own ASR_PROVIDER choice. Empty when satisfied. Exported for testing. */
export function missingProviderKeys(config: AppConfig): (keyof AppConfig)[] {
  return (ASR_PROVIDER_REQUIRES[config.ASR_PROVIDER] ?? []).filter((key) => !config[key]);
}

/**
 * Validate process.env and exit(1) with a clear message on failure. Call
 * once, at the very top of index.ts, before anything else reads process.env.
 */
export function loadConfig(): AppConfig {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error("[config] Invalid environment configuration — refusing to start:");
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join(".") || "(root)"}: ${issue.message}`);
    }
    process.exit(1);
  }

  const config = parsed.data;
  const missingForProvider = missingProviderKeys(config);
  if (missingForProvider.length > 0) {
    console.error(
      `[config] ASR_PROVIDER="${config.ASR_PROVIDER}" requires ${missingForProvider.join(", ")} — refusing to start.`,
    );
    process.exit(1);
  }

  // "mock" is a legitimate, documented local-dev default (see .env.example) —
  // never fail on it, but make it impossible to miss on a real deploy, where
  // it would silently serve fabricated transcripts to real doctors.
  if (config.ASR_PROVIDER === "mock" && process.env.RENDER) {
    console.warn(
      "=".repeat(70) + "\n" +
      "[config] WARNING: ASR_PROVIDER=mock on what looks like a Render deploy.\n" +
      "This serves DETERMINISTIC FAKE TRANSCRIPTS, not real transcription.\n" +
      "Set ASR_PROVIDER to a real provider before pointing doctors at this.\n" +
      "=".repeat(70),
    );
  }

  return config;
}
