import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import type { KpiSource, OrderFilter, OrderReader, OrderRecord, DeliveryRecord, RefundActions } from './ports.js';

export type OrderDetail = OrderRecord & { readonly deliveries: readonly DeliveryRecord[] };

export class ListOrdersService {
  constructor(private readonly orders: OrderReader, private readonly clock: Clock) {}

  async list(filter: OrderFilter, page: number, pageSize: number): Promise<{ orders: readonly OrderRecord[]; total: number; serverNow: Date }> {
    const { rows, total } = await this.orders.list(filter, pageSize, (page - 1) * pageSize);
    return { orders: rows, total, serverNow: this.clock.now() };
  }
}

export class GetOrderDetailService {
  constructor(private readonly orders: OrderReader) {}

  async get(id: string): Promise<OrderDetail> {
    const order = await this.orders.find(id);
    if (order === null) throw new NotFoundError();
    return order;
  }
}

/** F8 Refund and Retry refund: payments moves the order to `refund_pending`; the refund job does the rest (D43). */
export class OrderActionsService {
  constructor(private readonly refunds: RefundActions, private readonly detail: GetOrderDetailService) {}

  async refund(orderId: string, actorId: string): Promise<OrderDetail> {
    await this.refunds.refund(orderId, actorId);
    return this.detail.get(orderId);
  }

  async retryRefund(orderId: string, actorId: string): Promise<OrderDetail> {
    await this.refunds.retry(orderId, actorId);
    return this.detail.get(orderId);
  }
}

/** D22: the Drops page tile. */
export class KpiService {
  constructor(private readonly source: KpiSource) {}

  read(): Promise<{ paidUnfulfilled: number; refundFailed: number }> {
    return this.source.execute().then(({ paidUnfulfilled, refundFailed }) => ({ paidUnfulfilled, refundFailed }));
  }
}
