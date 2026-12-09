import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MyPurchasesResponseSchema, ReceiptResponseSchema, RECEIPT_QR_PREFIX } from '@dropvault/shared';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get, type Session } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
let stranger: Session;
let orderId: string;
let receiptId: string;

beforeAll(async () => {
  env = await purchasesEnv('isolation');
  stranger = env.stranger;
  const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 5 });
  orderId = (await env.confirmed(offerId, { quantity: 1, gift: true })).orderId;
  receiptId = (await env.prisma.receipt.findUniqueOrThrow({ where: { orderId } })).id;
}, 60_000);
afterAll(() => env.close());

describe('REQ-27 a player never reads another player\'s purchases, orders or receipts', () => {
  it('answers 404 to a stranger for the order and the receipt, and lists nothing', async () => {
    expect((await get(env.app, `/api/orders/${orderId}`, stranger)).statusCode).toBe(404);
    expect((await get(env.app, `/api/receipts/${receiptId}`, stranger)).statusCode).toBe(404);
    const mine = MyPurchasesResponseSchema.parse((await get(env.app, '/api/me/purchases', stranger)).json());
    expect(mine.purchases).toEqual([]);
  });

  it('answers the same 404 body for an unknown receipt id as for another player\'s', async () => {
    const other = await get(env.app, `/api/receipts/${receiptId}`, stranger);
    const unknown = await get(env.app, `/api/receipts/${'A'.repeat(22)}`, stranger);
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual(other.json());
  });

  it('lets the buyer, the beneficiary and an admin read the receipt, with the QR payload', async () => {
    for (const session of [env.buyer, env.ben, env.admin]) {
      const res = await get(env.app, `/api/receipts/${receiptId}`, session);
      expect(res.statusCode).toBe(200);
      const { receipt } = ReceiptResponseSchema.parse(res.json());
      expect(receipt).toMatchObject({ id: receiptId, qrPayload: `${RECEIPT_QR_PREFIX}${receiptId}` });
      expect(receipt.purchase.orderId).toBe(orderId);
    }
    expect((await get(env.app, `/api/orders/${orderId}`, env.ben)).statusCode).toBe(200);
  });

  it('does not let an admin read the order or the list of someone else (only receipts)', async () => {
    expect((await get(env.app, `/api/orders/${orderId}`, env.admin)).statusCode).toBe(404);
    expect(MyPurchasesResponseSchema.parse((await get(env.app, '/api/me/purchases', env.admin)).json()).purchases).toEqual([]);
  });

  it('requires a session and a well-formed receipt id', async () => {
    expect((await get(env.app, `/api/receipts/${receiptId}`)).statusCode).toBe(401);
    expect((await get(env.app, '/api/receipts/not-an-id', env.buyer)).statusCode).toBe(400);
  });
});

