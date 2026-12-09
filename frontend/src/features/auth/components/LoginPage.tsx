import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ErrorAlert } from '../../../shared/components/ErrorAlert';
import { DvPasswordInput, DvTextInput } from '../../../shared/ds/inputs';
import { DvButton } from '../../../shared/ds/primitives';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { useLogin, useSession } from '../hooks/useSession';
import classes from './auth.module.css';

/** Only same-app paths are honoured, so a crafted `state.from` can never redirect off-site. */
function safeTarget(from: unknown): string {
  return typeof from === 'string' && /^\/(?![/\\])(?![^/?#]*:)/.test(from) ? from : '/';
}

export function LoginPage() {
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const login = useLogin();
  const { user } = useSession();
  const location = useLocation();
  const target = safeTarget((location.state as { from?: unknown } | null)?.from);

  if (user !== null) return <Navigate to={target} replace />;

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    login.mutate({ handle: handle.trim(), password });
  };

  return (
    <section className={classes.page} aria-labelledby="login-heading">
      <h1 id="login-heading">Sign in</h1>
      <form className={classes.form} onSubmit={submit}>
        <DvTextInput
          label="Handle"
          name="handle"
          required
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          value={handle}
          onChange={(e) => setHandle(e.currentTarget.value)}
        />
        <DvPasswordInput
          label="Password"
          name="password"
          required
          autoComplete="current-password"
          enterKeyHint="done"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
        />
        <DvButton type="submit" loading={login.isPending} disabled={login.isPending}>
          Sign in
        </DvButton>
        {login.isError ? (
          <ErrorAlert>
            {describeError(login.error)} {errorReference(login.error)}
          </ErrorAlert>
        ) : null}
      </form>
    </section>
  );
}
