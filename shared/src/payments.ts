import { z } from 'zod';

export const ORDER_STATUSES = ['pending_payment', 'confirmed', 'failed', 'refund_pending', 'refunded', 'refund_failed'] as const;
export const REFUND_REASONS = ['late_sold_out', 'late_ended', 'late_limit', 'admin'] as const;
/**
 * What the player sees (D39): `pending_payment` plus the hold's state gives `pending`, `expired` or
 * `cancelled`; every other order status is shown as it is.
 */
export const ORDER_DISPLAY_STATUSES = [
  'pending', 'expired', 'cancelled', 'confirmed', 'failed', 'refund_pending', 'refunded', 'refund_failed',
] as const;

export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export const RefundReasonSchema = z.enum(REFUND_REASONS);
export const OrderDisplayStatusSchema = z.enum(ORDER_DISPLAY_STATUSES);

export const OrderIdParamsSchema = z.object({ id: z.uuid() }).strict();

/** POST /api/reservations/:id/checkout (F4): `redirectUrl` is the provider's pay page. */
export const CheckoutResponseSchema = z
  .object({ orderId: z.uuid(), redirectUrl: z.string().min(1) })
  .strict();

/**
 * GET /api/orders/:id: the checkout result page polls this until `status` leaves `pending`.
 * Only the signed webhook changes it (never the return URL). `refundReason` is set once a refund
 * starts; `serials` are the units the player owns (numbered drops only).
 */
export const OrderSchema = z
  .object({
    id: z.uuid(),
    offerId: z.uuid(),
    quantity: z.number().int().min(1),
    amountMinor: z.number().int().min(1),
    currency: z.string().length(3),
    status: OrderStatusSchema,
    displayStatus: OrderDisplayStatusSchema,
    refundReason: RefundReasonSchema.nullable(),
    serials: z.array(z.number().int()),
    receiptId: z.string().nullable(),
    createdAt: z.iso.datetime(),
    paidAt: z.iso.datetime().nullable(),
  })
  .strict();

export const OrderResponseSchema = z.object({ order: OrderSchema, serverNow: z.iso.datetime() }).strict();

export type OrderStatus = z.infer<typeof OrderStatusSchema>;
export type RefundReason = z.infer<typeof RefundReasonSchema>;
export type OrderDisplayStatus = z.infer<typeof OrderDisplayStatusSchema>;
export type CheckoutResponse = z.infer<typeof CheckoutResponseSchema>;
export type Order = z.infer<typeof OrderSchema>;
export type OrderResponse = z.infer<typeof OrderResponseSchema>;
