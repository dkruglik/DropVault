import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useServices } from '../../../app/services';
import { fakeApi, renderApp, USER } from '../../../test/fakeApi';
import { LoginPage } from './LoginPage';
import { RequireRole } from './RequireRole';

const unauthenticated = { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } } };

function LoginRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<p>Home</p>} />
    </Routes>
  );
}

describe('LoginPage', () => {
  it('signs in with handle and password, sends the CSRF header and leaves the login page', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ 'GET /api/auth/me': unauthenticated, 'POST /api/auth/login': { body: { user: USER } } });
    renderApp(<LoginRoutes />, api, '/login');
    const handle = await screen.findByLabelText(/^Handle/);
    expect(handle.getAttribute('autocomplete')).toBe('username');
    expect(screen.getByLabelText(/^Password/).getAttribute('autocomplete')).toBe('current-password');
    await user.type(handle, ' alice ');
    await user.type(screen.getByLabelText(/^Password/), 'demo-pass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Home');
    const [call] = api.callsTo('POST /api/auth/login');
    expect(call?.body).toEqual({ handle: 'alice', password: 'demo-pass' });
    expect(call?.headers['X-CSRF-Token']).toBe('test-token');
  });

  it('shows a plain message for wrong credentials and stays on the form', async () => {
    const user = userEvent.setup();
    const bad = { status: 401, body: { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid handle or password' } } };
    renderApp(<LoginRoutes />, fakeApi({ 'GET /api/auth/me': unauthenticated, 'POST /api/auth/login': bad }), '/login');
    await user.type(await screen.findByLabelText(/^Handle/), 'alice');
    await user.type(screen.getByLabelText(/^Password/), 'nope');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Wrong handle or password.');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', '/https://x', 'javascript:alert(1)'])(
    'ignores the redirect target %s',
    async (from) => {
      const api = fakeApi({ 'GET /api/auth/me': { body: { user: USER } } });
      renderApp(<LoginRoutes />, api, { pathname: '/login', state: { from } });
      await screen.findByText('Home');
    },
  );

  it('follows a same-app redirect target', async () => {
    const api = fakeApi({ 'GET /api/auth/me': { body: { user: USER } } });
    renderApp(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/offers/:id" element={<p>Offer page</p>} />
      </Routes>,
      api,
      { pathname: '/login', state: { from: '/offers/7?x=1' } },
    );
    await screen.findByText('Offer page');
  });
});

describe('RequireRole', () => {
  const guarded = (role?: 'admin') => (
    <Routes>
      <Route
        path="/secret"
        element={
          <RequireRole {...(role === undefined ? {} : { role })}>
            <p>Secret</p>
          </RequireRole>
        }
      />
      <Route path="/login" element={<p>Login page</p>} />
    </Routes>
  );

  it('sends a signed-out visitor to the login page', async () => {
    renderApp(guarded(), fakeApi({ 'GET /api/auth/me': unauthenticated }), '/secret');
    await screen.findByText('Login page');
  });

  it('lets a signed-in player through when no role is required', async () => {
    renderApp(guarded(), fakeApi({ 'GET /api/auth/me': { body: { user: USER } } }), '/secret');
    await screen.findByText('Secret');
  });

  it('hides an admin screen from a player', async () => {
    renderApp(guarded('admin'), fakeApi({ 'GET /api/auth/me': { body: { user: USER } } }), '/secret');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('do not have access'));
    expect(screen.queryByText('Secret')).toBeNull();
  });

  it('lets an admin through', async () => {
    renderApp(guarded('admin'), fakeApi({ 'GET /api/auth/me': { body: { user: { ...USER, role: 'admin' } } } }), '/secret');
    await screen.findByText('Secret');
  });
});

function Where() {
  const location = useLocation();
  return <p>{`Login from ${(location.state as { from?: string } | null)?.from ?? 'none'}`}</p>;
}

function Expiring() {
  const { offers } = useServices();
  return <button onClick={() => void offers.cancelReservation('x').catch(() => undefined)}>Cancel</button>;
}

describe('session handling', () => {
  const tree = (
    <Routes>
      <Route
        path="/secret"
        element={
          <RequireRole>
            <Expiring />
          </RequireRole>
        }
      />
      <Route path="/login" element={<Where />} />
    </Routes>
  );

  it('redirects to login carrying the page it came from', async () => {
    renderApp(tree, fakeApi({ 'GET /api/auth/me': unauthenticated }), '/secret?tab=1');
    await screen.findByText('Login from /secret?tab=1');
  });

  it('notices a session that expired mid-use and sends the player to login', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ 'GET /api/auth/me': { body: { user: USER } }, 'DELETE /api/reservations/x': unauthenticated });
    renderApp(tree, api, '/secret');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await screen.findByText('Login from /secret');
  });

  it('shows an error with a retry, not the login page, when the session check fails', async () => {
    const user = userEvent.setup();
    let fail = true;
    const api = fakeApi({
      'GET /api/auth/me': () =>
        fail ? { status: 500, body: { error: { code: 'INTERNAL', message: 'x', errorId: 'abcdef0123456789' } } } : { body: { user: USER } },
    });
    renderApp(tree, api, '/secret');
    expect((await screen.findByRole('alert')).textContent).toContain('Could not check your session');
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('button', { name: 'Cancel' });
  });
});
