import type { FastifyInstance } from 'fastify';
import type { DestinationStream } from 'pino';
import { MemoryEmailProvider } from '../../src/infrastructure/email/index.js';
import { GIFT_EMAIL_JOB_NAME } from '../../src/modules/purchases/index.js';
import { FakeClock } from '../../src/shared/clock/index.js';
import { createPrismaClient, type PrismaClient } from '../../src/shared/db/prisma-client.js';
import { cleanupFixture } from './db-cleanup.js';
import { createFixture, createPlayers, type Fixture } from './fixtures.js';
import { logIn, type Session } from './inventory-http.js';
import { setPasswords, T_OPEN } from './inventory.js';
import { deliver, FakeProvider, paymentsDeps, placeOrder, type Placed } from './payments.js';
import { buildTestApp } from './test-app.js';

export const TEST_GIFT_TTL_HOURS = 72;

export interface PurchasesEnv {
  readonly prisma: PrismaClient;
  readonly clock: FakeClock;
  readonly provider: FakeProvider;
  readonly email: MemoryEmailProvider;
  readonly fx: Fixture;
  readonly app: FastifyInstance;
  readonly buyer: Session;
  readonly ben: Session;
  readonly adminId: string;
  readonly admin: Session;
  /** A player who is neither buyer nor beneficiary. */
  readonly stranger: Session;
  /** Reserves, checks out and delivers a signed `succeeded` webhook: a confirmed order (a gift to `ben` when asked). */
  confirmed(offerId: string, over?: { quantity?: number; serials?: number[]; gift?: boolean }): Promise<Placed>;
  /** An admin refund of a confirmed order (F8), as the back-office route will call it. */
  refund(orderId: string): Promise<void>;
  /** One outbox tick (the gift email job). */
  tickOutbox(): Promise<string>;
  /** The claim token inside the last sent email's link. */
  lastToken(): string;
  close(): Promise<void>;
}

export interface PurchasesEnvOptions {
  readonly logStream?: DestinationStream;
  readonly logLevel?: string;
}

/** One fixture, FakeClock, FakeProvider and a memory EmailProvider behind the real app with its scheduler (not started). */
export async function purchasesEnv(tag: string, options: PurchasesEnvOptions = {}): Promise<PurchasesEnv> {
  const prisma = createPrismaClient();
  const clock = new FakeClock(T_OPEN);
  const provider = new FakeProvider();
  const email = new MemoryEmailProvider();
  const fx = await createFixture(prisma, tag);
  const [adminId = '', strangerId = ''] = await createPlayers(prisma, fx, 2);
  await prisma.player.update({ where: { id: adminId }, data: { role: 'admin' } });
  await setPasswords(prisma, [fx.buyerId, fx.beneficiaryId, adminId, strangerId]);
  const app = buildTestApp(prisma, {
    clock, jobs: true, payments: paymentsDeps(provider), purchases: { email, giftClaimTtlHours: TEST_GIFT_TTL_HOURS },
    ...(options.logStream === undefined ? {} : { logStream: options.logStream, logLevel: options.logLevel ?? 'trace' }),
  });
  await app.ready();
  const buyer = await logIn(app, `${fx.prefix}-buyer`);
  const ben = await logIn(app, `${fx.prefix}-ben`);
  const admin = await logIn(app, `${fx.prefix}-p0`);
  const stranger = await logIn(app, `${fx.prefix}-p1`);
  return {
    prisma, clock, provider, email, fx, app, buyer, ben, adminId, admin, stranger,
    refund: (orderId) => app.payments?.refunds.refund(orderId, adminId) ?? Promise.reject(new Error('no payments')),
    confirmed: async (offerId, over) => {
      const placed = await placeOrder(app, prisma, fx, offerId, over);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } });
      const res = await deliver(app, clock, {
        type: 'succeeded', sessionId: placed.sessionId, orderId: placed.orderId, body: { amount: Number(order.amountMinor) },
      });
      if (res.statusCode !== 200) throw new Error(`webhook answered ${res.statusCode}`);
      return placed;
    },
    tickOutbox: async () => (await app.scheduler?.tick(GIFT_EMAIL_JOB_NAME)) ?? 'no scheduler',
    lastToken: () => {
      const text = email.sent.at(-1)?.text ?? '';
      const match = /\/claim\/([A-Za-z0-9_-]{43})/.exec(text);
      if (match?.[1] === undefined) throw new Error('no claim link in the last email');
      return match[1];
    },
    close: async () => {
      await app.close();
      await prisma.auditLog.deleteMany({ where: { actorId: adminId } });
      await prisma.session.deleteMany({ where: { playerId: { in: [fx.buyerId, fx.beneficiaryId, adminId, strangerId] } } });
      await cleanupFixture(prisma, fx);
      await prisma.$disconnect();
    },
  };
}
