import { z } from 'zod';

export const MAX_RESERVATION_QUANTITY = 10;
/** A numbered drop has at most 1000 serials (`ck_offers_numbered_total`). */
export const MAX_SERIAL = 1000;
export const MAX_HANDLE_LENGTH = 64;
export const RESERVATION_STATUSES = ['active', 'confirmed', 'expired', 'released'] as const;
export const UNIT_STATUSES = ['free', 'reserved', 'sold'] as const;

export const ReservationStatusSchema = z.enum(RESERVATION_STATUSES);
export const UnitStatusSchema = z.enum(UNIT_STATUSES);

const serial = z.number().int().min(1).max(MAX_SERIAL);

/**
 * POST /api/reservations body (F1). `serials` picks specific units of a numbered drop and must
 * match `quantity`; without it a numbered drop gives "any available". `recipientHandle` makes the
 * purchase a gift: the recipient's quota is used (D26). `.strict()`: no `expiresAt` or similar
 * field is accepted (REQ-12).
 */
export const ReserveRequestSchema = z
  .object({
    offerId: z.uuid(),
    quantity: z.number().int().min(1).max(MAX_RESERVATION_QUANTITY),
    serials: z.array(serial).min(1).max(MAX_RESERVATION_QUANTITY).optional(),
    recipientHandle: z.string().trim().min(1).max(MAX_HANDLE_LENGTH).optional(),
  })
  .strict()
  .refine((v) => v.serials === undefined || v.serials.length === v.quantity, { path: ['serials'] })
  .refine((v) => v.serials === undefined || new Set(v.serials).size === v.serials.length, { path: ['serials'] });

export const ReservationIdParamsSchema = z.object({ id: z.uuid() }).strict();

export const ReserveResponseSchema = z
  .object({
    reservationId: z.uuid(),
    expiresAt: z.iso.datetime(),
    serverNow: z.iso.datetime(),
    serials: z.array(serial).optional(),
  })
  .strict();

export const ReservationSchema = z
  .object({
    id: z.uuid(),
    offerId: z.uuid(),
    quantity: z.number().int().min(1).max(MAX_RESERVATION_QUANTITY),
    status: ReservationStatusSchema,
    expiresAt: z.iso.datetime(),
    serials: z.array(serial).optional(),
  })
  .strict();

export const ReservationResponseSchema = z
  .object({ reservation: ReservationSchema, serverNow: z.iso.datetime() })
  .strict();

export const StockResponseSchema = z
  .object({
    offerId: z.uuid(),
    total: z.number().int().min(0),
    available: z.number().int().min(0),
    reserved: z.number().int().min(0),
    sold: z.number().int().min(0),
    serverNow: z.iso.datetime(),
  })
  .strict();

export const UnitViewSchema = z
  .object({ serial, status: UnitStatusSchema, mine: z.boolean() })
  .strict();

export const UnitsResponseSchema = z
  .object({ offerId: z.uuid(), units: z.array(UnitViewSchema), serverNow: z.iso.datetime() })
  .strict();

export type ReserveRequest = z.infer<typeof ReserveRequestSchema>;
export type ReserveResponse = z.infer<typeof ReserveResponseSchema>;
export type ReservationStatus = z.infer<typeof ReservationStatusSchema>;
export type ReservationDto = z.infer<typeof ReservationSchema>;
export type ReservationResponse = z.infer<typeof ReservationResponseSchema>;
export type StockResponse = z.infer<typeof StockResponseSchema>;
export type UnitStatus = z.infer<typeof UnitStatusSchema>;
export type UnitView = z.infer<typeof UnitViewSchema>;
export type UnitsResponse = z.infer<typeof UnitsResponseSchema>;
