import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { NotFoundError } from '../../../../../shared/errors/index.js';
import { WebhookAmountMismatchError } from '../../../application/errors.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { ProcessWebhookService } from '../../../application/process-webhook.service.js';
import { requireWebhookSignature, type WebhookSignatureOptions } from '../hooks/require-webhook-signature.js';

const MAX_BODY_BYTES = 64 * 1024;

/** The provider event body (mock-pay `WebhookEventSchema`); only what the state machine needs. */
const WebhookBodySchema = z.object({
  id: z.string().min(1).max(200),
  type: z.enum(['payment.succeeded', 'payment.failed']),
  data: z.object({
    sessionId: z.string().min(1).max(200),
    amount: z.number().int(),
    currency: z.string().length(3),
    // Optional: the order is then found by its provider session (F5 step 2).
    metadata: z.object({ order_id: z.string().max(64).optional() }).optional(),
  }),
});

function parseBody(raw: Buffer): unknown {
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    return undefined;
  }
}

/**
 * POST /internal/webhooks/mockpay: F5. The plugin scope owns a parser that keeps the raw buffer, so
 * the signature covers the exact bytes; no other route sees it. 200 for every known order, 404 for
 * an unknown one (the provider retries, the event id is not consumed).
 */
export const webhookRoute: FastifyPluginAsync<{ service: ProcessWebhookService; signature: WebhookSignatureOptions }> = async (
  app,
  { service, signature },
) => {
  app.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: MAX_BODY_BYTES }, (_request, body, done) => {
    done(null, body);
  });
  app.post(
    '/internal/webhooks/mockpay',
    {
      // No IP rate limit (D30): the HMAC is the only protection, and a burst of signed events
      // (the proof run sends hundreds in seconds) must never be dropped before the signature check.
      preHandler: [requireWebhookSignature(signature)],
    },
    async (request, reply) => {
      const raw = parseBody(request.body as Buffer);
      const event = parseOrThrow(WebhookBodySchema, raw);
      const outcome = await service.process({
        providerEventId: event.id,
        type: event.type === 'payment.succeeded' ? 'succeeded' : 'failed',
        sessionId: event.data.sessionId,
        orderId: event.data.metadata?.order_id ?? null,
        amountMinor: event.data.amount,
        currency: event.data.currency,
        payload: raw,
      });
      if (outcome === 'unknown_order') throw new NotFoundError();
      if (outcome === 'amount_mismatch') {
        request.log.error({ eventId: event.id }, 'webhook amount or currency differs from the order, event rejected');
        throw new WebhookAmountMismatchError();
      }
      return reply.status(200).send({ received: true });
    },
  );
};
