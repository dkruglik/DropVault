import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderDs } from '../../../test/renderDs';
import { ApiError } from '../../../shared/lib/api-client';
import type { CheckoutController } from '../hooks/useCheckout';
import { ReservationPanel, type ReservationPanelProps } from './ReservationPanel';

const SERVER_NOW = '2026-12-09T12:00:00.000Z';

function props(overrides: Partial<ReservationPanelProps> = {}, checkout: Partial<CheckoutController> = {}): ReservationPanelProps {
  return {
    reservation: {
      id: '33333333-3333-4333-8333-333333333333',
      offerId: '11111111-1111-4111-8111-111111111111',
      quantity: 2,
      status: 'active',
      expiresAt: '2026-12-09T12:07:00.000Z',
    },
    serverNow: SERVER_NOW,
    offerTitle: 'Gold Pack',
    checkout: { start: vi.fn(), isPending: false, error: null, ...checkout },
    onCancel: vi.fn(),
    cancelPending: false,
    cancelError: null,
    ...overrides,
  };
}

describe('ReservationPanel', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false, now: new Date('2030-01-01T00:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('counts down from the server clock, not the device clock', () => {
    renderDs(<ReservationPanel {...props()} />);
    // The device says 2030, the server says 2026-12-09: 7 minutes remain either way.
    expect(screen.getByTestId('countdown-time').textContent).toBe('07:00');
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.getByTestId('countdown-time').textContent).toBe('06:55');
  });

  it('disables checkout once the countdown ends and says why', () => {
    renderDs(<ReservationPanel {...props({ reservation: { ...props().reservation, expiresAt: '2026-12-09T12:00:03.000Z' } })} />);
    expect((screen.getByRole('button', { name: 'Checkout' }) as HTMLButtonElement).disabled).toBe(false);
    act(() => void vi.advanceTimersByTime(3000));
    expect((screen.getByRole('button', { name: 'Checkout' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('expired');
    expect(screen.queryByRole('button', { name: 'Cancel reservation' })).toBeNull();
  });

  it('treats a non-active reservation as expired', () => {
    renderDs(<ReservationPanel {...props({ reservation: { ...props().reservation, status: 'expired' } })} />);
    expect((screen.getByRole('button', { name: 'Checkout' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('ReservationPanel actions', () => {
  it('starts checkout and cancel from their buttons', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const p = props();
    renderDs(<ReservationPanel {...p} />);
    await user.click(screen.getByRole('button', { name: 'Checkout' }));
    await user.click(screen.getByRole('button', { name: 'Cancel reservation' }));
    expect(p.checkout.start).toHaveBeenCalledTimes(1);
    expect(p.onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows a plain-language message for a checkout error', () => {
    const error = new ApiError(409, 'RESERVATION_NOT_ACTIVE', 'The reservation is no longer active');
    renderDs(<ReservationPanel {...props({}, { error })} />);
    expect(screen.getByRole('alert').textContent).toContain('no longer active');
  });

  it('on 502 PROVIDER_UNAVAILABLE shows Try again while the countdown runs, and it calls checkout again', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const error = new ApiError(502, 'PROVIDER_UNAVAILABLE', 'The payment provider is unavailable, try again', 'abcdef0123456789');
    const p = props({}, { error });
    renderDs(<ReservationPanel {...p} />);
    expect(screen.getByRole('alert').textContent).toContain('The payment provider is unavailable');
    expect(screen.getByRole('alert').textContent).toContain('Reference: abcdef0123456789');
    expect(screen.getByTestId('countdown-time')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(p.checkout.start).toHaveBeenCalledTimes(1);
  });

  it('offers no Try again once the reservation has expired', () => {
    const error = new ApiError(502, 'PROVIDER_UNAVAILABLE', 'x');
    renderDs(<ReservationPanel {...props({ reservation: { ...props().reservation, status: 'expired' } }, { error })} />);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
