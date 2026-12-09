import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { KpiTile } from './KpiTile';

describe('KpiTile (D22)', () => {
  it('shows both counters and does not highlight refund_failed at zero', async () => {
    renderApp(<KpiTile />, fakeApi({ 'GET /api/admin/kpi': { body: { paidUnfulfilled: 0, refundFailed: 0 } } }));
    expect(await screen.findByText('Paid but unfulfilled')).toBeTruthy();
    expect(screen.getByTestId('kpi-paidUnfulfilled').textContent).toContain('0');
    expect(screen.getByTestId('kpi-refundFailed').getAttribute('data-alert')).toBe('false');
  });

  it('highlights refund_failed above zero and links to the filtered orders', async () => {
    renderApp(<KpiTile />, fakeApi({ 'GET /api/admin/kpi': { body: { paidUnfulfilled: 1, refundFailed: 3 } } }));
    const tile = await screen.findByTestId('kpi-refundFailed');
    expect(tile.getAttribute('data-alert')).toBe('true');
    expect(tile.textContent).toContain('3');
    expect(tile.textContent).toContain('Needs action');
    expect(screen.getByRole('link', { name: /refund failed/i }).getAttribute('href')).toBe('/admin/orders?status=refund_failed');
    expect(screen.getByTestId('kpi-paidUnfulfilled').getAttribute('data-alert')).toBe('true');
  });

  it('says so when the counters cannot be loaded', async () => {
    renderApp(<KpiTile />, fakeApi({ 'GET /api/admin/kpi': { status: 500, body: { error: { code: 'INTERNAL', message: 'x' } } } }));
    expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong');
  });
});
