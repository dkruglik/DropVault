import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminDropResponseSchema } from '@dropvault/shared';
import { get, send } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('createdrop'); }, 60_000);
afterAll(() => env.close());

const MIN = 60_000;
let seq = 0;
const body = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  gameId: env.fx.gameId, title: `${env.fx.prefix} drop ${(seq += 1)}`, category: 'skin', stockType: 'numbered', totalUnits: 300, priceMinor: 1500,
  perPlayerLimit: 2, opensAt: new Date(env.clock.now().getTime() + 5 * MIN).toISOString(),
  endsAt: new Date(env.clock.now().getTime() + 65 * MIN).toISOString(), ...over,
});
const create = (over?: Record<string, unknown>) => send(env.app, env.admin, 'POST', '/api/admin/drops', body(over));

describe('REQ-28 create drop (D28)', () => {
  it('creates a numbered drop: 201, 300 free units, stock row, audit row, listed upcoming with 300 serials', async () => {
    const res = await create();
    expect(res.statusCode).toBe(201);
    const { drop } = AdminDropResponseSchema.parse(res.json());
    expect(drop).toMatchObject({ state: 'upcoming', paused: false, available: 300, reserved: 0, sold: 0, totalUnits: 300, stockType: 'numbered' });
    expect(await env.prisma.unit.count({ where: { offerId: drop.id, status: 'free' } })).toBe(300);
    expect(await env.prisma.offerStock.findUniqueOrThrow({ where: { offerId: drop.id } })).toMatchObject({ totalUnits: 300, available: 300 });
    expect(await env.prisma.offer.findUniqueOrThrow({ where: { id: drop.id } })).toMatchObject({ createdBy: env.adminId });
    expect(await env.prisma.auditLog.count({ where: { targetId: drop.id, action: 'drop.create', actorId: env.adminId } })).toBe(1);
    const units = (await get(env.app, `/api/offers/${drop.id}/units`, env.buyer)).json() as { units: unknown[] };
    expect(units.units).toHaveLength(300);
  });

  it('a numbered drop of 1001 units is 400, 1000 is 201; a pooled drop of 100000 is 201 with no units rows', async () => {
    const tooMany = await create({ totalUnits: 1001 });
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED', fields: ['totalUnits'] } });
    expect((await create({ totalUnits: 1000 })).statusCode).toBe(201);
    const pooled = await create({ stockType: 'pooled', totalUnits: 100_000 });
    expect(pooled.statusCode).toBe(201);
    const id = (pooled.json() as { drop: { id: string } }).drop.id;
    expect(await env.prisma.unit.count({ where: { offerId: id } })).toBe(0);
    expect((await create({ stockType: 'pooled', totalUnits: 100_001 })).statusCode).toBe(400);
  });

  it('rejects price 0, limit 0, a reversed window and an unknown game, creating nothing', async () => {
    const before = await env.prisma.offer.count({ where: { gameId: env.fx.gameId } });
    for (const over of [{ priceMinor: 0 }, { perPlayerLimit: 0 }, { endsAt: new Date(env.clock.now().getTime() - MIN).toISOString() }, { gameId: 2_000_000_000 }]) {
      expect((await create(over)).statusCode).toBe(400);
    }
    expect(await env.prisma.offer.count({ where: { gameId: env.fx.gameId } })).toBe(before);
  });

  it('clears the catalog cache: the next GET /api/offers lists the new drop', async () => {
    const query = { url: `/api/offers?gameIds=${env.fx.gameId}&pageSize=100` };
    const list = async (): Promise<string[]> => ((await env.app.inject(query)).json() as { items: { title: string }[] }).items.map((i) => i.title);
    const title = `${env.fx.prefix} cached`;
    expect(await list()).not.toContain(title);
    expect((await create({ title })).statusCode).toBe(201);
    expect(await list()).toContain(title);
  });

});

describe('REQ-28 create drop guards', () => {
  it('a double submit of the same game, title and opening time creates one drop: 201 and 409 DROP_EXISTS', async () => {
    const same = body({ totalUnits: 5 });
    const results = await Promise.all([create(same), create(same), create(same)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
    expect(results.find((r) => r.statusCode === 409)?.json()).toMatchObject({ error: { code: 'DROP_EXISTS' } });
    expect(await env.prisma.offer.count({ where: { gameId: env.fx.gameId, title: same['title'] as string } })).toBe(1);
    expect(await env.prisma.auditLog.count({ where: { action: 'drop.create', actorId: env.adminId, details: { path: ['title'], equals: same['title'] as string } } })).toBe(1);
  });

  it('a drop whose window already ended is 400 with the endsAt field, creating nothing', async () => {
    const past = { opensAt: new Date(env.clock.now().getTime() - 2 * 60 * MIN).toISOString(), endsAt: new Date(env.clock.now().getTime() - 60 * MIN).toISOString() };
    const res = await create(past);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED', fields: ['endsAt'] } });
    expect(await env.prisma.offer.count({ where: { gameId: env.fx.gameId, endsAt: new Date(past.endsAt) } })).toBe(0);
  });

  it('needs CSRF and a same-origin request', async () => {
    const noToken = await env.app.inject({ method: 'POST', url: '/api/admin/drops', headers: { cookie: env.admin.jar.header(), origin: 'http://localhost:5173' }, payload: body() });
    expect(noToken.statusCode).toBe(403);
  });
});
