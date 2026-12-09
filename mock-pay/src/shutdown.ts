interface Closable {
  close(): Promise<unknown>;
}

interface SignalSource {
  on(signal: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
}

/** On SIGTERM or SIGINT: close the app once, then exit 0 (1 if closing fails). */
export function installShutdown(
  app: Closable,
  source: SignalSource = process,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  let closing = false;
  const handler = (): void => {
    if (closing) return;
    closing = true;
    app.close().then(
      () => exit(0),
      () => exit(1),
    );
  };
  source.on('SIGTERM', handler);
  source.on('SIGINT', handler);
}
