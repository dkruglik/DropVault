import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { renderDs } from '../../test/renderDs';
import { DvMultiSelect } from './DvMultiSelect';
import { DvRangeSlider } from './DvRangeSlider';

function Multi() {
  const [value, setValue] = useState<string[]>([]);
  return <DvMultiSelect label="Categories" data={['Sneakers', 'Cards']} value={value} onChange={setValue} />;
}

describe('filter wrappers', () => {
  it('DvMultiSelect selects options and shows them as pills', async () => {
    const user = userEvent.setup();
    renderDs(<Multi />);
    await user.click(screen.getAllByLabelText('Categories')[0] as HTMLElement);
    await user.click(await screen.findByRole('option', { name: 'Cards' }));
    expect(document.querySelector('.mantine-MultiSelect-pill')?.textContent).toBe('Cards');
  });

  it('DvRangeSlider exposes two labelled thumbs with the range values', () => {
    renderDs(<DvRangeSlider label="Price" min={0} max={100} value={[10, 60]} onChange={() => undefined} />);
    const thumbs = screen.getAllByRole('slider');
    expect(thumbs.map((t) => t.getAttribute('aria-valuenow'))).toEqual(['10', '60']);
    expect(thumbs.map((t) => t.getAttribute('aria-label'))).toEqual(['Price minimum', 'Price maximum']);
  });
});
