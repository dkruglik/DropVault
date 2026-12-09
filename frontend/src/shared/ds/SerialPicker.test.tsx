import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderDs } from '../../test/renderDs';
import { DsProvider } from './DsProvider';
import { SerialPicker, type SerialCell, type SerialState } from './SerialPicker';

const STATES: SerialState[] = ['free', 'reserved', 'sold', 'mine'];

function cells(count: number, stateOf: (serial: number) => SerialState = () => 'free'): SerialCell[] {
  return Array.from({ length: count }, (_, i) => ({ serial: i + 1, state: stateOf(i + 1) }));
}

function Harness({ data, max, onChange }: { data: SerialCell[]; max?: number; onChange?: (s: number[]) => void }) {
  const [selected, setSelected] = useState<number[]>([]);
  return (
    <SerialPicker
      cells={data}
      columns={10}
      selected={selected}
      maxSelection={max}
      label="Pick serials"
      onSelectionChange={(next) => {
        setSelected(next);
        onChange?.(next);
      }}
    />
  );
}

const cell = (serial: number, state: SerialState): HTMLElement => screen.getByRole('gridcell', { name: `Serial ${serial}, ${state}` });

describe('SerialPicker', () => {
  it('names each of the 4 states distinctly and exposes a labelled grid', () => {
    renderDs(<Harness data={cells(4, (s) => STATES[s - 1] ?? 'free')} />);
    expect(screen.getByRole('grid', { name: 'Pick serials' })).toBeTruthy();
    for (const [i, state] of STATES.entries()) expect(cell(i + 1, state)).toBeTruthy();
  });

  it('keeps one tab stop (roving tabindex) and moves it with the arrow keys', async () => {
    const user = userEvent.setup();
    renderDs(<Harness data={cells(30)} />);
    const tabbable = () => screen.getAllByRole('gridcell').filter((c) => c.getAttribute('tabindex') === '0');
    expect(tabbable()).toHaveLength(1);
    await user.tab();
    expect(document.activeElement).toBe(cell(1, 'free'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(cell(2, 'free'));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(cell(12, 'free'));
    await user.keyboard('{ArrowLeft}{ArrowUp}');
    expect(document.activeElement).toBe(cell(1, 'free'));
    expect(tabbable()).toEqual([cell(1, 'free')]);
  });

  it('supports Home, End, Ctrl+Home, Ctrl+End, PageUp and PageDown', async () => {
    const user = userEvent.setup();
    renderDs(<Harness data={cells(300)} />);
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}{End}');
    expect(document.activeElement).toBe(cell(10, 'free'));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(cell(1, 'free'));
    await user.keyboard('{PageDown}');
    expect(document.activeElement).toBe(cell(101, 'free'));
    await user.keyboard('{PageUp}');
    expect(document.activeElement).toBe(cell(1, 'free'));
    await user.keyboard('{Control>}{End}{/Control}');
    expect(document.activeElement).toBe(cell(300, 'free'));
    await user.keyboard('{Control>}{Home}{/Control}');
    expect(document.activeElement).toBe(cell(1, 'free'));
  });

  it('renders 300 cells', () => {
    renderDs(<Harness data={cells(300)} />);
    expect(screen.getAllByRole('gridcell')).toHaveLength(300);
  });

});

describe('SerialPicker selection', () => {
  it('toggles only free or mine cells with Space and reflects aria-selected', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderDs(<Harness data={cells(4, (s) => STATES[s - 1] ?? 'free')} onChange={onChange} />);
    await user.tab();
    await user.keyboard(' ');
    expect(cell(1, 'free').getAttribute('aria-selected')).toBe('true');
    expect(onChange).toHaveBeenLastCalledWith([1]);
    await user.keyboard('{ArrowRight} ');
    expect(cell(2, 'reserved').getAttribute('aria-selected')).toBeNull();
    await user.keyboard('{ArrowRight} ');
    expect(cell(3, 'sold').getAttribute('aria-selected')).toBeNull();
    await user.keyboard('{ArrowRight} ');
    expect(cell(4, 'mine').getAttribute('aria-selected')).toBe('true');
    expect(onChange).toHaveBeenLastCalledWith([1, 4]);
    await user.keyboard(' ');
    expect(cell(4, 'mine').getAttribute('aria-selected')).toBe('false');
  });

  it('does not select beyond maxSelection but still allows deselecting', async () => {
    const user = userEvent.setup();
    renderDs(<Harness data={cells(5)} max={2} />);
    await user.click(cell(1, 'free'));
    await user.click(cell(2, 'free'));
    await user.click(cell(3, 'free'));
    expect(cell(3, 'free').getAttribute('aria-selected')).toBe('false');
    await user.click(cell(1, 'free'));
    await user.click(cell(3, 'free'));
    expect(cell(3, 'free').getAttribute('aria-selected')).toBe('true');
  });

});

describe('SerialPicker edge cases', () => {
  it('keeps one tab stop when the cells shrink below the active index', async () => {
    const user = userEvent.setup();
    const { rerender } = renderDs(<Harness data={cells(30)} />);
    await user.tab();
    await user.keyboard('{Control>}{End}{/Control}');
    rerender(
      <DsProvider>
        <Harness data={cells(5)} />
      </DsProvider>,
    );
    const tabbable = screen.getAllByRole('gridcell').filter((c) => c.getAttribute('tabindex') === '0');
    expect(tabbable).toEqual([cell(5, 'free')]);
  });

  it('PageDown keeps the column and clamps to the last cell on a short last row', async () => {
    const user = userEvent.setup();
    renderDs(<Harness data={cells(25)} />);
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}{PageDown}');
    expect(document.activeElement).toBe(cell(23, 'free'));
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}{PageUp}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{PageDown}');
    expect(document.activeElement).toBe(cell(25, 'free'));
  });
});
