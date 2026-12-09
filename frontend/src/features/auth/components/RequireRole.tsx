import type { SessionUser } from '@dropvault/shared';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { DvButton } from '../../../shared/ds/primitives';
import { errorReference } from '../../../shared/lib/error-messages';
import { useSession } from '../hooks/useSession';

/**
 * Convenience guard only: it hides screens a role cannot use. The server enforces every permission
 * (rule 41), so nothing here is a security boundary.
 */
export function RequireRole({ role, children }: { role?: SessionUser['role']; children: ReactNode }) {
  const { user, isLoading, error, retry } = useSession();
  const location = useLocation();
  if (isLoading) return <p role="status">Checking your session…</p>;
  if (error !== null && user === null) {
    return (
      <div role="alert">
        <p>Could not check your session. {errorReference(error)}</p>
        <DvButton onClick={retry}>Try again</DvButton>
      </div>
    );
  }
  if (user === null) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (role !== undefined && user.role !== role) return <p role="alert">You do not have access to this page.</p>;
  return <>{children}</>;
}
