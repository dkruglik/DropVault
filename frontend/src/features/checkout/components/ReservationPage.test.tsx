import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, OFFER_ID, offerBody, renderApp, stockBody, USER } from '../../../test/fakeApi';
import { ReservationPage } from './ReservationPage';

const RES_ID = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-12-09T12:00:00.000Z';

// Freeze Date only (timers stay real, so findBy*/waitFor work): the countdown text cannot drift under load.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('ReservationPage', () => {
  const base = {
    'GET /api/auth/me': { body: { user: USER } },
    [`GET /api/reservations/${RES_ID}`]: {
      body: {
        reservation: { id: RES_ID, offerId: OFFER_ID, quantity: 1, status: 'active', expiresAt: '2026-12-09T12:07:00.000Z' },
        serverNow: NOW,
      },
    },
    [`GET /api/offers/${OFFER_ID}`]: { body: { offer: offerBody(), serverNow: NOW } },
    [`GET /api/offers/${OFFER_ID}/stock`]: { body: stockBody(9, NOW) },
  };
  const view = (api: ReturnType<typeof fakeApi>) =>
    renderApp(
      <Routes>
        <Route path="/reservations/:id" element={<ReservationPage />} />
        <Route path="/offers/:id" element={<p>Back on offer</p>} />
      </Routes>,
      api,
      `/reservations/${RES_ID}`,
    );

  it('loads the reservation with the server countdown and the offer title', async () => {
    view(fakeApi(base));
    expect((await screen.findByRole('heading', { name: 'Your reservation: Gold Pack' })).tagName).toBe('H1');
    expect(screen.getByTestId('countdown-time').textContent).toBe('07:00');
  });

  it('cancels with DELETE and CSRF, then returns to the offer', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ ...base, [`DELETE /api/reservations/${RES_ID}`]: { status: 204 } });
    view(api);
    await user.click(await screen.findByRole('button', { name: 'Cancel reservation' }));
    await screen.findByText('Back on offer');
    expect(api.callsTo(`DELETE /api/reservations/${RES_ID}`)[0]?.headers['X-CSRF-Token']).toBe('test-token');
  });
});
