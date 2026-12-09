import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';
import { MantineProvider } from '@mantine/core';
import type { ReactNode } from 'react';
import { theme } from './theme';

/** `env="test"` (tests only) renders portals inline and disables transitions. */
export function DsProvider({ children, env }: { children: ReactNode; env?: 'test' }) {
  return (
    <MantineProvider theme={theme} defaultColorScheme="light" env={env}>
      {children}
    </MantineProvider>
  );
}
