import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeApi, OFFER_ID, renderApp } from '../../../test/fakeApi';
import { adminDrop, dropsBody } from './backofficeFixtures';
import { DropsPage } from './DropsPage';

const KPI = { 'GET /api/admin/kpi': { body: { paidUnfulfilled: 0, refundFailed: 0 } } };

describe('pause and resume (D21)', () => {
  it('asks for confirmation, then pauses the drop and shows it paused', async () => {
    let paused = false;
    const api = fakeApi({
      ...KPI,
      'GET /api/admin/drops': () => ({ body: dropsBody([adminDrop({ paused })]) }),
      [`POST /api/admin/drops/${OFFER_ID}/pause`]: () => {
        paused = true;
        return { body: { id: OFFER_ID, paused: true, pausedAt: '2026-12-09T12:00:00.000Z' } };
      },
    });
    const user = userEvent.setup();
    renderApp(<DropsPage />, api);
    await user.click(await screen.findByRole('button', { name: 'Pause Gold Pack' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/new reservations/i)).toBeTruthy();
    expect(api.callsTo(`POST /api/admin/drops/${OFFER_ID}/pause`)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Pause drop' }));
    await waitFor(() => expect(api.callsTo(`POST /api/admin/drops/${OFFER_ID}/pause`)).toHaveLength(1));
    expect(await screen.findByRole('button', { name: 'Resume Gold Pack' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Paused')).toBeTruthy();
  });

  it('does nothing when the admin cancels the dialog', async () => {
    const api = fakeApi({ ...KPI, 'GET /api/admin/drops': { body: dropsBody([adminDrop()]) } });
    const user = userEvent.setup();
    renderApp(<DropsPage />, api);
    await user.click(await screen.findByRole('button', { name: 'Pause Gold Pack' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.callsTo(`POST /api/admin/drops/${OFFER_ID}/pause`)).toHaveLength(0);
  });

});

describe('resume and failure (D21)', () => {
  it('offers Resume for a paused drop and posts to resume', async () => {
    const api = fakeApi({
      ...KPI,
      'GET /api/admin/drops': { body: dropsBody([adminDrop({ paused: true })]) },
      [`POST /api/admin/drops/${OFFER_ID}/resume`]: { body: { id: OFFER_ID, paused: false, pausedAt: null } },
    });
    const user = userEvent.setup();
    renderApp(<DropsPage />, api);
    await user.click(await screen.findByRole('button', { name: 'Resume Gold Pack' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Resume drop' }));
    await waitFor(() => expect(api.callsTo(`POST /api/admin/drops/${OFFER_ID}/resume`)).toHaveLength(1));
  });

  it('keeps the dialog open and explains a failed pause', async () => {
    const api = fakeApi({
      ...KPI,
      'GET /api/admin/drops': { body: dropsBody([adminDrop()]) },
      [`POST /api/admin/drops/${OFFER_ID}/pause`]: { status: 500, body: { error: { code: 'INTERNAL', message: 'x' } } },
    });
    const user = userEvent.setup();
    renderApp(<DropsPage />, api);
    await user.click(await screen.findByRole('button', { name: 'Pause Gold Pack' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Pause drop' }));
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toContain('Something went wrong');
  });
});
