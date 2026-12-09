import type { FastifyBaseLogger } from 'fastify';
import type { Clock } from '../../../shared/clock/index.js';
import { PROVIDER_TIMEOUT_MS } from '../../../config/parts.js';
import { MAX_REFUND_ATTEMPTS, refundBackoffSeconds, refundBatchSize } from '../domain/refund-schedule.js';
import type { ClaimedRefund, PaymentProviderPort, RefundStore } from './ports.js';

/**
 * D43: the only caller of `PaymentProviderPort.refund`. The claim (on the scheduler's locked
 * transaction) leases due rows with `next_refund_at = now + REFUND_LEASE_MS`; the provider is called
 * after that commit, with `Idempotency-Key: refund:<order_id>`, and the result is written per order.
 */
export class RefundJob {
  private claimed: ClaimedRefund[] = [];
  private readonly batchSize: number;

  constructor(
    private readonly store: RefundStore,
    private readonly provider: PaymentProviderPort,
    private readonly clock: Clock,
    private readonly leaseMs: number,
    private readonly log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>,
  ) {
    this.batchSize = refundBatchSize(leaseMs, PROVIDER_TIMEOUT_MS);
  }

  /** Scheduler `run` step, on the claim transaction; `claimStore` is bound to it. */
  async claim(claimStore: RefundStore): Promise<'more' | void> {
    // Rows of an earlier claim that never reached `process` are dropped: their lease ends and they are claimed again.
    this.claimed = [];
    const now = this.clock.now();
    const rows = await claimStore.claimDue(now, new Date(now.getTime() + this.leaseMs), this.batchSize);
    this.claimed = rows;
    return rows.length === this.batchSize ? 'more' : undefined;
  }

  /** Scheduler `afterCommit` step: provider calls for everything claimed, outside any transaction. */
  async process(): Promise<void> {
    const batch = this.claimed;
    this.claimed = [];
    for (const refund of batch) {
      try {
        await this.refundOne(refund);
      } catch (err) {
        // One order must not abort the batch; its lease ends and it is retried. Constant message: no error text is logged.
        this.log.error({ orderId: refund.orderId, errorType: err instanceof Error ? err.name : typeof err }, 'refund processing failed, retried after the lease');
      }
    }
  }

  private async refundOne(refund: ClaimedRefund): Promise<void> {
    const result =
      refund.sessionId === null
        ? ({ ok: false, status: 'none', code: 'NO_SESSION' } as const)
        : await this.provider.refund({ orderId: refund.orderId, sessionId: refund.sessionId });
    const now = this.clock.now();
    if (result.ok) {
      await this.store.markRefunded(refund.orderId, now);
      this.log.info({ orderId: refund.orderId }, 'order refunded');
      return;
    }
    const attempts = refund.attempts + 1;
    const last = attempts >= MAX_REFUND_ATTEMPTS;
    const nextAt = last ? null : new Date(now.getTime() + refundBackoffSeconds(attempts) * 1000);
    await this.store.recordFailure(refund.orderId, attempts, nextAt, now);
    const fields = { orderId: refund.orderId, attempts, providerStatus: result.status, providerCode: result.code };
    if (last) this.log.error(fields, 'refund failed for good, manual action needed');
    else this.log.warn(fields, 'refund attempt failed, will retry');
  }
}
