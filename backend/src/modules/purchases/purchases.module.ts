import type { FastifyBaseLogger, FastifyPluginAsync } from 'fastify';
import type { EmailProvider } from '../../infrastructure/email/index.js';
import type { JobDefinition } from '../../jobs/scheduler.js';
import type { Clock } from '../../shared/clock/index.js';
import type { PrismaClient } from '../../shared/db/prisma-client.js';
import { ClaimGiftService } from './application/claim-gift.service.js';
import { GiftEmailJob } from './application/gift-email.job.js';
import { GetReceiptService, ListPurchasesService } from './application/purchases.services.js';
import { PrismaGiftClaimStore, PrismaGiftEmailStore } from './infrastructure/sql-gift-claims.js';
import { PrismaPurchaseReader } from './infrastructure/sql-purchases.js';
import { claimGiftRoute } from './presentation/http/routes/claim-gift.route.js';
import { myPurchasesRoute } from './presentation/http/routes/my-purchases.route.js';
import { receiptRoute } from './presentation/http/routes/receipt.route.js';

/** The `pg_try_advisory_xact_lock` key of the gift email outbox (D47); distinct from every other job. */
export const GIFT_EMAIL_LOCK_KEY = 470_400;
export const GIFT_EMAIL_JOB_NAME = 'gift-email';

export interface PurchasesModuleOptions {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly email: EmailProvider;
  /** `WEB_ORIGIN`: the claim link is `<webOrigin>/claim/<token>`. */
  readonly webOrigin: string;
  /** `GIFT_CLAIM_TTL_HOURS`. */
  readonly giftClaimTtlHours: number;
  readonly log: FastifyBaseLogger;
}

export interface PurchasesModule {
  readonly routes: FastifyPluginAsync;
  readonly giftEmailJob: GiftEmailJob;
  /** The outbox as a single-flight scheduler job (F7, D47). */
  giftEmailJobDefinition(intervalMs: number): JobDefinition;
}

export function createPurchasesModule(options: PurchasesModuleOptions): PurchasesModule {
  const { prisma, clock } = options;
  const reader = new PrismaPurchaseReader(prisma);
  const claim = new ClaimGiftService(new PrismaGiftClaimStore(prisma), reader, clock);
  const job = new GiftEmailJob(new PrismaGiftEmailStore(prisma), options.email, clock, {
    claimTtlHours: options.giftClaimTtlHours, webOrigin: options.webOrigin, log: options.log,
  });
  return {
    giftEmailJob: job,
    routes: async (app) => {
      await app.register(myPurchasesRoute, { service: new ListPurchasesService(reader) });
      await app.register(receiptRoute, { service: new GetReceiptService(reader) });
      await app.register(claimGiftRoute, { service: claim });
    },
    giftEmailJobDefinition: (intervalMs) => ({
      name: GIFT_EMAIL_JOB_NAME,
      lockKey: GIFT_EMAIL_LOCK_KEY,
      intervalMs,
      run: (tx) => job.claim(new PrismaGiftEmailStore(tx)),
      afterCommit: () => job.process(),
    }),
  };
}
