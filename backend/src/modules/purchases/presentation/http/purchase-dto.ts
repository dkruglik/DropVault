import type { Purchase, Receipt } from '@dropvault/shared';
import { receiptQrPayload } from '../../domain/receipt-id.js';
import type { PurchaseRecord, ReceiptRecord } from '../../application/ports.js';

export function purchaseDto(p: PurchaseRecord): Purchase {
  return {
    orderId: p.orderId, offerId: p.offerId, offerTitle: p.offerTitle, gameName: p.gameName, quantity: p.quantity,
    serials: [...p.serials], amountMinor: p.amountMinor, currency: p.currency, status: p.status,
    refundReason: p.refundReason, receiptId: p.receiptId, createdAt: p.createdAt.toISOString(),
    confirmedAt: p.confirmedAt?.toISOString() ?? null, buyerHandle: p.buyerHandle,
    beneficiaryHandle: p.beneficiaryHandle, direction: p.direction, giftClaim: p.giftClaim,
  };
}

export function receiptDto(r: ReceiptRecord): Receipt {
  return { id: r.id, qrPayload: receiptQrPayload(r.id), issuedAt: r.issuedAt.toISOString(), purchase: purchaseDto(r.purchase) };
}
