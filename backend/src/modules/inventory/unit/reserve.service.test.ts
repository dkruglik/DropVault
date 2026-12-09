import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../../shared/clock/index.js';
import type {
  InventoryReader, InventoryTx, InventoryUnitOfWork, OfferForReserve,
} from '../application/ports.js';
import { ReleaseExpiredService } from '../application/release-expired.service.js';
import { ReserveService } from '../application/reserve.service.js';

const NOW = new Date('2026-12-09T12:05:00Z');
const OFFER_ID = '3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11';

const baseOffer: OfferForReserve = {
  id: OFFER_ID, stockType: 'pooled', totalUnits: 10, perPlayerLimit: 2,
  opensAt: new Date('2026-12-09T12:00:00Z'), endsAt: new Date('2026-12-09T13:00:00Z'), paused: false,
};

interface Setup {
  readonly service: ReserveService;
  readonly tx: { [K in keyof InventoryTx]: ReturnType<typeof vi.fn> };
  readonly reader: { [K in keyof InventoryReader]: ReturnType<typeof vi.fn> };
  readonly transaction: ReturnType<typeof vi.fn>;
}

function setup(offer: OfferForReserve | null = baseOffer): Setup {
  const tx = {
    findOffer: vi.fn().mockResolvedValue(offer),
    lockQuota: vi.fn().mockResolvedValue(undefined),
    countUsed: vi.fn().mockResolvedValue(0),
    insertReservation: vi.fn().mockResolvedValue('res-1'),
    moveToReserved: vi.fn().mockResolvedValue(true),
    claimSpecificUnits: vi.fn().mockResolvedValue([]),
    claimAnyUnits: vi.fn().mockResolvedValue([4]),
    lockReservation: vi.fn(),
    claimExpired: vi.fn().mockResolvedValue([]),
    releaseReservations: vi.fn(),
  };
  const reader = {
    findOffer: vi.fn().mockResolvedValue(offer),
    findPlayerIdByHandle: vi.fn().mockResolvedValue('recipient-id'),
    findReservation: vi.fn(), findStock: vi.fn(), findUnits: vi.fn(),
  };
  const transaction = vi.fn((work: (t: InventoryTx) => Promise<unknown>) => work(tx as unknown as InventoryTx));
  const uow = { transaction } as unknown as InventoryUnitOfWork;
  const clock = new FakeClock(NOW);
  const service = new ReserveService(
    reader as unknown as InventoryReader, uow, new ReleaseExpiredService(uow, clock), clock, 7,
  );
  return { service, tx, reader, transaction };
}

const input = { buyerId: 'buyer', offerId: OFFER_ID, quantity: 1 };

describe('ReserveService', () => {
  it('holds the units for HOLD_MINUTES from the injected clock', async () => {
    const { service } = setup();
    const result = await service.reserve(input);
    expect(result.expiresAt).toEqual(new Date('2026-12-09T12:12:00Z'));
    expect(result.serverNow).toEqual(NOW);
  });

  it.each([
    ['NOT_OPEN', { opensAt: new Date('2026-12-09T12:10:00Z') }],
    ['ENDED', { endsAt: new Date('2026-12-09T12:05:00Z') }],
    ['PAUSED', { paused: true }],
  ])('rejects %s before any write', async (code, over) => {
    const { service, tx, transaction } = setup({ ...baseOffer, ...over });
    await expect(service.reserve(input)).rejects.toMatchObject({ code, statusCode: 422 });
    expect(transaction).not.toHaveBeenCalled();
    expect(tx.moveToReserved).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown offer and RECIPIENT_NOT_FOUND for an unknown handle', async () => {
    await expect(setup(null).service.reserve(input)).rejects.toMatchObject({ statusCode: 404 });
    const s = setup();
    s.reader.findPlayerIdByHandle.mockResolvedValue(null);
    await expect(s.service.reserve({ ...input, recipientHandle: 'nobody' })).rejects.toMatchObject({ code: 'RECIPIENT_NOT_FOUND' });
  });

  it('uses the gift recipient as the beneficiary for the quota (D26)', async () => {
    const s = setup();
    await s.service.reserve({ ...input, recipientHandle: 'friend' });
    expect(s.tx.lockQuota).toHaveBeenCalledWith('recipient-id', OFFER_ID);
    expect(s.tx.countUsed).toHaveBeenCalledWith('recipient-id', OFFER_ID, NOW);
    expect(s.tx.insertReservation).toHaveBeenCalledWith(expect.objectContaining({ buyerId: 'buyer', beneficiaryId: 'recipient-id' }));
  });

  it('answers LIMIT_EXCEEDED when used + quantity passes the limit, without touching stock', async () => {
    const s = setup();
    s.tx.countUsed.mockResolvedValue(2);
    await expect(s.service.reserve(input)).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED', statusCode: 409 });
    expect(s.tx.moveToReserved).not.toHaveBeenCalled();
    s.tx.countUsed.mockResolvedValue(1);
    await expect(s.service.reserve(input)).resolves.toBeDefined();
  });

  it('answers SOLD_OUT when the counter update matches nothing and the window is still open', async () => {
    const s = setup();
    s.tx.moveToReserved.mockResolvedValue(false);
    await expect(s.service.reserve(input)).rejects.toMatchObject({ code: 'SOLD_OUT' });
  });

  it('reports the window reason when the drop closes between the read and the update', async () => {
    const s = setup();
    s.tx.moveToReserved.mockResolvedValue(false);
    s.tx.findOffer.mockResolvedValue({ ...baseOffer, paused: true });
    await expect(s.service.reserve(input)).rejects.toMatchObject({ code: 'PAUSED' });
  });

});

describe('ReserveService stock types', () => {
  it('rejects serials on a pooled drop and serials beyond the total', async () => {
    await expect(setup().service.reserve({ ...input, serials: [1] })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const numbered = setup({ ...baseOffer, stockType: 'numbered' });
    await expect(numbered.service.reserve({ ...input, serials: [11] })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('lists the taken serials in SERIAL_TAKEN and never moves the counters', async () => {
    const s = setup({ ...baseOffer, stockType: 'numbered', perPlayerLimit: 5 });
    s.tx.claimSpecificUnits.mockResolvedValue([3]);
    const err: unknown = await s.service.reserve({ ...input, quantity: 3, serials: [4, 3, 2] }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'SERIAL_TAKEN', fields: ['3'] });
    expect(s.tx.moveToReserved).not.toHaveBeenCalled();
  });

  it('returns the claimed serials for "any" and SOLD_OUT when fewer are free', async () => {
    const s = setup({ ...baseOffer, stockType: 'numbered' });
    await expect(s.service.reserve(input)).resolves.toMatchObject({ serials: [4] });
    s.tx.claimAnyUnits.mockResolvedValue([]);
    await expect(s.service.reserve(input)).rejects.toMatchObject({ code: 'SOLD_OUT' });
  });
});
