/**
 * Supabase Storage implementation of the provider-neutral StorageProvider
 * (packages/shared). Replaces direct `supabase.storage.from(bucket)` calls
 * previously scattered across processor.ts, routes/sessions.ts, and
 * lib/deletion.ts.
 */
import type { StorageProvider } from "@gooqi/shared";
import { supabase, AUDIO_BUCKET } from "./supabase.js";

class SupabaseStorageProvider implements StorageProvider {
  constructor(private readonly bucket: string) {}

  async upload(path: string, data: Buffer, contentType: string): Promise<void> {
    const { error } = await supabase.storage
      .from(this.bucket)
      .upload(path, data, { contentType, upsert: true });
    if (error) throw new Error(`storage upload failed (${path}): ${error.message}`);
  }

  async uploadStream(path: string, data: NodeJS.ReadableStream, contentType: string): Promise<void> {
    // storage-js accepts a Node ReadableStream directly as the upload body
    // and streams it (fetch with duplex: "half") rather than buffering it
    // into memory first — this is what makes uploadStream() actually bounded.
    const { error } = await supabase.storage
      .from(this.bucket)
      .upload(path, data, { contentType, upsert: true });
    if (error) throw new Error(`storage upload failed (${path}): ${error.message}`);
  }

  async download(path: string): Promise<Buffer> {
    const { data, error } = await supabase.storage.from(this.bucket).download(path);
    if (error || !data) throw new Error(`storage download failed (${path}): ${error?.message ?? "no data"}`);
    return Buffer.from(await data.arrayBuffer());
  }

  async remove(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const { error } = await supabase.storage.from(this.bucket).remove(paths);
    // Best-effort by contract (StorageProvider's doc comment) — a missing
    // object must not block whatever DB cleanup already completed.
    if (error) console.warn(`[storage] remove failed for ${paths.length} path(s):`, error.message);
  }

  async getSignedUrl(path: string, ttlSeconds: number): Promise<string> {
    const { data, error } = await supabase.storage.from(this.bucket).createSignedUrl(path, ttlSeconds);
    if (error || !data?.signedUrl) throw new Error(`failed to sign url (${path}): ${error?.message ?? "no url"}`);
    return data.signedUrl;
  }
}

/** Process-wide singleton for the session-audio bucket. */
export const audioStorage: StorageProvider = new SupabaseStorageProvider(AUDIO_BUCKET);
