import type { FastifyBaseLogger } from 'fastify';
import pino, { type DestinationStream } from 'pino';
import { libCodeOf, typeOf } from './log-request-error.js';

export const UNMATCHED_ROUTE = '<unmatched>';

interface RequestLike {
  readonly id?: unknown;
  readonly method?: unknown;
  readonly is404?: boolean;
  readonly routeOptions?: { readonly url?: string };
}

/** The route pattern, or a constant when no route matched; never the raw url (§3 principle 11). */
export function routeOf(request: RequestLike): string {
  const url = request.routeOptions?.url;
  if (request.is404 === true || url === undefined || url === '*') return UNMATCHED_ROUTE;
  return url;
}

const REDACTED_KEYS = [
  'cookie', 'set-cookie', 'authorization', 'x-csrf-token', 'x-mockpay-signature',
  'password', 'token', 'claimToken', 'claim_token',
];

export interface LoggerOptions {
  readonly level?: string;
  readonly stream?: DestinationStream;
}

export function createLogger(options: LoggerOptions = {}): FastifyBaseLogger {
  const paths = REDACTED_KEYS.flatMap((key) => [`["${key}"]`, `*["${key}"]`, `*.*["${key}"]`]);
  return pino(
    {
      level: options.level ?? 'info',
      redact: { paths, censor: '[redacted]' },
      serializers: {
        req: (request: RequestLike) => ({ method: request.method, route: routeOf(request), reqId: request.id }),
        err: (e: unknown) => {
          const code = libCodeOf(e);
          return code === undefined ? { type: typeOf(e) } : { type: typeOf(e), code };
        },
        res: (reply: { statusCode?: number }) => ({ statusCode: reply.statusCode }),
      },
    },
    options.stream,
  );
}
