import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { DeliverRequestSchema, FailNextRequestSchema, SCOPES } from '../contract.js';
import { requireScope } from '../hooks/require-scope.js';
import { sendError } from './http-helpers.js';

/** Replay controls; registered only when DEV_CONTROLS is true, and only the dev key opens them. */
export function devRoutes(ctx: Ctx) {
  return async (app: FastifyInstance): Promise<void> => {
    app.addHook('preHandler', requireScope(ctx.keys, SCOPES.dev));

    app.post<{ Params: { id: string } }>('/dev/sessions/:id/deliver', async (request, reply) => {
      const parsed = DeliverRequestSchema.safeParse(request.body);
      if (!parsed.success) return sendError(reply, 400, 'INVALID_REQUEST');
      const session = ctx.store.session(request.params.id);
      if (session === undefined) return sendError(reply, 404, 'SESSION_NOT_FOUND');
      const { events, repeat } = parsed.data;
      ctx.dispatcher.track(async () => {
        for (const spec of events) {
          if (spec.delayMs > 0) await ctx.deps.delay(spec.delayMs);
          // Money-in wins (D5): a replayed success marks the session paid, a failure never undoes it.
          if (spec.type === 'payment.succeeded') session.status = 'succeeded';
          else if (session.status !== 'succeeded') session.status = 'failed';
          const event = ctx.dispatcher.eventFor(session, spec.type);
          for (let i = 0; i < repeat; i += 1) await ctx.dispatcher.deliver(event);
        }
      });
      return reply.code(202).send({ scheduled: events.length * repeat });
    });

    app.post('/dev/refunds/fail-next', async (request, reply) => {
      const parsed = FailNextRequestSchema.safeParse(request.body);
      if (!parsed.success) return sendError(reply, 400, 'INVALID_REQUEST');
      ctx.store.setFailNext(parsed.data.count);
      return reply.code(200).send({ count: parsed.data.count });
    });
  };
}
