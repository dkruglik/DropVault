import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { CreateRefundRequestSchema, RefundSchema, SCOPES } from '../contract.js';
import { requireScope } from '../hooks/require-scope.js';
import type { RefundRecord } from '../store.js';
import { requireIdempotencyKey, sendError } from './http-helpers.js';

const view = (r: RefundRecord) => RefundSchema.parse({ ...r, status: 'refunded' });

/**
 * POST /v1/refunds. A result is stored per Idempotency-Key only when the refund succeeded (D43):
 * a repeated key after a success returns it, after a failure it is a fresh attempt.
 */
export function refundRoutes(ctx: Ctx) {
  return async (app: FastifyInstance): Promise<void> => {
    app.post('/v1/refunds', { preHandler: requireScope(ctx.keys, SCOPES.payments) }, async (request, reply) => {
      const key = await requireIdempotencyKey(request, reply);
      if (key === undefined) return reply;
      const parsed = CreateRefundRequestSchema.safeParse(request.body);
      if (!parsed.success) return sendError(reply, 400, 'INVALID_REQUEST');
      const stored = ctx.store.refundForKey(key);
      if (stored !== undefined) {
        if (stored.sessionId !== parsed.data.sessionId) return sendError(reply, 422, 'IDEMPOTENCY_KEY_REUSED');
        return reply.code(200).send(view(stored));
      }
      const session = ctx.store.session(parsed.data.sessionId);
      if (session === undefined) return sendError(reply, 404, 'SESSION_NOT_FOUND');
      if (session.status !== 'succeeded') return sendError(reply, 409, 'SESSION_NOT_PAID');
      if (ctx.store.takeFailNext()) return sendError(reply, 503, 'PROVIDER_UNAVAILABLE');
      const already = ctx.store.refundForSession(session.id);
      const refund: RefundRecord = already ?? { id: ctx.store.newId('re'), sessionId: session.id, amount: session.amount };
      ctx.store.saveRefund(key, refund);
      return reply.code(already === undefined ? 201 : 200).send(view(refund));
    });
  };
}
