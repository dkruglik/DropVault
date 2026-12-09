import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { CreateSessionRequestSchema, SCOPES, SessionSchema } from '../contract.js';
import { requireScope } from '../hooks/require-scope.js';
import type { SessionRecord } from '../store.js';
import { requireIdempotencyKey, sendError } from './http-helpers.js';

export function sessionView(ctx: Ctx, s: SessionRecord) {
  return SessionSchema.parse({
    id: s.id,
    status: s.status,
    redirectUrl: `${ctx.config.publicUrl}/pay/${s.id}`,
    amount: s.amount,
    currency: s.currency,
    metadata: { order_id: s.orderId },
  });
}

/** POST /v1/sessions: a repeated Idempotency-Key returns the first session. */
export function sessionRoutes(ctx: Ctx) {
  return async (app: FastifyInstance): Promise<void> => {
    app.post('/v1/sessions', { preHandler: requireScope(ctx.keys, SCOPES.payments) }, async (request, reply) => {
      const key = await requireIdempotencyKey(request, reply);
      if (key === undefined) return reply;
      const parsed = CreateSessionRequestSchema.safeParse(request.body);
      if (!parsed.success) return sendError(reply, 400, 'INVALID_REQUEST');
      const fingerprint = `${parsed.data.amount}|${parsed.data.currency}|${parsed.data.metadata.order_id}`;
      const known = ctx.store.sessionForKey(key);
      if (known !== undefined) {
        if (known.fingerprint !== fingerprint) return sendError(reply, 422, 'IDEMPOTENCY_KEY_REUSED');
        return reply.code(200).send(sessionView(ctx, known.session));
      }
      const session: SessionRecord = {
        id: ctx.store.newId('cs'),
        status: 'open',
        amount: parsed.data.amount,
        currency: parsed.data.currency,
        orderId: parsed.data.metadata.order_id,
        events: new Map(),
      };
      ctx.store.saveSession(key, session, fingerprint);
      return reply.code(201).send(sessionView(ctx, session));
    });
  };
}
