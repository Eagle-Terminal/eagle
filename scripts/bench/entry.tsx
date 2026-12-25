// The production bundle has no terminal without a login. This entry renders the same App in its
// local mode, loaded the same way as src/main.tsx, and is never part of the deployed build.
import { lazy, StrictMode, Suspense } from 'react';
import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles.css';

// Versions before openApp.ts import App directly, as their own src/main.tsx does.
const [openApp] = Object.values(import.meta.glob<() => Promise<ComponentType>>('../../src/openApp.ts', { eager: true, import: 'openApp' }));
const LocalApp = lazy(async () => ({ default: openApp ? await openApp() : (await import('../../src/App.tsx')).App }));
createRoot(document.getElementById('root')!).render(<StrictMode><Suspense fallback={null}><LocalApp /></Suspense></StrictMode>);
