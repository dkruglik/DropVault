import type { InventoryTx } from '../application/ports.js';
import type { RawDb } from './raw-db.js';
import * as reserve from './sql-reserve.js';
import * as release from './sql-release.js';

/** The inventory statements on one transaction (or client); the SQL lives in `sql-reserve` and `sql-release`. */
export class PrismaInventoryTx implements InventoryTx {
  constructor(private readonly db: RawDb) {}

  findOffer: InventoryTx['findOffer'] = (id) => reserve.findOffer(this.db, id);
  lockQuota: InventoryTx['lockQuota'] = (p, o) => reserve.lockQuota(this.db, p, o);
  countUsed: InventoryTx['countUsed'] = (p, o, now) => reserve.countUsed(this.db, p, o, now);
  insertReservation: InventoryTx['insertReservation'] = (r) => reserve.insertReservation(this.db, r);
  moveToReserved: InventoryTx['moveToReserved'] = (o, q, now) => reserve.moveToReserved(this.db, o, q, now);
  claimSpecificUnits: InventoryTx['claimSpecificUnits'] = (o, r, s) => reserve.claimSpecificUnits(this.db, o, r, s);
  claimAnyUnits: InventoryTx['claimAnyUnits'] = (o, r, q) => reserve.claimAnyUnits(this.db, o, r, q);
  lockReservation: InventoryTx['lockReservation'] = (id) => release.lockReservation(this.db, id);
  claimExpired: InventoryTx['claimExpired'] = (f) => release.claimExpired(this.db, f);
  releaseReservations: InventoryTx['releaseReservations'] = (ids, s, now) =>
    release.releaseReservations(this.db, ids, s, now);
}
