import type { FastifyReply, FastifyRequest } from 'fastify';
import { IDEMPOTENCY_HEADER } from '../contract.js';

export async function sendError(reply: FastifyReply, status: number, code: string): Promise<FastifyReply> {
  return reply.code(status).send({ error: { code } });
}

/** The Idempotency-Key header, or a 400 already sent (then `undefined`). */
export async function requireIdempotencyKey(request: FastifyRequest, reply: FastifyReply): Promise<string | undefined> {
  const raw = request.headers[IDEMPOTENCY_HEADER];
  if (typeof raw === 'string' && raw.length >= 1 && raw.length <= 200) return raw;
  await sendError(reply, 400, 'IDEMPOTENCY_KEY_REQUIRED');
  return undefined;
}
