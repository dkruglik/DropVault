import type { FulfilmentTx } from '../application/fulfilment-port.js';
import type { RawDb } from './raw-db.js';
import * as fulfil from './sql-fulfil.js';
import * as release from './sql-release.js';
import * as reserve from './sql-reserve.js';

/** The inventory statements `payments` runs inside its own transaction (F4-F6). */
export class PrismaFulfilmentTx implements FulfilmentTx {
  constructor(private readonly db: RawDb) {}

  findOffer: FulfilmentTx['findOffer'] = (id) => reserve.findOffer(this.db, id);
  lockQuota: FulfilmentTx['lockQuota'] = (p, o) => reserve.lockQuota(this.db, p, o);
  countUsed: FulfilmentTx['countUsed'] = (p, o, now) => reserve.countUsed(this.db, p, o, now);
  releaseReservations: FulfilmentTx['releaseReservations'] = (ids, s, now) =>
    release.releaseReservations(this.db, ids, s, now);
  lockReservationDetail: FulfilmentTx['lockReservationDetail'] = (id) => fulfil.lockReservationDetail(this.db, id);
  confirmReservation: FulfilmentTx['confirmReservation'] = (r, o, now) => fulfil.confirmReservation(this.db, r, o, now);
  tryReReserve: FulfilmentTx['tryReReserve'] = (input) => fulfil.tryReReserve(this.db, input);
}

/** The public way to get the fulfilment statements on a transaction (or client) of the caller. */
export function createFulfilmentTx(db: RawDb): FulfilmentTx {
  return new PrismaFulfilmentTx(db);
}
