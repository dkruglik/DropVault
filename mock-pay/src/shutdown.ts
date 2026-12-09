interface Closable {
  close(): Promise<unknown>;
  /** Resolves when in-flight work (webhook deliveries) is done. */
  idle?(): Promise<void>;
}

interface SignalSource {
  on(signal: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
}

const DRAIN_TIMEOUT_MS = 5000;

/** On SIGTERM or SIGINT: drain in-flight deliveries (bounded), close the app once, then exit 0 (1 if closing fails). */
export function installShutdown(
  app: Closable,
  source: SignalSource = process,
  exit: (code: number) => void = (code) => process.exit(code),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms).unref()),
): void {
  let closing = false;
  const handler = (): void => {
    if (closing) return;
    closing = true;
    const drained = app.idle === undefined ? Promise.resolve() : Promise.race([app.idle(), wait(DRAIN_TIMEOUT_MS)]);
    drained
      .then(() => app.close())
      .then(
        () => exit(0),
        () => exit(1),
      );
  };
  source.on('SIGTERM', handler);
  source.on('SIGINT', handler);
}
