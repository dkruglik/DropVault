import { readFileSync } from 'node:fs';

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid configuration: ${problems.join('; ')}`);
    this.name = 'ConfigError';
  }
}

/** Reads a secret from a file path; messages name the variable, never the content. */
export function readSecretFile(variable: string, path: string, minBytes: number): string {
  let raw: Buffer;
  try {
    raw = readFileSync(path);
  } catch {
    throw new ConfigError([`${variable}: secret file is missing or unreadable`]);
  }
  const value = raw.toString('utf8').replace(/\r?\n$/, '');
  if (Buffer.byteLength(value) < minBytes) {
    throw new ConfigError([`${variable}: secret file must be at least ${minBytes} bytes`]);
  }
  return value;
}
