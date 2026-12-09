import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../test/fakeApi';
import { AppShell } from './AppShell';

const tree = (
  <Routes>
    <Route element={<AppShell />}>
      <Route
        index
        element={
          <>
            <h1>Drops</h1>
            <Link to="/next">Go</Link>
          </>
        }
      />
      <Route path="next" element={<h1>Next page</h1>} />
    </Route>
  </Routes>
);

describe('AppShell route changes', () => {
  it('focuses the new page heading and updates the document title', async () => {
    const user = userEvent.setup();
    renderApp(tree, fakeApi({ 'GET /api/auth/me': { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'x' } } } }), '/');
    await screen.findByRole('heading', { name: 'Drops' });
    expect(document.title).toBe('Drops · DropVault');
    await user.click(screen.getByRole('link', { name: 'Go' }));
    const heading = await screen.findByRole('heading', { name: 'Next page' });
    expect(document.activeElement).toBe(heading);
    expect(document.title).toBe('Next page · DropVault');
  });
});
