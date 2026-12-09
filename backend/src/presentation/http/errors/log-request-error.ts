import type { FastifyBaseLogger } from 'fastify';
import { AppError } from '../../../shared/errors/index.js';
import type { MappedError } from './error-mapper.js';

const MAX_CAUSE_DEPTH = 3;
const SAFE_CODE = /^[A-Za-z0-9_.:-]{1,64}$/;

export function typeOf(value: unknown): string {
  if (value instanceof Error) return value.constructor.name;
  if (value === null) return 'null';
  return typeof value;
}

export function libCodeOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const code = (value as { code?: unknown }).code;
  return typeof code === 'string' && SAFE_CODE.test(code) ? code : undefined;
}

function causeChain(err: unknown): { type: string; code?: string }[] {
  const chain: { type: string; code?: string }[] = [];
  let current: unknown = err instanceof Error ? err.cause : undefined;
  while (current !== undefined && chain.length < MAX_CAUSE_DEPTH) {
    const code = libCodeOf(current);
    chain.push(code === undefined ? { type: typeOf(current) } : { type: typeOf(current), code });
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain;
}

/**
 * The one place errors are logged. Never logs err.stack and never logs a library message:
 * only the app's own AppError messages are constants (rule-13 exception, §2.2).
 */
export function logRequestError(log: FastifyBaseLogger, err: unknown, mapped: MappedError, where: string): void {
  const cause = causeChain(err);
  const libCode = libCodeOf(err);
  const fields = {
    type: typeOf(err),
    code: mapped.code,
    ...(libCode === undefined ? {} : { libCode }),
    statusCode: mapped.statusCode,
    ...(cause.length === 0 ? {} : { cause }),
    ...(mapped.errorId === undefined ? {} : { errorId: mapped.errorId, where }),
  };
  const message = err instanceof AppError ? err.message : `request error ${mapped.code}`;
  if (mapped.statusCode >= 500) log.error(fields, message);
  else log.warn(fields, message);
}
