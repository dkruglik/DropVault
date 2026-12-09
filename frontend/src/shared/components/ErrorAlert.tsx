import type { ReactNode } from 'react';

/** An error message that takes focus when it appears, so keyboard and screen-reader users land on it. */
export function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" tabIndex={-1} ref={(el) => el?.focus()}>
      {children}
    </p>
  );
}
