import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import type { OrderReader, OrderView } from './ports.js';

/** The checkout result page's read: only the buyer or the beneficiary sees an order (REQ-27). */
export class GetOrderService {
  constructor(
    private readonly reader: OrderReader,
    private readonly clock: Clock,
  ) {}

  async get(orderId: string, playerId: string): Promise<{ order: OrderView; serverNow: Date }> {
    const serverNow = this.clock.now();
    const order = await this.reader.findForPlayer(orderId, playerId, serverNow);
    if (order === null) throw new NotFoundError();
    return { order, serverNow };
  }
}
