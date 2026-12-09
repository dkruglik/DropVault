import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type {
  InventoryReader, OfferForReserve, ReservationRecord, StockCounters, UnitRecord,
} from '../application/ports.js';
import * as reserve from './sql-reserve.js';

export class PrismaInventoryReader implements InventoryReader {
  constructor(private readonly prisma: PrismaClient) {}

  findOffer(offerId: string): Promise<OfferForReserve | null> {
    return reserve.findOffer(this.prisma, offerId);
  }

  async findPlayerIdByHandle(handle: string): Promise<string | null> {
    const player = await this.prisma.player.findUnique({ where: { handle }, select: { id: true } });
    return player?.id ?? null;
  }

  async findReservation(reservationId: string): Promise<ReservationRecord | null> {
    const row = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      select: {
        id: true, offerId: true, buyerId: true, quantity: true, status: true, expiresAt: true,
        units: { select: { serial: true }, orderBy: { serial: 'asc' } },
      },
    });
    if (row === null) return null;
    return {
      id: row.id, offerId: row.offerId, buyerId: row.buyerId, quantity: row.quantity,
      status: row.status as ReservationRecord['status'], expiresAt: row.expiresAt,
      serials: row.units.map((u) => u.serial),
    };
  }

  async findStock(offerId: string): Promise<StockCounters | null> {
    const row = await this.prisma.offerStock.findUnique({ where: { offerId } });
    if (row === null) return null;
    return { total: row.totalUnits, available: row.available, reserved: row.reserved, sold: row.sold };
  }

  async findUnits(offerId: string, viewerId: string | null): Promise<UnitRecord[] | null> {
    const offer = await this.prisma.offer.findUnique({ where: { id: offerId }, select: { stockType: true } });
    if (offer?.stockType !== 'numbered') return null;
    const rows = await this.prisma.unit.findMany({
      where: { offerId },
      orderBy: { serial: 'asc' },
      select: { serial: true, status: true, reservation: { select: { buyerId: true, status: true } } },
    });
    return rows.map((u) => ({
      serial: u.serial,
      status: u.status as UnitRecord['status'],
      mine: viewerId !== null && u.status === 'reserved' && u.reservation?.status === 'active' && u.reservation.buyerId === viewerId,
    }));
  }
}
