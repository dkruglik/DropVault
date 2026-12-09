/** Polls until `probe` returns a value (not undefined) or the deadline passes; never a fixed sleep. */
export async function pollUntil<T>(
  what: string, probe: () => Promise<T | undefined>, deadlineMs = 60_000, intervalMs = 100,
): Promise<T> {
  const deadline = Date.now() + deadlineMs;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() >= deadline) throw new Error(`timed out after ${deadlineMs} ms waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
