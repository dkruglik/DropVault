import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { sendError } from './http-helpers.js';
import { renderPayPage } from './pay-page-html.js';

/** The fake pay page: Succeed / Fail / Slow. Browser POSTs need Origin = MOCKPAY_PUBLIC_URL. */
export function payPageRoutes(ctx: Ctx) {
  return async (app: FastifyInstance): Promise<void> => {
    // The buttons post an (empty) urlencoded form; accept and ignore it.
    app.addContentTypeParser('application/x-www-form-urlencoded', (_req, _payload, done) => done(null, {}));
    const csp = `default-src 'none'; base-uri 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self' ${ctx.config.webOrigin}`;

    app.get<{ Params: { id: string } }>('/pay/:id', async (request, reply) => {
      const session = ctx.store.session(request.params.id);
      if (session === undefined) return sendError(reply, 404, 'SESSION_NOT_FOUND');
      return reply
        .header('content-security-policy', csp)
        .header('cache-control', 'no-store')
        .type('text/html; charset=utf-8')
        .send(renderPayPage(session));
    });

    app.post<{ Params: { id: string; action: string } }>('/pay/:id/:action', async (request, reply) => {
      if (request.headers.origin !== ctx.config.publicUrl) return sendError(reply, 403, 'ORIGIN_NOT_ALLOWED');
      const session = ctx.store.session(request.params.id);
      const action = request.params.action;
      if (session === undefined || !['succeed', 'fail', 'slow'].includes(action)) {
        return sendError(reply, 404, 'NOT_FOUND');
      }
      if (session.status === 'open') {
        if (action === 'slow') {
          session.status = 'processing';
          ctx.dispatcher.track(async () => {
            await ctx.deps.delay(ctx.config.slowDelayMs);
            session.status = 'succeeded';
            await ctx.dispatcher.deliver(ctx.dispatcher.eventFor(session, 'payment.succeeded'));
          });
        } else {
          session.status = action === 'succeed' ? 'succeeded' : 'failed';
          const type = action === 'succeed' ? 'payment.succeeded' : 'payment.failed';
          ctx.dispatcher.track(async () => void (await ctx.dispatcher.deliver(ctx.dispatcher.eventFor(session, type))));
        }
      }
      return reply.redirect(`${ctx.config.webOrigin}/checkout/${encodeURIComponent(session.orderId)}/result`, 303);
    });
  };
}
