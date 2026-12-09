import { describe, expect, it } from 'vitest';
import { isReceiptId, newReceiptId, receiptQrPayload } from '../domain/receipt-id.js';

describe('receipt id (D33, REQ-24)', () => {
  it('is 22 base64url characters from 16 random bytes', () => {
    const id = newReceiptId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Buffer.from(id, 'base64url')).toHaveLength(16);
    expect(isReceiptId(id)).toBe(true);
  });

  it('does not repeat', () => {
    expect(new Set(Array.from({ length: 500 }, newReceiptId)).size).toBe(500);
  });

  it('rejects other shapes', () => {
    expect(isReceiptId('short')).toBe(false);
    expect(isReceiptId(`${'A'.repeat(21)}=`)).toBe(false);
  });

  it('encodes as dropvault:receipt:<id> for the QR', () => {
    expect(receiptQrPayload('abc')).toBe('dropvault:receipt:abc');
  });
});
