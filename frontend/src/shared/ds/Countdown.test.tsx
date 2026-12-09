import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderDs } from '../../test/renderDs';
import { DsProvider } from './DsProvider';
import { Countdown } from './Countdown';

const T0 = Date.parse('2026-12-01T10:00:00Z');

describe('Countdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts down every second from the target', () => {
    renderDs(<Countdown target="2026-12-01T10:02:05Z" serverNow={new Date(T0).toISOString()} label="Opens in" />);
    expect(screen.getByTestId('countdown-time').textContent).toBe('02:05');
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId('countdown-time').textContent).toBe('02:00');
  });

  it('uses the server clock offset instead of the device clock', () => {
    // Device clock runs 10 minutes behind the server.
    const serverNow = new Date(T0 + 10 * 60_000).toISOString();
    renderDs(<Countdown target={new Date(T0 + 10 * 60_000 + 90_000).toISOString()} serverNow={serverNow} label="Expires in" />);
    expect(screen.getByTestId('countdown-time').textContent).toBe('01:30');
  });

  it('announces politely at minute granularity only', () => {
    renderDs(<Countdown target="2026-12-01T10:03:00Z" serverNow={new Date(T0).toISOString()} label="Expires in" />);
    const live = screen.getByRole('status');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('Expires in 3 minutes');
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(live.textContent).toBe('Expires in 3 minutes');
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(live.textContent).toBe('Expires in 2 minutes');
    expect(screen.getByTestId('countdown-time').getAttribute('aria-hidden')).toBe('true');
  });

  it('calls onExpire once at zero and stops at 00:00', () => {
    const onExpire = vi.fn();
    renderDs(<Countdown target="2026-12-01T10:00:02Z" serverNow={new Date(T0).toISOString()} label="Expires in" onExpire={onExpire} />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('countdown-time').textContent).toBe('00:00');
  });
});

describe('Countdown target changes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires onExpire again when the target changes after expiry', () => {
    const onExpire = vi.fn();
    const now = new Date(T0).toISOString();
    const { rerender } = renderDs(<Countdown target="2026-12-01T10:00:02Z" serverNow={now} label="Expires in" onExpire={onExpire} />);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);
    rerender(
      <DsProvider>
        <Countdown target="2026-12-01T10:00:10Z" serverNow={new Date(T0 + 3000).toISOString()} label="Expires in" onExpire={onExpire} />
      </DsProvider>,
    );
    expect(screen.getByTestId('countdown-time').textContent).toBe('00:07');
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(onExpire).toHaveBeenCalledTimes(2);
  });

  it('corrects for the time the response has been sitting in a cache (receivedAt)', () => {
    // serverNow was read 2 minutes ago on the device; the server clock is therefore 2 minutes past it now.
    const serverNow = new Date(T0 - 120_000).toISOString();
    renderDs(
      <Countdown
        target={new Date(T0 - 120_000 + 300_000).toISOString()}
        serverNow={serverNow}
        receivedAt={T0 - 120_000}
        label="Expires in"
      />,
    );
    expect(screen.getByTestId('countdown-time').textContent).toBe('03:00');
  });
});
