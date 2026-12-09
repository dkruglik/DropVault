import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useSearchParams } from 'react-router';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { parseFilters, toSearchParams } from '../catalogParams';
import { CatalogFilters } from './CatalogFilters';

const GAMES = [
  { id: 1, slug: 'astro', name: 'Astro Quest' },
  { id: 2, slug: 'neon', name: 'Neon Racer' },
];

function Harness() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  return (
    <>
      <CatalogFilters games={GAMES} value={parseFilters(params)} onChange={(next) => setParams(toSearchParams(next))} />
      <output data-testid="search">{location.search}</output>
    </>
  );
}

/** Mantine labels both the input and its listbox; the input comes first. */
const field = (label: string): HTMLInputElement => screen.getAllByLabelText(label)[0] as HTMLInputElement;

const urlParams = (): URLSearchParams => new URLSearchParams(screen.getByTestId('search').textContent ?? '');

describe('CatalogFilters', () => {
  it('shows the filters that are in the URL', () => {
    renderApp(<Harness />, fakeApi({}), '/?q=gold&category=skin&state=live&priceMin=1000&priceMax=5000');
    expect(field('Search').value).toBe('gold');
    expect(field('Category').value).toBe('Skin');
    expect(field('Drop state').value).toBe('Live');
    expect(screen.getByText('$10 – $50')).toBeTruthy();
  });

  it('writes combined filters to the URL and drops the page', async () => {
    const user = userEvent.setup();
    renderApp(<Harness />, fakeApi({}), '/?page=3');
    await user.type(field('Search'), 'gold');
    await user.click(field('Category'));
    await user.click(await screen.findByRole('option', { name: 'Bundle' }));
    await user.click(field('Drop state'));
    await user.click(await screen.findByRole('option', { name: 'Upcoming' }));
    const params = urlParams();
    expect(Object.fromEntries(params)).toEqual({ q: 'gold', category: 'bundle', state: 'upcoming' });
  });

  it('keeps several games as repeated gameIds params', async () => {
    const user = userEvent.setup();
    renderApp(<Harness />, fakeApi({}), '/?q=x');
    await user.click(field('Games'));
    await user.click(await screen.findByRole('option', { name: 'Astro Quest' }));
    await user.click(await screen.findByRole('option', { name: 'Neon Racer' }));
    expect(urlParams().getAll('gameIds')).toEqual(['1', '2']);
    expect(urlParams().get('q')).toBe('x');
  });

  it('round-trips every filter between state and URL', () => {
    const search =
      'q=gold&gameIds=1&gameIds=2&category=skin&state=live&priceMin=500&priceMax=900&opensFrom=2026-12-09T10%3A00%3A00.000Z&opensTo=2026-12-10T10%3A00%3A00.000Z&sort=price_asc&page=2';
    expect(toSearchParams(parseFilters(new URLSearchParams(search))).toString()).toBe(search);
  });

  it('ignores unknown values instead of passing them to the API', () => {
    const state = parseFilters(new URLSearchParams('category=nope&state=x&priceMin=-1&page=0&gameIds=a'));
    expect(toSearchParams(state).toString()).toBe('');
  });

  it('clears all filters', async () => {
    const user = userEvent.setup();
    renderApp(<Harness />, fakeApi({}), '/?q=gold&state=live');
    await user.click(within(screen.getByRole('form', { name: 'Filter drops' })).getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('search').textContent).toBe('');
  });
});
