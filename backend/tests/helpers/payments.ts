import { createHmac } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PaymentsDeps } from '../../src/app.js';
import type { PaymentProviderPort, CreateSessionInput, ProviderSession, RefundResult } from '../../src/modules/payments/application/ports.js';
import type { Clock } from '../../src/shared/clock/index.js';
import type { PrismaClient } from '../../src/shared/db/prisma-client.js';
import { ProviderUnavailableError } from '../../src/shared/errors/index.js';
import type { Fixture } from './fixtures.js';

/** A fixed test-only value, not a real secret. */
export const TEST_WEBHOOK_SECRET = 'test-only-webhook-secret-0123456789ab';

/** An in-process stand-in for mock-pay: deterministic sessions per order, scripted refund results. */
export class FakeProvider implements PaymentProviderPort {
  readonly sessionCalls: CreateSessionInput[] = [];
  readonly refundCalls: { orderId: string; sessionId: string }[] = [];
  /** The next `createSession` calls throw `ProviderUnavailableError` this many times. */
  failSessions = 0;
  /** Results handed out per refund call, then `ok`. */
  refundScript: RefundResult[] = [];
  refundDelayMs = 0;

  createSession(input: CreateSessionInput): Promise<ProviderSession> {
    this.sessionCalls.push(input);
    if (this.failSessions > 0) {
      this.failSessions -= 1;
      return Promise.reject(new ProviderUnavailableError());
    }
    const sessionId = `cs_${input.orderId}`;
    return Promise.resolve({ sessionId, redirectUrl: `http://localhost:8081/pay/${sessionId}` });
  }

  async refund(input: { orderId: string; sessionId: string }): Promise<RefundResult> {
    this.refundCalls.push(input);
    if (this.refundDelayMs > 0) await new Promise((r) => setTimeout(r, this.refundDelayMs));
    return this.refundScript.shift() ?? { ok: true };
  }
}

export const failedRefund = (code = 'PROVIDER_UNAVAILABLE'): RefundResult => ({ ok: false, status: '503', code });

export function paymentsDeps(provider: PaymentProviderPort, over: Partial<PaymentsDeps> = {}): PaymentsDeps {
  return {
    provider, webhookSigningSecret: TEST_WEBHOOK_SECRET, webhookToleranceSeconds: 300, refundLeaseMs: 30_000, ...over,
  };
}

export type EventType = 'succeeded' | 'failed';

export interface BodyOptions {
  readonly amount?: number;
  readonly currency?: string;
  readonly omitOrderId?: boolean;
  /** Extra top-level fields, to prove the stored payload is the raw event. */
  readonly extra?: Record<string, unknown>;
}

export function eventBody(
  type: EventType, sessionId: string, orderId: string, id = `evt_${sessionId}_${type}`, o: BodyOptions = {},
): string {
  return JSON.stringify({
    id, type: `payment.${type}`, created: 1, ...o.extra,
    data: {
      sessionId, amount: o.amount ?? 1000, currency: o.currency ?? 'USD',
      metadata: o.omitOrderId === true ? {} : { order_id: orderId },
    },
  });
}

export function sign(body: string, unixSeconds: number, secret = TEST_WEBHOOK_SECRET): string {
  return `t=${unixSeconds},v1=${createHmac('sha256', secret).update(`${unixSeconds}.${body}`).digest('hex')}`;
}

type Light = Awaited<ReturnType<FastifyInstance['inject']>>;

export interface Delivery {
  readonly type: EventType;
  readonly sessionId: string;
  readonly orderId: string;
  readonly eventId?: string;
  readonly body?: BodyOptions;
}

/** POSTs a correctly signed webhook (signed at the app clock's time, as mock-pay re-signs each delivery). */
export function deliver(app: FastifyInstance, clock: Clock, d: Delivery): Promise<Light> {
  const body = eventBody(d.type, d.sessionId, d.orderId, d.eventId, d.body);
  return app.inject({
    method: 'POST', url: '/internal/webhooks/mockpay',
    headers: { 'content-type': 'application/json', 'x-mockpay-signature': sign(body, Math.floor(clock.now().getTime() / 1000)) },
    payload: body,
  });
}

export interface Placed {
  readonly reservationId: string;
  readonly orderId: string;
  readonly sessionId: string;
}

/** A real hold plus a checkout (order `pending_payment`, session stored), through the services. */
export async function placeOrder(
  app: FastifyInstance, prisma: PrismaClient, fx: Fixture, offerId: string,
  over: { quantity?: number; serials?: number[]; gift?: boolean } = {},
): Promise<Placed> {
  const hold = await app.inventory.reserve.reserve({
    buyerId: fx.buyerId, offerId, quantity: over.quantity ?? 2,
    ...(over.serials === undefined ? {} : { serials: over.serials }),
    ...(over.gift === true ? { recipientHandle: `${fx.prefix}-ben` } : {}),
  });
  const { orderId } = await (app.payments?.checkout.checkout(hold.reservationId, fx.buyerId) ?? Promise.reject(new Error('no payments')));
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  return { reservationId: hold.reservationId, orderId, sessionId: order.providerSessionId ?? '' };
}

/** A logger that records messages, for the rule-23 outcome checks. */
export function spyLog(): { log: import('fastify').FastifyBaseLogger; lines: { level: string; obj: unknown; msg: string }[] } {
  const lines: { level: string; obj: unknown; msg: string }[] = [];
  const record = (level: string) => (obj: unknown, msg?: string): void => { lines.push({ level, obj, msg: msg ?? '' }); };
  const log = { info: record('info'), warn: record('warn'), error: record('error'), debug: () => undefined } as unknown;
  return { log: log as import('fastify').FastifyBaseLogger, lines };
}

/**
 * Drives a pooled order into `refund_pending` (`late_sold_out`) through the real webhook path:
 * the hold expires, another player takes the stock, then the payment arrives.
 */
export async function lateRefundOrder(
  env: { app: FastifyInstance; prisma: PrismaClient; fx: Fixture; clock: { advance(ms: number): void; now(): Date } },
  offerId: string,
): Promise<Placed> {
  const placed = await placeOrder(env.app, env.prisma, env.fx, offerId, { quantity: 2 });
  env.clock.advance(8 * 60_000);
  await env.app.inventory.reserve.reserve({ buyerId: env.fx.beneficiaryId, offerId, quantity: 2 });
  await deliver(env.app, env.clock, { type: 'succeeded', sessionId: placed.sessionId, orderId: placed.orderId });
  return placed;
}
