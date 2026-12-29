import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { env } from '@/lib/env';
import '@/styles/globals.css';

// Fail fast on malformed browser-safe VITE_* configuration.
void env;

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root container element (#root) was not found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
