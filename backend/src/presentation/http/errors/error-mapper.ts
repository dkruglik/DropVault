import { randomBytes } from 'node:crypto';
import type { ApiError } from '@dropvault/shared';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError, NotFoundError, ValidationError } from '../../../shared/errors/index.js';
import { logRequestError } from './log-request-error.js';
import { routeOf, UNMATCHED_ROUTE } from './logger.js';

export interface MappedError {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string;
  readonly fields?: readonly string[];
  readonly errorId?: string;
}

const INTERNAL_MESSAGE = 'Something went wrong';

const STATUS_TABLE: Readonly<Record<number, { code: string; message: string }>> = {
  400: { code: 'VALIDATION_FAILED', message: 'Invalid request' },
  401: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
  403: { code: 'FORBIDDEN', message: 'Forbidden' },
  404: { code: 'NOT_FOUND', message: 'Not found' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'Payload too large' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported media type' },
  429: { code: 'RATE_LIMITED', message: 'Too many requests' },
};

export function newErrorId(): string {
  return randomBytes(8).toString('hex');
}

/** statusCode of any thrown value with a numeric one (an Error or a plain object), else 500. */
function statusOf(err: unknown): number {
  const status = typeof err === 'object' && err !== null ? (err as { statusCode?: unknown }).statusCode : undefined;
  return typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

function isCsrfError(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' && code.startsWith('FST_CSRF_');
}

function mapAppError(err: AppError): MappedError {
  const base = { statusCode: err.statusCode, code: err.code, message: err.message };
  const withFields = err instanceof ValidationError ? { ...base, fields: err.fields } : base;
  return err.statusCode >= 500 ? { ...withFields, errorId: newErrorId() } : withFields;
}

/** The single mapping from any thrown value to a response; never uses err.message of a library error. */
export function mapError(err: unknown): MappedError {
  if (err instanceof AppError) return mapAppError(err);
  const statusCode = statusOf(err);
  if (statusCode >= 500) {
    return { statusCode, code: 'INTERNAL', message: INTERNAL_MESSAGE, errorId: newErrorId() };
  }
  if (statusCode === 403 && isCsrfError(err)) {
    return { statusCode, code: 'CSRF_INVALID', message: 'Invalid CSRF token' };
  }
  return { statusCode, ...(STATUS_TABLE[statusCode] ?? { code: 'BAD_REQUEST', message: 'Bad request' }) };
}

export function toApiBody(mapped: MappedError): ApiError {
  return {
    error: {
      code: mapped.code,
      message: mapped.message,
      ...(mapped.errorId === undefined ? {} : { errorId: mapped.errorId }),
      ...(mapped.fields === undefined ? {} : { fields: [...mapped.fields] }),
    },
  };
}

function respond(err: unknown, request: FastifyRequest, reply: FastifyReply, where: string): FastifyReply {
  const mapped = mapError(err);
  logRequestError(request.log, err, mapped, where);
  return reply.status(mapped.statusCode).send(toApiBody(mapped));
}

/** Fastify 5 calls this for errors raised before routing (bad URL); it shares the mapper and logger. */
export function frameworkErrors(err: FastifyError, request: FastifyRequest, reply: FastifyReply): void {
  void respond(err, request, reply, UNMATCHED_ROUTE);
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((err, request, reply) => respond(err, request, reply, routeOf(request)));
  app.setNotFoundHandler((request, reply) =>
    respond(new NotFoundError('route not found'), request, reply, UNMATCHED_ROUTE),
  );
}
