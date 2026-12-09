import { describe, expect, it } from 'vitest';
import { mapError } from '../../../presentation/http/errors/error-mapper.js';
import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import { PrismaInventoryUnitOfWork } from '../infrastructure/prisma-inventory-uow.js';

const failing = (error: unknown): PrismaClient =>
  ({ $transaction: () => Promise.reject(error) }) as unknown as PrismaClient;

describe('PrismaInventoryUnitOfWork error mapping', () => {
  it('maps a Prisma P2028 (pool or transaction timeout) to 503 SERVICE_BUSY with an error id', async () => {
    const uow = new PrismaInventoryUnitOfWork(failing(Object.assign(new Error('Transaction API error'), { code: 'P2028' })));
    const err: unknown = await uow.transaction(() => Promise.resolve()).catch((e: unknown) => e);
    expect(mapError(err)).toMatchObject({ statusCode: 503, code: 'SERVICE_BUSY', errorId: expect.any(String) });
  });

  it('leaves other errors, such as a deadlock, untouched (500 INTERNAL)', async () => {
    const deadlock = Object.assign(new Error('deadlock detected'), { code: 'P2010' });
    const uow = new PrismaInventoryUnitOfWork(failing(deadlock));
    const err: unknown = await uow.transaction(() => Promise.resolve()).catch((e: unknown) => e);
    expect(err).toBe(deadlock);
    expect(mapError(err)).toMatchObject({ statusCode: 500, code: 'INTERNAL' });
  });
});
