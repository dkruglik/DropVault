import type { FastifyBaseLogger } from 'fastify';
import type { EmailProvider } from '../../../infrastructure/email/index.js';
import type { Clock } from '../../../shared/clock/index.js';
import { PROVIDER_TIMEOUT_MS } from '../../../config/parts.js';
import {
  GIFT_EMAIL_LEASE_MS, giftEmailBackoffSeconds, giftEmailBatchSize, hashGiftToken, MAX_GIFT_EMAIL_ATTEMPTS, newGiftToken,
} from '../domain/gift-token.js';
import type { DueGift, GiftEmailStore } from './ports.js';

export interface GiftEmailJobOptions {
  readonly claimTtlHours: number;
  readonly webOrigin: string;
  readonly log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
}

interface Outgoing {
  readonly gift: DueGift;
  /** Lives in this process only until the send; never stored, never logged (principle 11). */
  readonly token: string;
}

/**
 * F7 outbox. The claim (on the scheduler's locked transaction) leases due rows, generates a fresh
 * token per row and stores only its hash with the 72 h expiry; the email is sent after that commit
 * (principle 9). A failed send backs off 2^n seconds and rotates the token on the next attempt.
 */
export class GiftEmailJob {
  private claimed: Outgoing[] = [];
  private readonly batchSize = giftEmailBatchSize(GIFT_EMAIL_LEASE_MS, PROVIDER_TIMEOUT_MS);

  constructor(
    private readonly store: GiftEmailStore,
    private readonly email: EmailProvider,
    private readonly clock: Clock,
    private readonly options: GiftEmailJobOptions,
  ) {}

  /** Scheduler `run` step; `claimStore` is bound to the claim transaction. */
  async claim(claimStore: GiftEmailStore): Promise<'more' | void> {
    // Tokens of an earlier claim that never reached `process` are dropped: their lease ends and a fresh token is made.
    this.claimed = [];
    const now = this.clock.now();
    const rows = await claimStore.claimDue(now, new Date(now.getTime() + GIFT_EMAIL_LEASE_MS), this.batchSize);
    const expiresAt = new Date(now.getTime() + this.options.claimTtlHours * 3_600_000);
    const outgoing: Outgoing[] = [];
    for (const gift of rows) {
      const token = newGiftToken();
      await claimStore.assignToken(gift.id, hashGiftToken(token), expiresAt);
      outgoing.push({ gift, token });
    }
    this.claimed = outgoing;
    return rows.length === this.batchSize ? 'more' : undefined;
  }

  /** Scheduler `afterCommit` step: the sends, outside any transaction. */
  async process(): Promise<void> {
    const batch = this.claimed;
    this.claimed = [];
    for (const item of batch) {
      try {
        await this.sendOne(item);
      } catch (err) {
        // One row must not abort the batch; its lease ends and it is retried. Constant message: no error text is logged.
        this.log.error({ giftClaimId: item.gift.id, errorType: err instanceof Error ? err.name : typeof err }, 'gift email processing failed, retried after the lease');
      }
    }
  }

  private get log(): GiftEmailJobOptions['log'] {
    return this.options.log;
  }

  private async sendOne({ gift, token }: Outgoing): Promise<void> {
    // A refund may have revoked the gift since the claim commit: never send a dead link.
    if (!(await this.store.isSendable(gift.id))) {
      this.log.info({ giftClaimId: gift.id }, 'gift email skipped, revoked or no longer pending');
      return;
    }
    try {
      await this.email.send({
        to: gift.recipientEmail,
        subject: `${gift.buyerHandle} sent you a gift: ${gift.offerTitle}`,
        text: [
          `${gift.buyerHandle} sent you ${gift.quantity} x ${gift.offerTitle} on DropVault.`,
          `Claim it (log in first): ${this.options.webOrigin}/claim/${token}`,
          `The link works once and expires in ${this.options.claimTtlHours} hours.`,
        ].join('\n'),
      });
    } catch (err) {
      await this.fail(gift, err);
      return;
    }
    // D32: the link expires `TTL` after the email is sent, so the expiry is stamped now, not at the claim.
    await this.store.markSent(gift.id, new Date(this.clock.now().getTime() + this.options.claimTtlHours * 3_600_000));
    this.log.info({ giftClaimId: gift.id }, 'gift email sent');
  }

  private async fail(gift: DueGift, err: unknown): Promise<void> {
    const attempts = gift.attempts + 1;
    const dead = attempts >= MAX_GIFT_EMAIL_ATTEMPTS;
    const nextAt = dead ? null : new Date(this.clock.now().getTime() + giftEmailBackoffSeconds(attempts) * 1000);
    await this.store.recordFailure(gift.id, attempts, nextAt);
    const code = typeof (err as { code?: unknown } | null)?.code === 'string' ? (err as { code: string }).code : 'UNKNOWN';
    const fields = { giftClaimId: gift.id, attempts, errorCode: code };
    if (dead) this.log.error(fields, 'gift email failed for good, the link is dead');
    else this.log.warn(fields, 'gift email attempt failed, will retry');
  }
}
