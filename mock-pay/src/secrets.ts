import { readFileSync } from 'node:fs';
import { ConfigError } from './config-error.js';

export type SecretReader = (variable: string, path: string, minBytes: number) => string;

/** Reads a secret from a file path; messages name the variable, never the content. */
export const readSecretFile: SecretReader = (variable, path, minBytes) => {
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
};
