import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError, ValidationError } from '../../../shared/errors/index.js';
import { exceedsLimit } from '../domain/limit.js';
import { windowRejection, type WindowRejection } from '../domain/window.js';
import {
  DropEndedError, DropNotOpenError, DropPausedError, LimitExceededError, RecipientNotFoundError,
  SerialTakenError, SoldOutError,
} from './errors.js';
import type { InventoryReader, InventoryTx, InventoryUnitOfWork, OfferForReserve } from './ports.js';
import type { ReleaseExpiredService } from './release-expired.service.js';

export interface ReserveInput {
  readonly buyerId: string;
  readonly offerId: string;
  readonly quantity: number;
  /** Specific serials of a numbered drop; absent means "any available". */
  readonly serials?: readonly number[];
  /** A gift: the recipient's quota is used (D26). */
  readonly recipientHandle?: string;
}

export interface ReserveResult {
  readonly reservationId: string;
  readonly expiresAt: Date;
  readonly serverNow: Date;
  readonly serials?: readonly number[];
}

const MS_PER_MINUTE = 60_000;

function rejectionError(reason: WindowRejection): Error {
  if (reason === 'ENDED') return new DropEndedError();
  return reason === 'NOT_OPEN' ? new DropNotOpenError() : new DropPausedError();
}

/** F1. Steps 1-2 and 2a write nothing the reservation depends on; steps 3-7 are one transaction. */
export class ReserveService {
  constructor(
    private readonly reader: InventoryReader,
    private readonly uow: InventoryUnitOfWork,
    private readonly expiry: ReleaseExpiredService,
    private readonly clock: Clock,
    private readonly holdMinutes: number,
  ) {}

  async reserve(input: ReserveInput): Promise<ReserveResult> {
    const offer = await this.reader.findOffer(input.offerId);
    if (offer === null) throw new NotFoundError();
    this.checkRequest(offer, input);
    const rejection = windowRejection(this.clock.now(), offer);
    if (rejection !== null) throw rejectionError(rejection);
    const beneficiaryId = await this.beneficiary(input);
    await this.expiry.forOfferAll(offer.id);
    return this.uow.transaction((tx) => this.inTransaction(tx, offer, input, beneficiaryId));
  }

  private checkRequest(offer: OfferForReserve, input: ReserveInput): void {
    const { serials } = input;
    if (serials === undefined) return;
    const invalid = offer.stockType === 'pooled' || serials.some((s) => s > offer.totalUnits);
    if (invalid) throw new ValidationError(['serials']);
  }

  private async beneficiary(input: ReserveInput): Promise<string> {
    if (input.recipientHandle === undefined) return input.buyerId;
    const id = await this.reader.findPlayerIdByHandle(input.recipientHandle);
    if (id === null) throw new RecipientNotFoundError();
    return id;
  }

  private async inTransaction(
    tx: InventoryTx, offer: OfferForReserve, input: ReserveInput, beneficiaryId: string,
  ): Promise<ReserveResult> {
    await tx.lockQuota(beneficiaryId, offer.id);
    // Read after the quota lock: waiting for it can take long, and the hold must run from now.
    const now = this.clock.now();
    const rejection = windowRejection(now, offer);
    if (rejection !== null) throw rejectionError(rejection);
    const used = await tx.countUsed(beneficiaryId, offer.id, now);
    if (exceedsLimit(used, input.quantity, offer.perPlayerLimit)) throw new LimitExceededError();
    const expiresAt = new Date(now.getTime() + this.holdMinutes * MS_PER_MINUTE);
    const reservationId = await tx.insertReservation({
      offerId: offer.id, buyerId: input.buyerId, beneficiaryId, quantity: input.quantity, expiresAt,
    });
    const serials = offer.stockType === 'numbered' ? await this.claimUnits(tx, reservationId, offer, input) : undefined;
    if (!(await tx.moveToReserved(offer.id, input.quantity, now))) throw await this.diagnose(tx, offer.id, now);
    return { reservationId, expiresAt, serverNow: now, ...(serials === undefined ? {} : { serials }) };
  }

  private async claimUnits(
    tx: InventoryTx, reservationId: string, offer: OfferForReserve, input: ReserveInput,
  ): Promise<number[]> {
    if (input.serials !== undefined) {
      const taken = await tx.claimSpecificUnits(offer.id, reservationId, input.serials);
      if (taken.length > 0) throw new SerialTakenError(taken);
      return [...input.serials].sort((a, b) => a - b);
    }
    const claimed = await tx.claimAnyUnits(offer.id, reservationId, input.quantity);
    if (claimed.length < input.quantity) throw new SoldOutError();
    return claimed;
  }

  /** The counter UPDATE matched no row: report the precise reason (window first, else stock). */
  private async diagnose(tx: InventoryTx, offerId: string, now: Date): Promise<Error> {
    const offer = await tx.findOffer(offerId);
    const rejection = offer === null ? null : windowRejection(now, offer);
    return rejection === null ? new SoldOutError() : rejectionError(rejection);
  }
}
