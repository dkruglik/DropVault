import { afterAll, describe, expect, it } from 'vitest';
import { createPrismaClient } from '../src/shared/db/prisma-client.js';

const prisma = createPrismaClient();
afterAll(() => prisma.$disconnect());

async function indexDef(name: string): Promise<string | undefined> {
  const rows = await prisma.$queryRaw<{ indexdef: string }[]>`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = ${name}`;
  return rows[0]?.indexdef;
}

describe('hand-written indexes', () => {
  it('has the trigram GIN index on offers.title', async () => {
    const def = await indexDef('ix_offers_title_trgm');
    expect(def).toContain('USING gin');
    expect(def).toContain('gin_trgm_ops');
  });

  it.each([
    ['ix_units_free', 'units', "status = 'free'"],
    ['ix_res_active_expiry', 'reservations', "status = 'active'"],
    ['ix_orders_refund_due', 'orders', "status = 'refund_pending'"],
    ['ix_gift_email_due', 'gift_claims', "email_status = 'pending'"],
  ])('has partial index %s on %s with its WHERE predicate', async (name, table, predicate) => {
    const def = await indexDef(name);
    expect(def, `${name} missing`).toBeDefined();
    expect(def).toContain(`ON public.${table} `);
    expect(def).toMatch(new RegExp(`WHERE \\(?\\(?${predicate.replace(/[()]/g, '\\$&')}`));
  });
});
