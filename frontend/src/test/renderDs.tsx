import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { DsProvider } from '../shared/ds/DsProvider';

export function renderDs(ui: ReactElement): RenderResult {
  return render(<DsProvider env="test">{ui}</DsProvider>);
}
