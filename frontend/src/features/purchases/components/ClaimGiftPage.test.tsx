import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RequireRole } from '../../auth/components/RequireRole';
import { fakeApi, renderApp, USER } from '../../../test/fakeApi';
import { ClaimGiftPage } from './ClaimGiftPage';
import { purchase, RECEIPT_ID, TOKEN } from './purchaseFixtures';

const CLAIM = `POST /api/gifts/claim/${TOKEN}`;
const GIFT = purchase({ direction: 'received', buyerHandle: 'carol', giftClaim: 'claimed' });

function Where() {
  const { pathname, search, state } = useLocation();
  const from = (state as { from?: string } | null)?.from ?? '';
  return <p data-testid="where">{`${pathname}${search} from=${from}`}</p>;
}
const guarded = (
  <RequireRole>
    <ClaimGiftPage />
  </RequireRole>
);
const show = (api: ReturnType<typeof fakeApi>, path = `/claim/${TOKEN}`) =>
  renderApp(
    <>
      <Where />
      <Routes>
        <Route path="/login" element={<p>Login page</p>} />
        <Route path="/claim/:token" element={guarded} />
        <Route path="/claimed" element={guarded} />
      </Routes>
    </>,
    api,
    path,
  );
const signedIn = { 'GET /api/auth/me': { body: { user: USER } } };
const signedOut = { 'GET /api/auth/me': { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'x' } } } };
const where = (): string => screen.getByTestId('where').textContent ?? '';

describe('ClaimGiftPage access', () => {
  it('redirects a signed-out visitor to login with from=/claim/<token>, without claiming', async () => {
    const api = fakeApi({ ...signedOut, [CLAIM]: { body: { purchase: GIFT } } });
    show(api);
    expect(await screen.findByText('Login page')).toBeTruthy();
    expect(where()).toBe(`/login from=/claim/${TOKEN}`);
    expect(api.callsTo(CLAIM)).toHaveLength(0);
  });

  it('makes no request for a malformed token', async () => {
    const api = fakeApi({ ...signedIn });
    show(api, '/claim/short');
    expect((await screen.findByRole('alert')).textContent).toContain('not valid');
    expect(api.calls.filter((c) => c.path.startsWith('/api/gifts'))).toHaveLength(0);
  });

  it('keeps the token out of the document title', async () => {
    show(fakeApi({ ...signedIn }));
    await screen.findByRole('button', { name: 'Claim gift' });
    expect(document.title).not.toContain(TOKEN);
  });
});

describe('ClaimGiftPage claim', () => {
  it('never claims on load; one click POSTs once with CSRF, then links to the receipt', async () => {
    const api = fakeApi({ ...signedIn, [CLAIM]: { body: { purchase: GIFT } } });
    show(api);
    const button = await screen.findByRole('button', { name: 'Claim gift' });
    expect(api.callsTo(CLAIM)).toHaveLength(0);
    fireEvent.click(button);
    const link = await screen.findByRole('link', { name: /receipt/i });
    expect(link.getAttribute('href')).toBe(`/receipts/${RECEIPT_ID}`);
    expect(api.callsTo(CLAIM)).toHaveLength(1);
    expect(api.callsTo(CLAIM)[0]?.headers['X-CSRF-Token']).toBeDefined();
  });

  it('a double click sends one POST', async () => {
    const api = fakeApi({ ...signedIn, [CLAIM]: { body: { purchase: GIFT } } });
    show(api);
    const button = await screen.findByRole('button', { name: 'Claim gift' });
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByRole('link', { name: /receipt/i });
    expect(api.callsTo(CLAIM)).toHaveLength(1);
  });

  it('replaces the URL with a token-free one, still shows the result, and focuses its heading', async () => {
    show(fakeApi({ ...signedIn, [CLAIM]: { body: { purchase: GIFT } } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Claim gift' }));
    const heading = await screen.findByRole('heading', { name: 'Gift claimed' });
    expect(where()).not.toContain(TOKEN);
    expect(where()).toContain('/claimed');
    expect(document.activeElement).toBe(heading);
    expect(screen.getByRole('status').textContent).toContain('Gold Pack');
  });
});

describe('ClaimGiftPage errors', () => {
  const cases: [number, string, string][] = [
    [410, 'ALREADY_CLAIMED', 'already been claimed'],
    [410, 'EXPIRED', 'link has expired'],
    [410, 'REVOKED', 'gift was withdrawn'],
    [404, 'NOT_FOUND', 'This link is not valid, or it is for another account.'],
  ];
  it.each(cases)('explains %i %s', async (status, code, text) => {
    const api = fakeApi({ ...signedIn, [CLAIM]: { status, body: { error: { code, message: 'x' } } } });
    show(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Claim gift' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(text);
    expect(screen.queryByRole('button', { name: 'Sign out' }) !== null).toBe(status === 404);
    await waitFor(() => expect(screen.queryByRole('link', { name: /receipt/i })).toBeNull());
  });

  it('a 404 offers Sign out, which returns to login with the claim link as the target', async () => {
    let out = false;
    const api = fakeApi({
      'GET /api/auth/me': () =>
        out ? { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'x' } } } : { body: { user: USER } },
      [CLAIM]: { status: 404, body: { error: { code: 'NOT_FOUND', message: 'x' } } },
      'POST /api/auth/logout': () => {
        out = true;
        return { status: 204 };
      },
    });
    show(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Claim gift' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Login page')).toBeTruthy();
    expect(where()).toBe(`/login from=/claim/${TOKEN}`);
  });
});
