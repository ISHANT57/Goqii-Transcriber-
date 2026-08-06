import * as FileSystem from "expo-file-system";

import { API_URL, SLICE_BYTES } from "./config";

/**
 * Upload a natively-recorded file to the existing chunk API.
 *
 * ─── WHY BYTE SLICES AND NOT SEPARATE RECORDINGS ────────────────────────────
 * The server assembles a session's audio by concatenating chunk objects byte for
 * byte (apps/api/src/routes/sessions.ts, `finalise-audio`). That is only valid
 * because the browser's MediaRecorder emits ONE continuous WebM stream cut at
 * timeslices — every piece after the first is a headerless continuation.
 *
 * Android records self-contained M4A files. Recording forty 30-second clips and
 * uploading them as chunks would produce forty MP4 headers concatenated into
 * garbage that no ASR provider can decode.
 *
 * So: record ONE continuous file, then slice it by byte offset. Concatenating
 * byte ranges reproduces the original file exactly, which is precisely what the
 * server's existing byte-concat does. No server change to the assembly logic,
 * and no ffmpeg.
 *
 * Durability is not lost by uploading at the end: unlike a browser, the native
 * recorder writes straight to disk, so the file already survives app death. The
 * chunking here is purely to respect the 10 MB per-part limit.
 */

export type UploadProgress = (uploaded: number, total: number) => void;

async function postSlice(
  sessionId: string,
  token: string,
  index: number,
  sliceUri: string,
): Promise<void> {
  const form = new FormData();
  form.append("chunkIndex", String(index));
  form.append("chunk", {
    uri: sliceUri,
    name: `${index}.m4a`,
    type: "audio/mp4",
  } as unknown as Blob);

  const res = await fetch(`${API_URL}/api/sessions/${sessionId}/chunks`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  if (!res.ok) {
    throw new Error(`chunk ${index} failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
}

/** Retry transient failures. 4xx is permanent — retrying a 401 never helps. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/\b4\d\d\b/.test(msg) && !/\b408\b|\b429\b/.test(msg)) throw err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 2000 * 2 ** i)); // 2s, 4s
      }
    }
  }
  throw lastErr;
}

/**
 * Which chunk indices the server already has. Lets an interrupted upload resume
 * instead of re-sending everything.
 */
async function acknowledgedIndices(sessionId: string, token: string): Promise<Set<number>> {
  try {
    const res = await fetch(`${API_URL}/api/sessions/${sessionId}/chunks/acknowledged`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return new Set();
    const body = (await res.json()) as { chunkIndices?: number[]; acknowledged?: number[] };
    return new Set(body.chunkIndices ?? body.acknowledged ?? []);
  } catch {
    return new Set(); // never block an upload on the resume optimisation
  }
}

export async function uploadRecording(
  sessionId: string,
  token: string,
  fileUri: string,
  durationMs: number,
  onProgress?: UploadProgress,
): Promise<void> {
  const info = await FileSystem.getInfoAsync(fileUri);
  if (!info.exists || info.size === 0) {
    throw new Error("Recording file is missing or empty");
  }

  const total = Math.ceil(info.size / SLICE_BYTES);
  const done = await acknowledgedIndices(sessionId, token);

  for (let i = 0; i < total; i++) {
    if (done.has(i)) {
      onProgress?.(i + 1, total);
      continue;
    }

    const position = i * SLICE_BYTES;
    const length = Math.min(SLICE_BYTES, info.size - position);

    // Read the byte range, stage it as a temp file, upload, delete. Staging is
    // needed because React Native's FormData takes a file URI, not a buffer.
    const b64 = await FileSystem.readAsStringAsync(fileUri, {
      encoding: FileSystem.EncodingType.Base64,
      position,
      length,
    });
    const sliceUri = `${FileSystem.cacheDirectory}slice-${sessionId}-${i}.m4a`;
    await FileSystem.writeAsStringAsync(sliceUri, b64, {
      encoding: FileSystem.EncodingType.Base64,
    });

    try {
      await withRetry(() => postSlice(sessionId, token, i, sliceUri));
    } finally {
      await FileSystem.deleteAsync(sliceUri, { idempotent: true });
    }

    onProgress?.(i + 1, total);
  }

  await withRetry(async () => {
    const res = await fetch(`${API_URL}/api/sessions/${sessionId}/finalise-audio`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ audio_duration_ms: durationMs }),
    });
    if (!res.ok) {
      throw new Error(`finalise failed: ${res.status} ${await res.text().catch(() => "")}`);
    }
  });
}
