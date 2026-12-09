import { randomBytes } from 'node:crypto';
import { RECEIPT_ID_PATTERN, RECEIPT_QR_PREFIX } from '@dropvault/shared';

/** D33: 128 random bits as base64url (22 characters); the primary key of `receipts`. */
export function newReceiptId(): string {
  return randomBytes(16).toString('base64url');
}

export function isReceiptId(value: string): boolean {
  return RECEIPT_ID_PATTERN.test(value);
}

/** The text the receipt's QR code encodes. */
export function receiptQrPayload(receiptId: string): string {
  return `${RECEIPT_QR_PREFIX}${receiptId}`;
}
