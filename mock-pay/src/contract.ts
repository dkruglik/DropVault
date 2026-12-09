import { z } from 'zod';

/**
 * The mock-pay HTTP contract, shared by the backend adapter and the proof tests.
 *
 * Error body (provider style, outside rule 21's scope): `{ error: { code, message? } }`.
 * Auth: `Authorization: Bearer <key>`. `MOCKPAY_API_KEY` has scope `payments:write` (`/v1/*`),
 * `MOCKPAY_DEV_KEY` has scope `dev:deliver` (`/dev/*`). Wrong scope -> 403 INSUFFICIENT_SCOPE,
 * missing or unknown key -> 401 UNAUTHORIZED.
 */
export const SCOPES = { payments: 'payments:write', dev: 'dev:deliver' } as const;
export type Scope = (typeof SCOPES)[keyof typeof SCOPES];

export const ProviderErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string().optional() }),
});

export const IDEMPOTENCY_HEADER = 'idempotency-key';
export const SIGNATURE_HEADER = 'x-mockpay-signature';
export const SIGNATURE_TOLERANCE_SECONDS = 300;

/** POST /v1/sessions (header Idempotency-Key required). 201 first time, 200 for a repeated key. */
export const CreateSessionRequestSchema = z.object({
  amount: z.number().int().positive(), // minor units
  currency: z.string().length(3),
  metadata: z.object({ order_id: z.string().min(1).max(64) }),
});
export const SessionStatusSchema = z.enum(['open', 'processing', 'succeeded', 'failed']);
export const SessionSchema = z.object({
  id: z.string(),
  status: SessionStatusSchema,
  redirectUrl: z.string(), // `${MOCKPAY_PUBLIC_URL}/pay/<id>`
  amount: z.number().int(),
  currency: z.string(),
  metadata: z.object({ order_id: z.string() }),
});

/** POST /v1/refunds (header Idempotency-Key required). Only a succeeded session can be refunded. */
export const CreateRefundRequestSchema = z.object({ sessionId: z.string().min(1) });
export const RefundSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  status: z.literal('refunded'),
  amount: z.number().int(),
});
/** Errors: 404 SESSION_NOT_FOUND, 409 SESSION_NOT_PAID, 503 PROVIDER_UNAVAILABLE (fail-next). */

/** Webhook body POSTed to API_WEBHOOK_URL. The event id is stable per (session, type). */
export const WebhookEventTypeSchema = z.enum(['payment.succeeded', 'payment.failed']);
export const WebhookEventSchema = z.object({
  id: z.string(),
  type: WebhookEventTypeSchema,
  created: z.number().int(), // unix seconds, set when the event is first created
  data: z.object({
    sessionId: z.string(),
    amount: z.number().int(),
    currency: z.string(),
    metadata: z.object({ order_id: z.string() }),
  }),
});
export type WebhookEvent = z.infer<typeof WebhookEventSchema>;

/** POST /dev/sessions/:id/deliver (dev key). Replies 202 `{scheduled}`; deliveries run in the background. */
export const DeliverRequestSchema = z.object({
  events: z.array(z.object({ type: WebhookEventTypeSchema, delayMs: z.number().int().min(0).max(600_000).default(0) })).min(1).max(20),
  repeat: z.number().int().min(1).max(20).default(1),
});
/** POST /dev/refunds/fail-next (dev key): the next `count` refund calls answer 503. */
export const FailNextRequestSchema = z.object({ count: z.number().int().min(0).max(100) });
