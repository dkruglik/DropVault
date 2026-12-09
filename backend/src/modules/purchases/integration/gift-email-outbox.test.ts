import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

const logLines: string[] = [];
const logStream = new Writable({ write: (chunk: Buffer, _enc, done) => { logLines.push(chunk.toString()); done(); } });
const sha = (token: string): string => createHash('sha256').update(token).digest('hex');
const tokenIn = (text: string): string => /\/claim\/([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? '';

let env: PurchasesEnv;
let offerId: string;
beforeAll(async () => {
  env = await purchasesEnv('outbox', { logStream, logLevel: 'trace' });
  offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 50, perPlayerLimit: 10 });
}, 60_000);
afterAll(() => env.close());

const claimOf = (orderId: string) => env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId } });
const giftOrder = async (): Promise<string> => (await env.confirmed(offerId, { quantity: 1, gift: true })).orderId;

describe('GiftEmailJob (F7)', () => {
  it('sends once through the EmailProvider after commit, stores only the hash and the 72 h expiry', async () => {
    const orderId = await giftOrder();
    const before = env.email.sent.length;
    expect(await env.tickOutbox()).toBe('ran');
    expect(env.email.sent).toHaveLength(before + 1);
    const token = tokenIn(env.email.sent.at(-1)?.text ?? '');
    const row = await claimOf(orderId);
    expect(row).toMatchObject({ emailStatus: 'sent', tokenHash: sha(token), emailAttempts: 0 });
    expect(row.expiresAt).toEqual(new Date(env.clock.now().getTime() + 72 * 3_600_000));
    expect(JSON.stringify(row)).not.toContain(token);
    await env.tickOutbox();
    expect(env.email.sent).toHaveLength(before + 1);
  });

  it('on failure backs off 2^attempts seconds, rotates the token per attempt and then sends', async () => {
    const orderId = await giftOrder();
    const attemptsBefore = env.email.attempts.length;
    env.email.failNext = 1;
    await env.tickOutbox();
    expect(await claimOf(orderId)).toMatchObject({ emailStatus: 'pending', emailAttempts: 1, nextAttemptAt: new Date(env.clock.now().getTime() + 2000) });
    await env.tickOutbox();
    expect(env.email.attempts).toHaveLength(attemptsBefore + 1);
    env.clock.advance(2000);
    await env.tickOutbox();
    expect(env.email.attempts).toHaveLength(attemptsBefore + 2);
    const [first, second] = env.email.attempts.slice(attemptsBefore).map((m) => tokenIn(m.text));
    expect(first).not.toBe(second);
    const row = await claimOf(orderId);
    expect(row).toMatchObject({ emailStatus: 'sent', emailAttempts: 1, tokenHash: sha(second ?? '') });
    expect(row.tokenHash).not.toBe(sha(first ?? ''));
  });

});

describe('GiftEmailJob (F7), expiry and revocation around the send', () => {
  it('stamps expires_at = the time of the send + 72 h (D32), not the time of the claim', async () => {
    const orderId = await giftOrder();
    const real = env.email.send.bind(env.email);
    const spy = vi.spyOn(env.email, 'send').mockImplementationOnce((m) => {
      env.clock.advance(10 * 60_000);
      return real(m);
    });
    const claimedAt = env.clock.now();
    await env.tickOutbox();
    spy.mockRestore();
    expect(env.clock.now().getTime() - claimedAt.getTime()).toBe(10 * 60_000);
    expect((await claimOf(orderId)).expiresAt).toEqual(new Date(env.clock.now().getTime() + 72 * 3_600_000));
  });

  it('skips a row refunded between the claim commit and its send, and logs it', async () => {
    const first = await giftOrder();
    const second = await giftOrder();
    const real = env.email.send.bind(env.email);
    const before = env.email.attempts.length;
    const spy = vi.spyOn(env.email, 'send').mockImplementationOnce(async (m) => {
      await env.refund(second);
      return real(m);
    });
    await env.tickOutbox();
    spy.mockRestore();
    expect(env.email.attempts).toHaveLength(before + 1);
    expect(await claimOf(first)).toMatchObject({ emailStatus: 'sent' });
    expect(await claimOf(second)).toMatchObject({ emailStatus: 'dead', revokedAt: expect.any(Date) });
    expect(logLines.join('')).toContain('gift email skipped');
  });
});

describe('GiftEmailJob (F7), dead and revoked rows', () => {
  it('goes dead after 8 failed attempts, clears the hash and stops sending', async () => {
    const orderId = await giftOrder();
    env.email.failNext = 100;
    const attemptsBefore = env.email.attempts.length;
    for (let i = 0; i < 9; i += 1) {
      await env.tickOutbox();
      env.clock.advance(300_000);
    }
    env.email.failNext = 0;
    expect(await claimOf(orderId)).toMatchObject({ emailStatus: 'dead', emailAttempts: 8, tokenHash: null, expiresAt: null, nextAttemptAt: null });
    expect(env.email.attempts.length - attemptsBefore).toBe(8);
  });

  it('does not send a gift whose order was refunded before the email went out (revoked)', async () => {
    const orderId = await giftOrder();
    await env.refund(orderId);
    const before = env.email.attempts.length;
    await env.tickOutbox();
    expect(env.email.attempts).toHaveLength(before);
    expect(await claimOf(orderId)).toMatchObject({ emailStatus: 'dead', tokenHash: null });
  });

  it('never put a claim token into a log line', () => {
    const tokens = env.email.attempts.map((m) => tokenIn(m.text)).filter((t) => t !== '');
    expect(tokens.length).toBeGreaterThan(3);
    const text = logLines.join('');
    expect(text.length).toBeGreaterThan(0);
    for (const token of tokens) expect(text).not.toContain(token);
  });
});
