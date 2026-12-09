import type { FastifyBaseLogger } from 'fastify';
import pino, { type DestinationStream } from 'pino';

const SAFE_CODE = /^[A-Za-z0-9_.:-]{1,64}$/;
const REDACTED_KEYS = [
  'cookie', 'set-cookie', 'authorization', 'x-csrf-token', 'x-mockpay-signature',
  'password', 'token', 'claimToken', 'claim_token',
];

interface RequestLike {
  readonly id?: unknown;
  readonly method?: unknown;
  readonly is404?: boolean;
  readonly routeOptions?: { readonly url?: string };
}

function routeOf(request: RequestLike): string {
  const url = request.routeOptions?.url;
  if (request.is404 === true || url === undefined || url === '*') return '<unmatched>';
  return url;
}

function typeOf(value: unknown): string {
  if (value instanceof Error) return value.constructor.name;
  if (value === null) return 'null';
  return typeof value;
}

function codeOf(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const code = (value as { code?: unknown }).code;
  return typeof code === 'string' && SAFE_CODE.test(code) ? code : undefined;
}

/** Same fixed serializers as the backend logger: no raw url, no message, no stack. */
export function createLogger(options: { level?: string; stream?: DestinationStream } = {}): FastifyBaseLogger {
  const paths = REDACTED_KEYS.flatMap((key) => [`["${key}"]`, `*["${key}"]`, `*.*["${key}"]`]);
  return pino(
    {
      level: options.level ?? 'info',
      redact: { paths, censor: '[redacted]' },
      serializers: {
        req: (request: RequestLike) => ({ method: request.method, route: routeOf(request), reqId: request.id }),
        res: (reply: { statusCode?: number }) => ({ statusCode: reply.statusCode }),
        err: (e: unknown) => {
          const code = codeOf(e);
          return code === undefined ? { type: typeOf(e) } : { type: typeOf(e), code };
        },
      },
    },
    options.stream,
  );
}
