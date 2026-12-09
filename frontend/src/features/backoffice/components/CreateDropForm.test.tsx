import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { CreateDropRequestSchema } from '@dropvault/shared';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { adminDrop } from './backofficeFixtures';
import { CreateDropForm } from './CreateDropForm';

const GAMES = { 'GET /api/games': { body: { games: [{ id: 1, slug: 'astro', name: 'Astro Quest' }, { id: 2, slug: 'bolt', name: 'Bolt Racer' }] } } };

function tree() {
  return (
    <Routes>
      <Route path="/admin/drops/new" element={<CreateDropForm />} />
      <Route path="/admin" element={<p>Drops list</p>} />
    </Routes>
  );
}

async function fill(user: ReturnType<typeof userEvent.setup>, units = '50') {
  await screen.findByRole('option', { name: 'Astro Quest' });
  await user.selectOptions(screen.getByLabelText('Game'), 'Astro Quest');
  await user.type(screen.getByLabelText('Title'), '  Gold Pack ');
  await user.selectOptions(screen.getByLabelText('Category'), 'skin');
  await user.clear(screen.getByLabelText('Total units'));
  await user.type(screen.getByLabelText('Total units'), units);
  await user.type(screen.getByLabelText(/^Price/), '19.99');
  await user.clear(screen.getByLabelText('Per-player limit'));
  await user.type(screen.getByLabelText('Per-player limit'), '2');
  await user.type(screen.getByLabelText('Opens at'), '2099-12-10T10:00');
  await user.type(screen.getByLabelText('Ends at'), '2099-12-10T18:30');
}

describe('CreateDropForm (REQ-28)', () => {
  it('posts a body that satisfies the shared contract (price in minor units) and goes back to the list', async () => {
    const api = fakeApi({ ...GAMES, 'POST /api/admin/drops': { status: 201, body: { drop: adminDrop() } } });
    const user = userEvent.setup();
    renderApp(tree(), api, '/admin/drops/new');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    await screen.findByText('Drops list');
    const body = api.callsTo('POST /api/admin/drops')[0]?.body;
    expect(CreateDropRequestSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({
      gameId: 1,
      title: 'Gold Pack',
      category: 'skin',
      stockType: 'pooled',
      totalUnits: 50,
      priceMinor: 1999,
      perPlayerLimit: 2,
      opensAt: new Date('2099-12-10T10:00').toISOString(),
      endsAt: new Date('2099-12-10T18:30').toISOString(),
    });
  });

  it('rejects a numbered drop over 1000 units before any request', async () => {
    const api = fakeApi({ ...GAMES });
    const user = userEvent.setup();
    renderApp(tree(), api, '/admin/drops/new');
    await fill(user, '1001');
    await user.selectOptions(screen.getByLabelText('Stock type'), 'numbered');
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    const input = screen.getByLabelText('Total units');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toContain('1000');
    expect(api.callsTo('POST /api/admin/drops')).toHaveLength(0);
  });

});

describe('CreateDropForm validation (REQ-28)', () => {
  it('rejects an end before the start and a malformed price, focusing the first problem', async () => {
    const api = fakeApi({ ...GAMES });
    const user = userEvent.setup();
    renderApp(tree(), api, '/admin/drops/new');
    await fill(user);
    await user.clear(screen.getByLabelText(/^Price/));
    await user.type(screen.getByLabelText(/^Price/), '1.999');
    await user.clear(screen.getByLabelText('Ends at'));
    await user.type(screen.getByLabelText('Ends at'), '2099-12-10T09:00');
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    expect(screen.getByLabelText(/^Price/).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Ends at').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText(/^Price/));
    expect(api.callsTo('POST /api/admin/drops')).toHaveLength(0);
  });

  it('maps server field errors onto the inputs', async () => {
    const api = fakeApi({
      ...GAMES,
      'POST /api/admin/drops': { status: 400, body: { error: { code: 'VALIDATION_FAILED', message: 'bad', fields: ['title', 'endsAt'] } } },
    });
    const user = userEvent.setup();
    renderApp(tree(), api, '/admin/drops/new');
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    await waitFor(() => expect(screen.getByLabelText('Title').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByLabelText('Ends at').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Total units').getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByText('Drops list')).toBeNull();
  });

  it('clears a field error as soon as the value is edited', async () => {
    const api = fakeApi({ ...GAMES });
    const user = userEvent.setup();
    renderApp(tree(), api, '/admin/drops/new');
    await screen.findByRole('option', { name: 'Astro Quest' });
    await user.click(screen.getByRole('button', { name: 'Create drop' }));
    expect(screen.getByLabelText('Title').getAttribute('aria-invalid')).toBe('true');
    await user.type(screen.getByLabelText('Title'), 'x');
    expect(screen.getByLabelText('Title').getAttribute('aria-invalid')).toBeNull();
  });
});
