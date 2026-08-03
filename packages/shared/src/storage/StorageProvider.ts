/**
 * Object-storage abstraction. apps/api currently calls
 * `supabase.storage.from(bucket)` directly from three different files
 * (processor.ts, routes/sessions.ts, lib/deletion.ts) — this is the one piece
 * of infrastructure in this app most likely to actually move in a real
 * deployment (e.g. to S3 once/if you outgrow Supabase Storage's free-tier
 * limits), so it's worth a real interface rather than a scattered direct
 * dependency: swapping providers becomes a new class, not a grep-and-replace
 * across three files.
 *
 * WHY A THIN WRAPPER IS THE RIGHT SCOPE (not overkill): there is exactly one
 * implementation today and no second one imminent — this isn't solving a
 * problem you have yet, it's keeping the door open cheaply. The interface
 * below is deliberately small (4 methods, the actual ones this app uses),
 * not a speculative general-purpose storage SDK.
 */
export interface StorageProvider {
  /** Upload/overwrite an object. */
  upload(path: string, data: Buffer, contentType: string): Promise<void>;
  /**
   * Upload/overwrite an object from a readable stream, without buffering the
   * whole body in memory first. Used for assembling large objects (e.g. a
   * 60-minute session recording) from many smaller pieces piped through as
   * they're read, instead of one giant in-process Buffer.
   */
  uploadStream(path: string, data: NodeJS.ReadableStream, contentType: string): Promise<void>;
  /** Download an object's full contents. */
  download(path: string): Promise<Buffer>;
  /** Best-effort removal — implementations should not throw on an already-missing object. */
  remove(paths: string[]): Promise<void>;
  /** A time-limited URL an external caller (e.g. an ASR provider) can fetch directly. */
  getSignedUrl(path: string, ttlSeconds: number): Promise<string>;
}
