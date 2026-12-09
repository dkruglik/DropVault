import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DsProvider } from './shared/ds';

const container = document.getElementById('root');
if (container === null) throw new Error('Missing #root element');

createRoot(container).render(
  <StrictMode>
    <DsProvider>
      <main>
        <h1>DropVault</h1>
        <p>Placeholder page.</p>
      </main>
    </DsProvider>
  </StrictMode>,
);
