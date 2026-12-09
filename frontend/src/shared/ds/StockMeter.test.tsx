import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderDs } from '../../test/renderDs';
import { DsProvider } from './DsProvider';
import { StockMeter } from './StockMeter';

const segs = (): HTMLElement[] => ['available', 'reserved', 'sold'].map((k) => screen.getByTestId(`stock-${k}`));

describe('StockMeter', () => {
  it('always renders the same three segments in a fixed order with proportional widths', () => {
    renderDs(<StockMeter available={5} reserved={3} sold={2} />);
    expect(segs().map((s) => s.style.width)).toEqual(['50%', '30%', '20%']);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Stock: 5 available, 3 reserved, 2 sold of 10');
  });

  it('keeps the same elements and layout on update (no jump)', () => {
    const { rerender } = renderDs(<StockMeter available={5} reserved={3} sold={2} />);
    const before = segs();
    const track = screen.getByTestId('stock-track');
    const height = track.style.height;
    rerender(<DsProvider><StockMeter available={0} reserved={0} sold={10} /></DsProvider>);
    segs().forEach((s, i) => expect(s).toBe(before[i]));
    expect(segs().map((s) => s.style.width)).toEqual(['0%', '0%', '100%']);
    expect(screen.getByTestId('stock-track')).toBe(track);
    expect(track.style.height).toBe(height);
    expect(screen.getByTestId('stock-legend').children).toHaveLength(3);
  });

  it('renders an empty track when total is zero', () => {
    renderDs(<StockMeter available={0} reserved={0} sold={0} />);
    expect(segs().map((s) => s.style.width)).toEqual(['0%', '0%', '0%']);
  });

  it('shows a swatch with a distinct non-colour pattern per legend entry', () => {
    renderDs(<StockMeter available={1} reserved={1} sold={1} />);
    const patterns = ['available', 'reserved', 'sold'].map((k) => screen.getByTestId(`stock-swatch-${k}`).getAttribute('data-pattern'));
    expect(new Set(patterns).size).toBe(3);
  });
});
