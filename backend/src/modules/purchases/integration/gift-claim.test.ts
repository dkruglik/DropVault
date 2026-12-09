import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ClaimGiftResponseSchema, MyPurchasesResponseSchema } from '@dropvault/shared';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get, logIn, send } from '../../../../tests/helpers/inventory-http.js';
import { T_OPEN } from '../../../../tests/helpers/inventory.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

const logLines: string[] = [];
const logStream = new Writable({ write: (chunk: Buffer, _enc, done) => { logLines.push(chunk.toString()); done(); } });

let env: PurchasesEnv;
let offerId: string;
beforeAll(async () => {
  env = await purchasesEnv('claim', { logStream, logLevel: 'trace' });
  offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 100, perPlayerLimit: 50 });
}, 60_000);
beforeEach(() => env.clock.set(T_OPEN));
afterAll(() => env.close());

/** A confirmed gift whose email went out: its order id and the raw token from the mail. */
async function sentGift(): Promise<{ orderId: string; token: string }> {
  const { orderId } = await env.confirmed(offerId, { quantity: 1, gift: true });
  await env.tickOutbox();
  return { orderId, token: env.lastToken() };
}

const claim = (token: string, session = env.ben) => send(env.app, session, 'POST', `/api/gifts/claim/${token}`);

describe('POST /api/gifts/claim/:token (D32, REQ-26)', () => {
  it('claims once: the gift and its receipt are returned and logged nowhere with the token', async () => {
    const { orderId, token } = await sentGift();
    const res = await claim(token);
    expect(res.statusCode).toBe(200);
    const { purchase } = ClaimGiftResponseSchema.parse(res.json());
    const receipt = await env.prisma.receipt.findUniqueOrThrow({ where: { orderId } });
    expect(purchase).toMatchObject({ orderId, direction: 'received', giftClaim: 'claimed', receiptId: receipt.id });
    const mine = MyPurchasesResponseSchema.parse((await get(env.app, '/api/me/purchases', env.ben)).json());
    expect(mine.purchases.find((p) => p.orderId === orderId)?.giftClaim).toBe('claimed');
    const again = await claim(token);
    expect(again.statusCode).toBe(410);
    expect(again.json()).toMatchObject({ error: { code: 'ALREADY_CLAIMED' } });
    const extra = await send(env.app, env.ben, 'POST', `/api/gifts/claim/${token}/extra`);
    expect(extra.statusCode).toBe(404);
    expect(logLines.join('')).toContain('/api/gifts/claim/:token');
    expect(logLines.join('')).not.toContain(token);
  });

  it('answers 410 EXPIRED after 72 hours (FakeClock)', async () => {
    const { token } = await sentGift();
    env.clock.advance(72 * 3_600_000 + 1000);
    // The 12 h session is gone as well, so the recipient logs in again, as the claim page requires.
    const res = await claim(token, await logIn(env.app, `${env.fx.prefix}-ben`));
    expect(res.statusCode).toBe(410);
    expect(res.json()).toMatchObject({ error: { code: 'EXPIRED' } });
  });

  it('answers 410 REVOKED after an admin refund', async () => {
    const { orderId, token } = await sentGift();
    await env.refund(orderId);
    const res = await claim(token);
    expect(res.statusCode).toBe(410);
    expect(res.json()).toMatchObject({ error: { code: 'REVOKED' } });
  });

});

describe('POST /api/gifts/claim/:token, who may claim and how (D32)', () => {
  it('answers 404 to another logged-in player and does not consume the token', async () => {
    const { orderId, token } = await sentGift();
    expect((await claim(token, env.buyer)).statusCode).toBe(404);
    expect((await claim(token, env.stranger)).statusCode).toBe(404);
    expect((await claim(token)).statusCode).toBe(200);
    expect((await env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId } })).claimedAt).not.toBeNull();
  });

  it('never consumes on GET and answers 404 for an unknown or malformed token', async () => {
    const { token } = await sentGift();
    expect((await get(env.app, `/api/gifts/claim/${token}`, env.ben)).statusCode).toBe(404);
    expect((await claim('A'.repeat(43))).statusCode).toBe(404);
    expect((await claim('short')).statusCode).toBe(404);
    expect((await claim(token)).statusCode).toBe(200);
  });

  it('needs a session (401) and the CSRF token (403)', async () => {
    const { token } = await sentGift();
    const anon = await env.app.inject({ method: 'POST', url: `/api/gifts/claim/${token}`, headers: { origin: 'http://localhost:5173' } });
    expect([401, 403]).toContain(anon.statusCode);
    const noCsrf = await env.app.inject({
      method: 'POST', url: `/api/gifts/claim/${token}`, headers: { cookie: env.ben.jar.header(), origin: 'http://localhost:5173' },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect((await claim(token)).statusCode).toBe(200);
  });

});

describe('POST /api/gifts/claim/:token, races, expiry boundary and logs', () => {
  it('races a refund: the claim either succeeds before the refund or gets REVOKED, never both', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { orderId, token } = await sentGift();
      const [res] = await Promise.all([claim(token), env.refund(orderId)]);
      const row = await env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId } });
      expect(row.revokedAt).not.toBeNull();
      if (res.statusCode === 200) expect(row.claimedAt).not.toBeNull();
      else {
        expect(res.statusCode).toBe(410);
        expect(res.json()).toMatchObject({ error: { code: 'REVOKED' } });
        expect(row.claimedAt).toBeNull();
      }
    }
  });

  it('answers 410 EXPIRED at exactly expires_at and 200 one millisecond before (the claim needs expires_at > now)', async () => {
    const late = await sentGift();
    const early = await sentGift();
    const expiry = async (orderId: string): Promise<Date> => (await env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId } })).expiresAt ?? new Date(0);
    env.clock.set(new Date((await expiry(early.orderId)).getTime() - 1));
    expect((await claim(early.token, await logIn(env.app, `${env.fx.prefix}-ben`))).statusCode).toBe(200);
    env.clock.set(await expiry(late.orderId));
    const res = await claim(late.token, await logIn(env.app, `${env.fx.prefix}-ben`));
    expect(res.statusCode).toBe(410);
    expect(res.json()).toMatchObject({ error: { code: 'EXPIRED' } });
  });

  it('keeps every token out of the log, including the 410 and the unmatched route', () => {
    expect(logLines.length).toBeGreaterThan(0);
    const text = logLines.join('');
    const tokens = env.email.sent.map((mail) => /\/claim\/([A-Za-z0-9_-]+)/.exec(mail.text)?.[1] ?? '');
    expect(tokens.length).toBeGreaterThan(5);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(text).not.toContain(token);
    }
  });
});
