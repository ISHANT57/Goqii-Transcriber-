/**
 * Hard-deletion helpers shared by the sessions and patients routes.
 *
 * FK order matters: no child table uses ON DELETE CASCADE, so children are
 * removed before the session row. The append-only `consent_log` is deliberately
 * left intact (its FKs were dropped in migration 0014) so the consent audit
 * trail survives deletion of the clinical data.
 */
import { supabase } from "./supabase.js";
import { audioStorage } from "./storageProvider.js";
import { HttpError } from "../middleware/error.js";

/** Collect every Storage object path we created for a session. */
async function sessionStoragePaths(
  sessionId: string,
  audioUrl: string | null,
): Promise<string[]> {
  const paths: string[] = [];
  const { data: chunks } = await supabase
    .from("audio_chunks")
    .select("storage_path")
    .eq("session_id", sessionId);
  for (const c of chunks ?? []) {
    const p = (c as Record<string, unknown>).storage_path as string | null;
    if (p) paths.push(p);
  }
  if (audioUrl) paths.push(audioUrl);
  return paths;
}

/**
 * Permanently delete all audio for a session (Storage objects + chunk rows),
 * clearing audio_url and stamping audio_purged_at. The transcript and clinical
 * note are kept — this is the DPDP "erase recording" action, not a full delete.
 *
 * DB rows are deleted first, via the `erase_session_audio` Postgres function
 * (0018) — a single function call is one atomic transaction, so a failure
 * partway through can't leave the chunk rows gone but audio_url still set (or
 * vice versa). Storage objects are removed second precisely because that
 * step is best-effort: if it fails, the DB has already reached its correct
 * end state and only a harmless orphaned blob remains, rather than the
 * reverse (storage gone but DB rows claiming audio still exists).
 */
export async function eraseSessionAudio(
  sessionId: string,
  audioUrl: string | null,
): Promise<void> {
  // Must run BEFORE the RPC: it reads storage_path off the audio_chunks rows
  // the RPC is about to delete.
  const paths = await sessionStoragePaths(sessionId, audioUrl);

  const { error: rpcErr } = await supabase.rpc("erase_session_audio", {
    p_session_id: sessionId,
  });
  if (rpcErr) {
    throw new HttpError(500, `Failed to erase audio: ${rpcErr.message}`);
  }

  // audioStorage.remove() is best-effort by contract — a missing object
  // must not block whatever DB cleanup already completed above.
  await audioStorage.remove(paths);
}

/**
 * Permanently delete a session and every dependent record (audio, transcripts,
 * clinical notes, prescriptions, visit summary). consent_log is intentionally
 * preserved. Safe to call for a session in any status.
 *
 * Same ordering rationale as eraseSessionAudio: the atomic RPC (0018) runs
 * first so the five-plus-table cascade either fully commits or fully rolls
 * back, then storage cleanup runs best-effort against a DB that has already
 * durably forgotten this session either way.
 */
export async function deleteSessionCascade(
  sessionId: string,
  audioUrl: string | null,
): Promise<void> {
  const paths = await sessionStoragePaths(sessionId, audioUrl);

  const { error: rpcErr } = await supabase.rpc("delete_session_cascade", {
    p_session_id: sessionId,
  });
  if (rpcErr) {
    throw new HttpError(500, `Failed to delete session: ${rpcErr.message}`);
  }

  await audioStorage.remove(paths);
}
