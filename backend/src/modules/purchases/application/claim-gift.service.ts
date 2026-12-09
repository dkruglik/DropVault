import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { classifyClaimFailure, hashGiftToken } from '../domain/gift-token.js';
import { GiftGoneError } from './errors.js';
import type { GiftClaimStore, PurchaseReader, PurchaseRecord } from './ports.js';

/**
 * F7 step 4: claim by one atomic UPDATE (never by GET, mail scanners prefetch). Zero rows: re-read
 * once to return the precise 410 code, or 404 for another player's or an unknown token.
 */
export class ClaimGiftService {
  constructor(
    private readonly claims: GiftClaimStore,
    private readonly purchases: PurchaseReader,
    private readonly clock: Clock,
  ) {}

  async claim(token: string, playerId: string): Promise<PurchaseRecord> {
    const hash = hashGiftToken(token);
    const orderId = await this.claims.tryClaim(hash, playerId, this.clock.now());
    if (orderId === null) {
      const failure = classifyClaimFailure(await this.claims.findState(hash), playerId);
      if (failure === 'NOT_FOUND') throw new NotFoundError();
      throw new GiftGoneError(failure);
    }
    const purchase = await this.purchases.findByOrder(orderId, playerId);
    if (purchase === null) throw new NotFoundError();
    return purchase;
  }
}
