import type { z } from 'zod';
import { ValidationError } from '../../shared/errors/index.js';

/** Parses untrusted input with zod; the error carries issue paths only, never values. */
export function parseOrThrow<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const paths = result.error.issues.map((issue) => issue.path.map(String).join('.') || '$');
  throw new ValidationError([...new Set(paths)]);
}
