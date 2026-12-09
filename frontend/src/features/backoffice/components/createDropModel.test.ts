import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildRequest, EMPTY_FORM, type FormValues } from './createDropModel';

const GOOD: FormValues = {
  ...EMPTY_FORM,
  gameId: '1',
  title: 'Gold',
  totalUnits: '5',
  price: '1.50',
  opensAt: '2099-12-10T10:00',
  endsAt: '2099-12-10T18:00',
};
const NOW = Date.parse('2026-12-09T12:00:00Z');

describe('buildRequest time handling', () => {
  const before = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/New_York';
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  it('turns local wall-clock time into the offset instant of the admin zone', () => {
    const built = buildRequest(GOOD, NOW);
    expect(built.ok && built.request.opensAt).toBe('2099-12-10T15:00:00.000Z');
  });

  it('rejects a local time that falls in a daylight-saving gap', () => {
    const built = buildRequest({ ...GOOD, opensAt: '2099-03-08T02:30', endsAt: '2099-03-09T10:00' }, NOW);
    expect(built.ok).toBe(false);
    expect(!built.ok && built.errors.opensAt).toContain('does not exist');
  });

  it('requires the end to be in the future', () => {
    const built = buildRequest({ ...GOOD, opensAt: '2026-12-01T10:00', endsAt: '2026-12-02T10:00' }, NOW);
    expect(!built.ok && built.errors.endsAt).toContain('future');
  });
});
