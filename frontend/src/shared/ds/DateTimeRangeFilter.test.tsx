import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderDs } from '../../test/renderDs';
import { DsProvider } from './DsProvider';
import { DateTimeRangeFilter, type DateTimeRange } from './DateTimeRangeFilter';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

const NONE: DateTimeRange = { from: null, to: null };
const local = (day: number, time: string): string => dayjs(`${dayjs().format('YYYY-MM')}-${String(day).padStart(2, '0')}T${time}`).toISOString();

function Harness({ onChange, initial = NONE }: { onChange: (r: DateTimeRange) => void; initial?: DateTimeRange }) {
  const [value, setValue] = useState(initial);
  return (
    <DateTimeRangeFilter
      label="Opening time"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const open = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
  await user.click(trigger());
  await screen.findByRole('dialog');
};
const dayBtn = (day: number): HTMLElement => screen.getByRole('button', { name: dayjs(local(day, '00:00')).format('D MMMM YYYY') });
const trigger = (): HTMLElement => screen.getByRole('button', { name: /Opening time/ });
const setTime = (name: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
};

describe('DateTimeRangeFilter', () => {
  it('opens one popover with a range calendar and from/to time inputs from one trigger', async () => {
    const user = userEvent.setup();
    renderDs(<Harness onChange={vi.fn()} />);
    expect(screen.queryByLabelText('From time')).toBeNull();
    await open(user);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByLabelText('From time')).toBeTruthy();
    expect(screen.getByLabelText('To time (exclusive)')).toBeTruthy();
    expect(dayBtn(10)).toBeTruthy();
  });

  it('emits ISO instants combining the picked dates and times (from inclusive, to exclusive)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDs(<Harness onChange={onChange} />);
    await open(user);
    await user.click(dayBtn(10));
    await user.click(dayBtn(12));
    setTime('From time', '09:30');
    setTime('To time (exclusive)', '18:00');
    expect(onChange).toHaveBeenLastCalledWith({ from: local(10, '09:30'), to: local(12, '18:00') });
  });

});

describe('DateTimeRangeFilter values', () => {
  it('clears the range', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const initial = { from: local(10, '09:30'), to: local(12, '18:00') };
    renderDs(<Harness onChange={onChange} initial={initial} />);
    await open(user);
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith(NONE);
  });

  it('rejects a range whose to is before from and reports the error', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDs(<Harness onChange={onChange} />);
    await open(user);
    await user.click(dayBtn(10));
    await user.click(dayBtn(10));
    setTime('From time', '12:00');
    onChange.mockClear();
    setTime('To time (exclusive)', '08:00');
    expect(onChange).not.toHaveBeenCalled();
    expect((await screen.findByRole('alert')).textContent).toMatch(/not be before/i);
    setTime('To time (exclusive)', '12:00');
    expect(onChange).toHaveBeenLastCalledWith({ from: local(10, '12:00'), to: local(10, '12:00') });
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    renderDs(<Harness onChange={vi.fn()} />);
    await open(user);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger());
  });
});

describe('DateTimeRangeFilter sync and validation', () => {
  it('re-derives the draft from value when the parent changes it', async () => {
    const user = userEvent.setup();
    const props = { label: 'Opening time', onChange: vi.fn() };
    const first = { from: local(10, '09:30'), to: local(12, '18:00') };
    const { rerender } = renderDs(<DateTimeRangeFilter {...props} value={first} />);
    rerender(
      <DsProvider>
        <DateTimeRangeFilter {...props} value={{ from: local(3, '07:15'), to: local(4, '08:45') }} />
      </DsProvider>,
    );
    await open(user);
    expect((screen.getByLabelText('From time') as HTMLInputElement).value).toBe('07:15');
    expect((screen.getByLabelText('To time (exclusive)') as HTMLInputElement).value).toBe('08:45');
  });

  it('does not emit while a time input is empty', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDs(<Harness onChange={onChange} initial={{ from: local(10, '09:30'), to: local(12, '18:00') }} />);
    await open(user);
    onChange.mockClear();
    setTime('From time', '');
    expect(onChange).not.toHaveBeenCalled();
  });
});
