import { Writable } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { createLogger } from '../../presentation/http/errors/logger.js';
import { createPrismaClient } from '../../shared/db/prisma-client.js';
import { Scheduler } from '../scheduler.js';

const prisma = createPrismaClient();
afterAll(async () => {
  await prisma.$disconnect();
});

function capture(): { lines: string[]; log: ReturnType<typeof createLogger> } {
  const lines: string[] = [];
  const stream = new Writable({ write: (chunk: Buffer, _enc, cb) => (lines.push(chunk.toString()), cb()) });
  return { lines, log: createLogger({ level: 'info', stream }) };
}

describe('Scheduler single-flight (D47)', () => {
  it('runs one of two parallel ticks and skips the other', async () => {
    const { log } = capture();
    const scheduler = new Scheduler(prisma, log);
    let runs = 0;
    scheduler.register({ name: 'j', lockKey: 470001, intervalMs: 1000, run: async () => { runs += 1; await new Promise((r) => setTimeout(r, 100)); } });
    const outcomes = await Promise.all([scheduler.tick('j'), scheduler.tick('j')]);
    expect(runs).toBe(1);
    expect([...outcomes].sort()).toEqual(['ran', 'skipped']);
  });

  it('skips when another connection holds the advisory lock, and releases it after a tick', async () => {
    const { log } = capture();
    const scheduler = new Scheduler(prisma, log);
    let runs = 0;
    scheduler.register({ name: 'j', lockKey: 470002, intervalMs: 1000, run: () => { runs += 1; return Promise.resolve(); } });
    const held = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${470002}::bigint)`;
      expect(await scheduler.tick('j')).toBe('skipped');
    });
    await held;
    expect(runs).toBe(0);
    expect(await scheduler.tick('j')).toBe('ran');
  });

  it('logs a failing job without throwing and runs it again on the next tick', async () => {
    const { lines, log } = capture();
    const scheduler = new Scheduler(prisma, log);
    let calls = 0;
    scheduler.register({
      name: 'flaky', lockKey: 470003, intervalMs: 1000,
      run: () => (++calls === 1 ? Promise.reject(new Error('boom secret-abc')) : Promise.resolve()),
    });
    expect(await scheduler.tick('flaky')).toBe('failed');
    expect(await scheduler.tick('flaky')).toBe('ran');
    const logged = lines.join('');
    expect(logged).toContain('flaky');
    expect(logged).not.toContain('secret-abc');
  });

});

describe('Scheduler afterCommit (D43)', () => {
  it('runs afterCommit once the locked transaction committed, outside the advisory lock', async () => {
    const { log } = capture();
    const scheduler = new Scheduler(prisma, log);
    const order: string[] = [];
    let lockedDuring: boolean | undefined;
    scheduler.register({
      name: 'a', lockKey: 470006, intervalMs: 1000,
      run: () => { order.push('run'); return Promise.resolve(); },
      afterCommit: async () => {
        order.push('after');
        lockedDuring = await prisma.$transaction(async (tx) => {
          const rows = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${470006}::bigint) AS locked`;
          return rows[0]?.locked === true;
        });
      },
    });
    expect(await scheduler.tick('a')).toBe('ran');
    expect(order).toEqual(['run', 'after']);
    expect(lockedDuring).toBe(true);
  });

  it('does not run afterCommit when the tick was skipped', async () => {
    const { log } = capture();
    const scheduler = new Scheduler(prisma, log);
    let after = 0;
    scheduler.register({
      name: 'b', lockKey: 470007, intervalMs: 1000, run: () => Promise.resolve(),
      afterCommit: () => { after += 1; return Promise.resolve(); },
    });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${470007}::bigint)`;
      expect(await scheduler.tick('b')).toBe('skipped');
    });
    expect(after).toBe(0);
  });
});

describe('Scheduler lifecycle', () => {
  it('does nothing after stop(): no tick, no kick, no rerun', async () => {
    const { log } = capture();
    const scheduler = new Scheduler(prisma, log);
    let runs = 0;
    scheduler.register({
      name: 's', lockKey: 470005, intervalMs: 1000,
      run: async () => { runs += 1; scheduler.kick('s'); await scheduler.stop(); },
    });
    expect(await scheduler.tick('s')).toBe('ran');
    expect(runs).toBe(1);
    scheduler.kick('s');
    expect(await scheduler.tick('s')).toBe('skipped');
    expect(runs).toBe(1);
  });

  it('repeats a tick that was kicked while it ran', async () => {
    const { log } = capture();
    const scheduler = new Scheduler(prisma, log);
    let runs = 0;
    scheduler.register({
      name: 'k', lockKey: 470004, intervalMs: 1000,
      run: async () => { runs += 1; if (runs === 1) scheduler.kick('k'); await Promise.resolve(); },
    });
    await scheduler.tick('k');
    expect(runs).toBe(2);
  });
});
