import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

function Placeholder(): JSX.Element {
  return (
    <main className="mx-auto max-w-page px-8 pt-14">
      <p className="text-xs font-semibold uppercase tracking-eyebrow text-accent">
        Concert booking
      </p>
      <h1 className="mt-2 font-heading text-4xl font-bold text-ink">
        Frontend scaffold
      </h1>
      <p className="mt-2 text-muted">UI lands in a later commit.</p>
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
