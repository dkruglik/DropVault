import { afterAll, describe, expect, it } from 'vitest';
import { createPrismaClient } from '../src/shared/db/prisma-client.js';

const prisma = createPrismaClient();
afterAll(() => prisma.$disconnect());

describe('integration database isolation', () => {
  it('runs against dropvault_test, never the live demo database', async () => {
    const rows = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(rows[0]?.db).toBe('dropvault_test');
  });
});
