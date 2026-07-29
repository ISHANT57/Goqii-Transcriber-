/**
 * Race a promise against a timeout. Used to bound calls to SDKs (e.g.
 * @google/genai) that don't expose a reliable AbortSignal hook of their own —
 * unlike the ASR providers, which pass AbortSignal.timeout(...) directly into
 * `fetch` because they're plain HTTP calls.
 *
 * PROBLEM IT SOLVES: an unbounded await on a hung network call ties up a job
 * "running" in the queue forever (see the queue reaper in lib/queue.ts for the
 * complementary fix — this stops the *call* from hanging; the reaper recovers
 * jobs that hang anyway, e.g. a hung DNS resolution this can't observe).
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => Error,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(onTimeout()), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}
