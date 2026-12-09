import type { FastifyRequest } from 'fastify';
import type { Clock } from '../../../../../shared/clock/index.js';
import { WebhookSignatureInvalidError } from '../../../application/errors.js';
import { verifyWebhookSignature } from '../../../domain/webhook-signature.js';

export interface WebhookSignatureOptions {
  readonly secret: string;
  readonly toleranceSeconds: number;
  readonly clock: Clock;
}

/**
 * `preHandler` for `/internal/webhooks/*`: verifies `X-MockPay-Signature` over the raw request body
 * (kept as a Buffer by the route's own content-type parser) before any database access (principle 2).
 */
export function requireWebhookSignature(options: WebhookSignatureOptions) {
  return async (request: FastifyRequest): Promise<void> => {
    const header = request.headers['x-mockpay-signature'];
    const ok =
      Buffer.isBuffer(request.body) &&
      verifyWebhookSignature({
        secret: options.secret,
        rawBody: request.body,
        header: typeof header === 'string' ? header : undefined,
        nowSeconds: Math.floor(options.clock.now().getTime() / 1000),
        toleranceSeconds: options.toleranceSeconds,
      });
    if (!ok) throw new WebhookSignatureInvalidError();
  };
}
