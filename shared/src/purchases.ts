import { z } from 'zod';
import { OrderStatusSchema, RefundReasonSchema } from './payments.js';

/** A receipt id is 16 random bytes in base64url: 22 characters (D33). */
export const RECEIPT_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
/** A gift claim token is 32 random bytes in base64url: 43 characters (D32). */
export const GIFT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const RECEIPT_QR_PREFIX = 'dropvault:receipt:';
export const MAX_PURCHASES_PAGE_SIZE = 100;
export const DEFAULT_PURCHASES_PAGE_SIZE = 50;

export const GIFT_CLAIM_STATES = ['unclaimed', 'claimed', 'revoked'] as const;
/** `own`: bought for oneself; `sent` / `received`: a gift seen by its buyer / beneficiary; `other`: an admin reading someone else's. */
export const PURCHASE_DIRECTIONS = ['own', 'sent', 'received', 'other'] as const;
/** 410 codes of POST /api/gifts/claim/:token. */
export const GIFT_CLAIM_ERROR_CODES = ['ALREADY_CLAIMED', 'EXPIRED', 'REVOKED'] as const;

export const GiftClaimStateSchema = z.enum(GIFT_CLAIM_STATES);
export const PurchaseDirectionSchema = z.enum(PURCHASE_DIRECTIONS);
export const ReceiptIdParamsSchema = z.object({ id: z.string().regex(RECEIPT_ID_PATTERN) }).strict();
export const GiftTokenParamsSchema = z.object({ token: z.string().regex(GIFT_TOKEN_PATTERN) }).strict();

/** GET /api/me/purchases query. */
export const PurchasesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PURCHASES_PAGE_SIZE).default(DEFAULT_PURCHASES_PAGE_SIZE),
  })
  .strict();

/**
 * One purchase of the logged-in player: bought for themself, a gift they sent, or a gift they
 * received ("Gift from <buyerHandle> - unclaimed/claimed"). `refundReason` is set once a refund
 * starts; `serials` are the units actually sold (numbered drops only).
 */
export const PurchaseSchema = z
  .object({
    orderId: z.uuid(),
    offerId: z.uuid(),
    offerTitle: z.string(),
    gameName: z.string(),
    quantity: z.number().int().min(1),
    serials: z.array(z.number().int()),
    amountMinor: z.number().int().min(1),
    currency: z.string().length(3),
    status: OrderStatusSchema,
    refundReason: RefundReasonSchema.nullable(),
    receiptId: z.string().regex(RECEIPT_ID_PATTERN).nullable(),
    createdAt: z.iso.datetime(),
    confirmedAt: z.iso.datetime().nullable(),
    buyerHandle: z.string(),
    beneficiaryHandle: z.string(),
    direction: PurchaseDirectionSchema,
    giftClaim: GiftClaimStateSchema.nullable(),
  })
  .strict();

export const MyPurchasesResponseSchema = z
  .object({
    purchases: z.array(PurchaseSchema),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    hasMore: z.boolean(),
  })
  .strict();

/** GET /api/receipts/:id; `qrPayload` is what the QR code encodes (`dropvault:receipt:<id>`). A refunded order's receipt stays readable but `purchase.status` shows it. */
export const ReceiptSchema = z
  .object({
    id: z.string().regex(RECEIPT_ID_PATTERN),
    qrPayload: z.string(),
    issuedAt: z.iso.datetime(),
    purchase: PurchaseSchema,
  })
  .strict();
export const ReceiptResponseSchema = z.object({ receipt: ReceiptSchema }).strict();

/** POST /api/gifts/claim/:token (no body): the gift now in the recipient's purchases, with its receipt id. */
export const ClaimGiftResponseSchema = z.object({ purchase: PurchaseSchema }).strict();

export type GiftClaimState = z.infer<typeof GiftClaimStateSchema>;
export type PurchaseDirection = z.infer<typeof PurchaseDirectionSchema>;
export type Purchase = z.infer<typeof PurchaseSchema>;
export type MyPurchasesResponse = z.infer<typeof MyPurchasesResponseSchema>;
export type Receipt = z.infer<typeof ReceiptSchema>;
export type ReceiptResponse = z.infer<typeof ReceiptResponseSchema>;
export type ClaimGiftResponse = z.infer<typeof ClaimGiftResponseSchema>;
