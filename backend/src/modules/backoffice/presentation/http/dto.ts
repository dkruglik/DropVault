import type { AdminDrop, AdminOrder, AdminOrderDetail } from '@dropvault/shared';
import type { DropView } from '../../application/drops.services.js';
import type { OrderDetail } from '../../application/orders.services.js';
import type { OrderRecord } from '../../application/ports.js';

export function dropDto(d: DropView): AdminDrop {
  return {
    id: d.id, gameId: d.gameId, gameName: d.gameName, title: d.title, category: d.category as AdminDrop['category'],
    stockType: d.stockType, priceMinor: d.priceMinor, currency: d.currency, totalUnits: d.totalUnits,
    perPlayerLimit: d.perPlayerLimit, opensAt: d.opensAt.toISOString(), endsAt: d.endsAt.toISOString(),
    paused: d.pausedAt !== null, state: d.state, available: d.available, reserved: d.reserved, sold: d.sold,
  };
}

export function orderDto(o: OrderRecord): AdminOrder {
  return {
    id: o.id, offerId: o.offerId, offerTitle: o.offerTitle, buyerHandle: o.buyerHandle, beneficiaryHandle: o.beneficiaryHandle,
    quantity: o.quantity, serials: [...o.serials], amountMinor: o.amountMinor, currency: o.currency, status: o.status,
    paymentStatus: o.paymentStatus, refundReason: o.refundReason, refundAttempts: o.refundAttempts,
    createdAt: o.createdAt.toISOString(), paidAt: o.paidAt?.toISOString() ?? null,
    confirmedAt: o.confirmedAt?.toISOString() ?? null, refundedAt: o.refundedAt?.toISOString() ?? null,
  };
}

export function orderDetailDto(o: OrderDetail): AdminOrderDetail {
  return {
    ...orderDto(o),
    deliveries: o.deliveries.map((d) => ({ providerEventId: d.providerEventId, receivedAt: d.receivedAt.toISOString(), outcome: d.outcome })),
  };
}
