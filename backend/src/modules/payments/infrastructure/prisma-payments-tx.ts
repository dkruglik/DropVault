import { createFulfilmentTx } from '../../inventory/index.js';
import type { RawDb } from './raw-db.js';
import type { PaymentsTx } from '../application/ports.js';
import * as admin from './sql-admin-refund.js';
import * as orders from './sql-orders.js';
import * as webhooks from './sql-webhooks.js';

/** The payments statements on one transaction; the inventory statements come from its public API. */
export class PrismaPaymentsTx implements PaymentsTx {
  readonly inventory: PaymentsTx['inventory'];

  constructor(private readonly db: RawDb) {
    this.inventory = createFulfilmentTx(db);
  }

  lockOrder: PaymentsTx['lockOrder'] = (ref) => orders.lockOrder(this.db, ref);
  findOrderByReservation: PaymentsTx['findOrderByReservation'] = (id) => orders.findOrderByReservation(this.db, id);
  ensureOrder: PaymentsTx['ensureOrder'] = (r) => orders.ensureOrder(this.db, r);
  recordEvent: PaymentsTx['recordEvent'] = (o, e, now) => webhooks.recordEvent(this.db, o, e, now);
  setEventOutcome: PaymentsTx['setEventOutcome'] = (id, o) => webhooks.setEventOutcome(this.db, id, o);
  recordDelivery: PaymentsTx['recordDelivery'] = (id, o, out, now) => webhooks.recordDelivery(this.db, id, o, out, now);
  markFailed: PaymentsTx['markFailed'] = (id, now) => orders.markFailed(this.db, id, now);
  markConfirmed: PaymentsTx['markConfirmed'] = (id, c, now) => orders.markConfirmed(this.db, id, c, now);
  markRefundPending: PaymentsTx['markRefundPending'] = (id, r, s, now) => orders.markRefundPending(this.db, id, r, s, now);
  startAdminRefund: PaymentsTx['startAdminRefund'] = (id, from, actor, now) => admin.startAdminRefund(this.db, id, from, actor, now);
}
