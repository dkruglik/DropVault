import { useRef } from 'react';
import { Link, Outlet } from 'react-router';
import { useRouteAnnouncement } from './useRouteAnnouncement';
import { DvButton } from '../shared/ds/primitives';
import { useLogout, useSession } from '../features/auth/hooks/useSession';
import classes from './app.module.css';

export function AppShell() {
  const main = useRef<HTMLElement>(null);
  useRouteAnnouncement(main);
  const { user } = useSession();
  const logout = useLogout();
  return (
    <div className={classes.shell}>
      <header className={classes.header}>
        <Link to="/" className={classes.brand}>
          DropVault
        </Link>
        <nav aria-label="Main" className={classes.nav}>
          <Link to="/">Drops</Link>
          {user === null ? (
            <Link to="/login">Sign in</Link>
          ) : (
            <>
              <Link to="/purchases">My purchases</Link>
              {user.role === 'admin' ? <Link to="/admin">Back office</Link> : null}
              <span>{user.displayName}</span>
              <DvButton variant="default" size="xs" loading={logout.isPending} onClick={() => logout.mutate()}>
                Sign out
              </DvButton>
            </>
          )}
        </nav>
      </header>
      <main ref={main} className={classes.main}>
        <Outlet />
      </main>
    </div>
  );
}
