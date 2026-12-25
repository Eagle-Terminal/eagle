// The production bundle has no terminal without a login. This entry renders the same App in its
// local mode, loaded the same way as src/main.tsx, and is never part of the deployed build.
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles.css';

const LocalApp = lazy(async () => ({ default: (await import('../../src/App.tsx')).App }));
createRoot(document.getElementById('root')!).render(<StrictMode><Suspense fallback={null}><LocalApp /></Suspense></StrictMode>);
