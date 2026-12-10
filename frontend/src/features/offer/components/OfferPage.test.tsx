import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, OFFER_ID, offerBody, renderApp, stockBody, USER } from '../../../test/fakeApi';
import { OfferPage } from './OfferPage';

const RES_ID = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-12-09T12:00:00.000Z';

function routes(offer: Record<string, unknown> = {}, extra: Parameters<typeof fakeApi>[0] = {}) {
  return fakeApi({
    'GET /api/auth/me': { body: { user: USER } },
    [`GET /api/offers/${OFFER_ID}`]: { body: { offer: offerBody(offer), serverNow: NOW } },
    [`GET /api/offers/${OFFER_ID}/stock`]: { body: stockBody(10, NOW) },
    'POST /api/reservations': { status: 201, body: { reservationId: RES_ID, expiresAt: '2026-12-09T12:07:00.000Z', serverNow: NOW } },
    ...extra,
  });
}

function renderOffer(api: ReturnType<typeof fakeApi>) {
  return renderApp(
    <Routes>
      <Route path="/offers/:id" element={<OfferPage />} />
      <Route path="/reservations/:id" element={<p>On reservation page</p>} />
      <Route path="/login" element={<p>Login page</p>} />
    </Routes>,
    api,
    `/offers/${OFFER_ID}`,
  );
}

// Freeze Date only (timers stay real, so findBy*/waitFor work): the countdown text cannot drift under load.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('OfferPage pooled', () => {
  it('shows the drop with state, price and a countdown to the end', async () => {
    renderOffer(routes());
    expect((await screen.findByRole('heading', { name: 'Gold Pack' })).tagName).toBe('H1');
    expect(screen.getByText('Live')).toBeTruthy();
    expect(screen.getByText(/\$19\.99/)).toBeTruthy();
    expect(screen.getByTestId('countdown-time').textContent).toBe('6:00:00');
  });

  it('reserves the chosen quantity, with a gift recipient, and moves to the reservation', async () => {
    const user = userEvent.setup();
    const api = routes();
    renderOffer(api);
    const quantity = await screen.findByLabelText('Quantity');
    await user.clear(quantity);
    await user.type(quantity, '2');
    await user.type(screen.getByLabelText(/^Gift to another player/), ' bob ');
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    await screen.findByText('On reservation page');
    expect(api.callsTo('POST /api/reservations')[0]?.body).toEqual({ offerId: OFFER_ID, quantity: 2, recipientHandle: 'bob' });
    expect(api.callsTo('POST /api/reservations')[0]?.headers['X-CSRF-Token']).toBe('test-token');
  });

  it('explains a rejected reservation in plain language', async () => {
    const user = userEvent.setup();
    const conflict = { status: 409, body: { error: { code: 'LIMIT_EXCEEDED', message: 'x' } } };
    renderOffer(routes({}, { 'POST /api/reservations': conflict }));
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    expect((await screen.findByRole('alert')).textContent).toContain('purchase limit');
  });

  it('disables reserving while the drop is upcoming', async () => {
    const api = routes({ state: 'upcoming', opensAt: '2026-12-09T12:05:00.000Z' });
    renderOffer(api);
    const button = (await screen.findByRole('button', { name: 'Reserve' })) as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-describedby')).toBeTruthy();
    await userEvent.click(button);
    expect(api.callsTo('POST /api/reservations')).toHaveLength(0);
    expect(screen.getByText('Upcoming')).toBeTruthy();
  });

  it('asks a signed-out visitor to sign in instead of showing the form', async () => {
    const unauth = { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'x' } } };
    renderOffer(routes({}, { 'GET /api/auth/me': unauth }));
    expect(await screen.findByRole('link', { name: 'Sign in to reserve' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reserve' })).toBeNull();
  });
});

describe('OfferPage numbered', () => {
  const units = {
    offerId: OFFER_ID,
    serverNow: NOW,
    units: [
      { serial: 1, status: 'free', mine: false },
      { serial: 2, status: 'sold', mine: false },
      { serial: 3, status: 'free', mine: false },
    ],
  };

  it('reserves the serials picked in the grid', async () => {
    const user = userEvent.setup();
    const api = routes({ stockType: 'numbered', totalUnits: 3 }, { [`GET /api/offers/${OFFER_ID}/units`]: { body: units } });
    renderOffer(api);
    await user.click(await screen.findByRole('gridcell', { name: 'Serial 3, free' }));
    expect(screen.getByText(/1 serial selected: 3/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    await screen.findByText('On reservation page');
    expect(api.callsTo('POST /api/reservations')[0]?.body).toEqual({ offerId: OFFER_ID, quantity: 1, serials: [3] });
  });

  it('does not let the player pick a serial they already hold', async () => {
    const user = userEvent.setup();
    const held = { ...units, units: [{ serial: 1, status: 'reserved', mine: true }, ...units.units.slice(1)] };
    const api = routes({ stockType: 'numbered', totalUnits: 3 }, { [`GET /api/offers/${OFFER_ID}/units`]: { body: held } });
    renderOffer(api);
    await user.click(await screen.findByRole('gridcell', { name: 'Serial 1, mine' }));
    expect(screen.queryByText(/serial selected/)).toBeNull();
  });

  it('offers "any available" when no serial is picked and cannot pick a sold one', async () => {
    const user = userEvent.setup();
    const api = routes({ stockType: 'numbered', totalUnits: 3 }, { [`GET /api/offers/${OFFER_ID}/units`]: { body: units } });
    renderOffer(api);
    await user.click(await screen.findByRole('gridcell', { name: 'Serial 2, sold' }));
    await user.click(screen.getByRole('button', { name: 'Reserve any available' }));
    await screen.findByText('On reservation page');
    expect(api.callsTo('POST /api/reservations')[0]?.body).toEqual({ offerId: OFFER_ID, quantity: 1 });
  });
});

describe('OfferPage quantity errors over time', () => {
  it('rewrites "at most N" when fresh stock lowers the maximum', async () => {
    let available = 4;
    const api = routes({ perPlayerLimit: 5 }, { [`GET /api/offers/${OFFER_ID}/stock`]: () => ({ body: stockBody(available, NOW) }) });
    const view = renderOffer(api);
    const user = userEvent.setup();
    const quantity = await screen.findByLabelText('Quantity');
    await user.clear(quantity);
    await user.type(quantity, '5');
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    expect(await screen.findByText('You can reserve at most 4 here.')).toBeTruthy();
    available = 2;
    await view.queryClient.invalidateQueries();
    expect(await screen.findByText('You can reserve at most 2 here.')).toBeTruthy();
  });

  it('clears an earlier server error when the local check refuses the quantity', async () => {
    const user = userEvent.setup();
    const soldOut = { status: 409, body: { error: { code: 'SOLD_OUT', message: 'x' } } };
    renderOffer(routes({ perPlayerLimit: 1 }, { 'POST /api/reservations': soldOut }));
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Not enough stock');
    const quantity = screen.getByLabelText('Quantity');
    await user.clear(quantity);
    await user.type(quantity, '3');
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    expect(await screen.findByText('You can reserve at most 1 here.')).toBeTruthy();
    expect(screen.queryByText(/Not enough stock/)).toBeNull();
  });

  it('reserves picked serials even after the quantity field was cleared', async () => {
    const user = userEvent.setup();
    const units = { offerId: OFFER_ID, serverNow: NOW, units: [{ serial: 1, status: 'free', mine: false }] };
    const api = routes({ stockType: 'numbered', totalUnits: 3 }, { [`GET /api/offers/${OFFER_ID}/units`]: { body: units } });
    renderOffer(api);
    await user.clear(await screen.findByLabelText('Or any available: quantity'));
    await user.click(screen.getByRole('gridcell', { name: 'Serial 1, free' }));
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    await screen.findByText('On reservation page');
    expect(api.callsTo('POST /api/reservations')[0]?.body).toEqual({ offerId: OFFER_ID, quantity: 1, serials: [1] });
  });
});

describe('OfferPage quantity over the limit', () => {
  const units = { offerId: OFFER_ID, serverNow: NOW, units: [{ serial: 1, status: 'free', mine: false }] };

  async function typeQuantity(label: string, value: string): Promise<HTMLElement> {
    const user = userEvent.setup();
    const quantity = await screen.findByLabelText(label);
    await user.clear(quantity);
    await user.type(quantity, value);
    return quantity;
  }

  it('shows an error and does not reserve fewer than asked', async () => {
    const api = routes({ perPlayerLimit: 1 });
    renderOffer(api);
    const quantity = await typeQuantity('Quantity', '3');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve' }));
    expect(await screen.findByText('You can reserve at most 1 here.')).toBeTruthy();
    expect(quantity.getAttribute('aria-invalid')).toBe('true');
    expect(api.callsTo('POST /api/reservations')).toHaveLength(0);
  });

  it('asks for a quantity when the field is empty', async () => {
    const user = userEvent.setup();
    const api = routes();
    renderOffer(api);
    await user.clear(await screen.findByLabelText('Quantity'));
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    expect(await screen.findByText('Enter a quantity of at least 1.')).toBeTruthy();
    expect(api.callsTo('POST /api/reservations')).toHaveLength(0);
  });

  it('refuses "any available" too, and reserves once the quantity is corrected', async () => {
    const api = routes(
      { stockType: 'numbered', totalUnits: 3, perPlayerLimit: 1 },
      { [`GET /api/offers/${OFFER_ID}/units`]: { body: units } },
    );
    renderOffer(api);
    await typeQuantity('Or any available: quantity', '3');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve any available' }));
    expect(await screen.findByText('You can reserve at most 1 here.')).toBeTruthy();
    expect(api.callsTo('POST /api/reservations')).toHaveLength(0);
    await typeQuantity('Or any available: quantity', '1');
    expect(screen.queryByText('You can reserve at most 1 here.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Reserve any available' }));
    await screen.findByText('On reservation page');
    expect(api.callsTo('POST /api/reservations')[0]?.body).toEqual({ offerId: OFFER_ID, quantity: 1 });
  });
});
