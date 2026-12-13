import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

function Placeholder(): JSX.Element {
  return (
    <main style={{ fontFamily: 'system-ui', padding: 32 }}>
      <h1>Concert Booking</h1>
      <p>Frontend scaffold. UI lands in a later commit.</p>
    </main>
  );
}

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing #root');
createRoot(rootEl).render(
  <StrictMode>
    <Placeholder />
  </StrictMode>,
);
