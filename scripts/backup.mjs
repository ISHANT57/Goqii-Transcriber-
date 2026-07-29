#!/usr/bin/env node
/**
 * Manual backup export: pulls every row from the clinically-important tables
 * via Supabase's REST API and writes them to timestamped JSON files.
 *
 * PROBLEM IT SOLVES: this repo previously had zero backup/disaster-recovery
 * story of any kind — no documentation, no script, nothing. Supabase's own
 * dashboard provides daily backups on paid plans (not the free tier this
 * project runs on), so "restore from the platform" isn't actually available
 * here; without this script, a bad migration, an accidental mass-delete, or
 * a lost Supabase project would have NO recovery path at all.
 *
 * WHY A MANUAL/SCRIPTED EXPORT IS THE RIGHT SCOPE FOR A FREE-TIER PROJECT:
 * point-in-time recovery (PITR) requires a paid Supabase plan and streams
 * WAL continuously — genuinely more than this project needs today. A
 * periodic full-table JSON export is the free-tier-appropriate equivalent:
 * run it before a risky migration, or on a schedule via the paired GitHub
 * Action (.github/workflows/backup.yml, manual-dispatch only — wire up
 * SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY as repo secrets to enable it).
 *
 * EVOLUTION TO PRODUCTION: move to Supabase's Pro plan for automatic daily
 * backups + PITR, or (self-hosted Postgres) a real `pg_dump`/WAL-archiving
 * setup — replace this script's role with the platform's own backup product
 * rather than growing this into a bespoke backup system.
 *
 *   node scripts/backup.mjs                 # or: pnpm backup
 *
 * Writes to backups/<ISO-timestamp>/<table>.json. That directory is
 * gitignored — these exports contain patient data and must never be committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function loadEnv() {
  const path = join(root, ".env");
  if (!existsSync(path)) return;
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
loadEnv();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error("backup.mjs: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  process.exit(1);
}

// Clinically/legally significant tables only. Deliberately excludes:
//  - processing_jobs (transient job-queue state, not durable business data)
//  - audio_chunks (just storage paths — the audio itself lives in Storage,
//    out of scope for a Postgres-row export; back up Storage separately if
//    audio retention beyond DPDP erasure windows is ever required)
const TABLES = [
  "doctors",
  "patients",
  "sessions",
  "consent_log",
  "transcripts",
  "clinical_notes",
  "prescriptions",
  "visit_summaries",
];

// PostgREST caps a single request's rows; generous for this project's
// current scale (see the earlier production-readiness audit: dozens of
// sessions, not millions) — paginate here before that ceases to be true.
const ROW_LIMIT = 10_000;

async function exportTable(table) {
  const url = `${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${table}?select=*&limit=${ROW_LIMIT}`;
  const res = await fetch(url, {
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
  });
  if (!res.ok) {
    throw new Error(`${table}: HTTP ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function main() {
  const timestamp = process.env.BACKUP_TIMESTAMP ?? new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = join(root, "backups", timestamp);
  mkdirSync(outDir, { recursive: true });

  console.log(`Backing up ${TABLES.length} tables to backups/${timestamp}/ ...`);
  const summary = [];
  for (const table of TABLES) {
    try {
      const rows = await exportTable(table);
      writeFileSync(join(outDir, `${table}.json`), JSON.stringify(rows, null, 2));
      summary.push({ table, rows: rows.length, ok: true });
      console.log(`  ✓ ${table}: ${rows.length} row(s)`);
    } catch (err) {
      summary.push({ table, error: err.message, ok: false });
      console.error(`  ✗ ${table}: ${err.message}`);
    }
  }

  writeFileSync(join(outDir, "_summary.json"), JSON.stringify({ timestamp, summary }, null, 2));
  const failed = summary.filter((s) => !s.ok);
  if (failed.length > 0) {
    console.error(`\n${failed.length} table(s) failed to export.`);
    process.exit(1);
  }
  console.log(`\nDone — backups/${timestamp}/`);
}

main().catch((err) => {
  console.error("backup.mjs failed:", err);
  process.exit(1);
});
