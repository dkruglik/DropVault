import { z } from 'zod';
import { MAX_SERIAL } from './inventory.js';
import { DropStateSchema, OfferCategorySchema, STOCK_TYPES } from './catalog.js';
import { OrderStatusSchema, RefundReasonSchema } from './payments.js';

/** `ck_offers_total`: a drop holds 1 to 100000 units; a numbered one at most `MAX_SERIAL` (`ck_offers_numbered_total`). */
export const MAX_POOLED_TOTAL = 100_000;
export const MAX_PER_PLAYER_LIMIT = 100;
export const MAX_DROP_TITLE_LENGTH = 120;
export const MAX_DROP_PRICE_MINOR = 1_000_000_000;
export const MAX_ADMIN_PAGE_SIZE = 100;
export const DEFAULT_ADMIN_PAGE_SIZE = 20;
export const DELIVERY_OUTCOMES = [
  'applied', 'ignored_terminal', 'late_fulfilled', 'late_refunded', 'duplicate', 'unknown_order', 'amount_mismatch',
] as const;
export const PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'refunded'] as const;

const StockTypeSchema = z.enum(STOCK_TYPES);
export const DeliveryOutcomeSchema = z.enum(DELIVERY_OUTCOMES);
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);

const instant = z.iso.datetime({ offset: true });

/**
 * POST /api/admin/drops body (D28, F8): one offer is one drop. Mirrors the CHECKs of `offers`:
 * price > 0, limit >= 1, `ends_at > opens_at`, 1..100000 units and at most 1000 for a numbered drop.
 */
export const CreateDropRequestSchema = z
  .object({
    gameId: z.number().int().positive(),
    title: z.string().trim().min(1).max(MAX_DROP_TITLE_LENGTH),
    category: OfferCategorySchema,
    stockType: StockTypeSchema,
    totalUnits: z.number().int().min(1).max(MAX_POOLED_TOTAL),
    priceMinor: z.number().int().min(1).max(MAX_DROP_PRICE_MINOR),
    perPlayerLimit: z.number().int().min(1).max(MAX_PER_PLAYER_LIMIT),
    opensAt: instant,
    endsAt: instant,
  })
  .strict()
  .refine((v) => v.stockType === 'pooled' || v.totalUnits <= MAX_SERIAL, { path: ['totalUnits'] })
  .refine((v) => Date.parse(v.endsAt) > Date.parse(v.opensAt), { path: ['endsAt'] });

export const DropIdParamsSchema = z.object({ id: z.uuid() }).strict();
export const AdminOrderIdParamsSchema = z.object({ id: z.uuid() }).strict();

/** page <= 1000 and pageSize <= 100 keep the offset below 100000 rows. */
export const MAX_ADMIN_PAGE = 1000;
const page = z.coerce.number().int().min(1).max(MAX_ADMIN_PAGE).default(1);
const pageSize = z.coerce.number().int().min(1).max(MAX_ADMIN_PAGE_SIZE).default(DEFAULT_ADMIN_PAGE_SIZE);

export const AdminDropsQuerySchema = z.object({ page, pageSize }).strict();

/** GET /api/admin/orders: filter by offer and/or status (`status=refund_failed` lists the orders to retry). */
export const AdminOrdersQuerySchema = z
  .object({
    offerId: z.uuid().optional(),
    status: OrderStatusSchema.optional(),
    page,
    pageSize,
  })
  .strict();

/** A drop with its counters at read time; the list is polled, so the response is `no-store`. */
export const AdminDropSchema = z
  .object({
    id: z.uuid(),
    gameId: z.number().int(),
    gameName: z.string(),
    title: z.string(),
    category: OfferCategorySchema,
    stockType: StockTypeSchema,
    priceMinor: z.number().int(),
    currency: z.string().length(3),
    totalUnits: z.number().int(),
    perPlayerLimit: z.number().int(),
    opensAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    paused: z.boolean(),
    state: DropStateSchema,
    available: z.number().int(),
    reserved: z.number().int(),
    sold: z.number().int(),
  })
  .strict();

export const AdminDropResponseSchema = z.object({ drop: AdminDropSchema }).strict();

export const AdminDropsResponseSchema = z
  .object({
    drops: z.array(AdminDropSchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    serverNow: z.iso.datetime(),
  })
  .strict();

/** POST /api/admin/drops/:id/pause and /resume. */
export const PauseResponseSchema = z
  .object({ id: z.uuid(), paused: z.boolean(), pausedAt: z.iso.datetime().nullable() })
  .strict();

export const AdminOrderSchema = z
  .object({
    id: z.uuid(),
    offerId: z.uuid(),
    offerTitle: z.string(),
    buyerHandle: z.string(),
    beneficiaryHandle: z.string(),
    quantity: z.number().int().min(1),
    serials: z.array(z.number().int()),
    amountMinor: z.number().int(),
    currency: z.string().length(3),
    status: OrderStatusSchema,
    paymentStatus: PaymentStatusSchema,
    refundReason: RefundReasonSchema.nullable(),
    refundAttempts: z.number().int(),
    createdAt: z.iso.datetime(),
    paidAt: z.iso.datetime().nullable(),
    confirmedAt: z.iso.datetime().nullable(),
    refundedAt: z.iso.datetime().nullable(),
  })
  .strict();

/** One signature-valid webhook delivery (D42); three duplicates are three rows. */
export const WebhookDeliverySchema = z
  .object({ providerEventId: z.string(), receivedAt: z.iso.datetime(), outcome: z.string() })
  .strict();

export const AdminOrderDetailSchema = AdminOrderSchema.extend({ deliveries: z.array(WebhookDeliverySchema) }).strict();

export const AdminOrdersResponseSchema = z
  .object({
    orders: z.array(AdminOrderSchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    serverNow: z.iso.datetime(),
  })
  .strict();

/** GET /api/admin/orders/:id and the answer of refund / refund-retry (the order after the action). */
export const AdminOrderResponseSchema = z.object({ order: AdminOrderDetailSchema }).strict();

/** GET /api/admin/kpi (D22). */
export const KpiResponseSchema = z
  .object({ paidUnfulfilled: z.number().int().min(0), refundFailed: z.number().int().min(0) })
  .strict();

export type CreateDropRequest = z.infer<typeof CreateDropRequestSchema>;
export type AdminDrop = z.infer<typeof AdminDropSchema>;
export type AdminDropResponse = z.infer<typeof AdminDropResponseSchema>;
export type AdminDropsResponse = z.infer<typeof AdminDropsResponseSchema>;
export type PauseResponse = z.infer<typeof PauseResponseSchema>;
export type AdminOrder = z.infer<typeof AdminOrderSchema>;
export type WebhookDeliveryDto = z.infer<typeof WebhookDeliverySchema>;
export type AdminOrderDetail = z.infer<typeof AdminOrderDetailSchema>;
export type AdminOrdersResponse = z.infer<typeof AdminOrdersResponseSchema>;
export type AdminOrderResponse = z.infer<typeof AdminOrderResponseSchema>;
export type KpiResponse = z.infer<typeof KpiResponseSchema>;
export type DeliveryOutcome = z.infer<typeof DeliveryOutcomeSchema>;
