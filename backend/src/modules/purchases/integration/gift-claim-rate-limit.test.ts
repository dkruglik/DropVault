import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { send } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('claimrate'); }, 60_000);
afterAll(() => env.close());

const claim = (session: PurchasesEnv['ben']) => send(env.app, session, 'POST', `/api/gifts/claim/${'A'.repeat(43)}`);

describe('POST /api/gifts/claim/:token rate limit: 20 per minute per session', () => {
  it('answers 429 to the 21st claim of one session while another session is unaffected', async () => {
    for (let i = 0; i < 20; i += 1) expect((await claim(env.ben)).statusCode).toBe(404);
    const limited = await claim(env.ben);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect((await claim(env.buyer)).statusCode).toBe(404);
  });
});
