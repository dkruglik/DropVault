import { screen, waitFor } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RequireRole } from '../../auth/components/RequireRole';
import { AppRoutes } from '../../../app/AppRoutes';
import { USER, fakeApi, renderApp } from '../../../test/fakeApi';
import { ADMIN, dropsBody } from './backofficeFixtures';

const LAZY_ROUTE_TIMEOUT_MS = 10_000;

function LoginProbe() {
  const { state } = useLocation() as { state: { from?: string } | null };
  return <p>Login page, from {state?.from}</p>;
}

const admin = {
  'GET /api/admin/drops': { body: dropsBody([]) },
  'GET /api/admin/kpi': { body: { paidUnfulfilled: 0, refundFailed: 0 } },
};

describe('RequireRole: the UI guard is a convenience, the server enforces (REQ-31)', () => {
  it('hides the back office from a player and never calls an admin endpoint', async () => {
    const api = fakeApi({ 'GET /api/auth/me': { body: { user: USER } }, ...admin });
    renderApp(<AppRoutes />, api, '/admin');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('do not have access'));
    expect(api.calls.some((c) => c.path.startsWith('/api/admin'))).toBe(false);
    expect(screen.queryByRole('link', { name: 'Back office' })).toBeNull();
  });

  it('sends a signed-out visitor to the login page, remembering where they were going, with no admin call', async () => {
    const api = fakeApi({ 'GET /api/auth/me': { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'x' } } }, ...admin });
    renderApp(
      <Routes>
        <Route path="/admin" element={<RequireRole role="admin"><p>Secret</p></RequireRole>} />
        <Route path="/login" element={<LoginProbe />} />
      </Routes>,
      api,
      '/admin?tab=1',
    );
    await screen.findByText('Login page, from /admin?tab=1');
    expect(screen.queryByText('Secret')).toBeNull();
    expect(api.calls.some((c) => c.path.startsWith('/api/admin'))).toBe(false);
  });

  it('shows an admin the drops page and the Back office link', async () => {
    renderApp(<AppRoutes />, fakeApi({ 'GET /api/auth/me': { body: { user: ADMIN } }, ...admin }), '/admin');
    // The admin page is a lazy chunk; on a busy CI runner loading it can exceed findBy's default 1 s.
    expect(await screen.findByRole('heading', { name: 'Drops' }, { timeout: LAZY_ROUTE_TIMEOUT_MS })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back office' }).getAttribute('href')).toBe('/admin');
  });
});
