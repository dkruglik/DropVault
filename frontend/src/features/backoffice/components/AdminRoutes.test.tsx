import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppRoutes } from '../../../app/AppRoutes';
import { USER, fakeApi, renderApp } from '../../../test/fakeApi';
import { ADMIN, dropsBody } from './backofficeFixtures';

const admin = {
  'GET /api/admin/drops': { body: dropsBody([]) },
  'GET /api/admin/kpi': { body: { paidUnfulfilled: 0, refundFailed: 0 } },
};

describe('admin routes: the UI guard is a convenience, the server enforces (REQ-31)', () => {
  it('hides the back office from a player and never calls an admin endpoint', async () => {
    const api = fakeApi({ 'GET /api/auth/me': { body: { user: USER } }, ...admin });
    renderApp(<AppRoutes />, api, '/admin');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('do not have access'));
    expect(api.calls.some((c) => c.path.startsWith('/api/admin'))).toBe(false);
    expect(screen.queryByRole('link', { name: 'Back office' })).toBeNull();
  });

  it('sends a signed-out visitor to the login page', async () => {
    const api = fakeApi({ 'GET /api/auth/me': { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'x' } } } });
    renderApp(<AppRoutes />, api, '/admin');
    await screen.findByRole('heading', { name: /sign in/i });
  });

  it('shows an admin the drops page and the Back office link', async () => {
    renderApp(<AppRoutes />, fakeApi({ 'GET /api/auth/me': { body: { user: ADMIN } }, ...admin }), '/admin');
    expect(await screen.findByRole('heading', { name: 'Drops' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back office' }).getAttribute('href')).toBe('/admin');
  });
});
