import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { accessConfig, takeAuthLink } from './access/configuration.ts';
import { openApp } from './openApp.ts';
import './styles.css';

const config = accessConfig(
  import.meta.env.VITE_EAGLE_SUPABASE_URL, import.meta.env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY,
  import.meta.env.EAGLE_ACCESS_ENV, import.meta.env.EAGLE_STAGING_PROJECT_REF,
);
const local = config === 'local' && import.meta.env.DEV && ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname);
const journalLink = new URLSearchParams(window.location.hash.slice(1)).get('journal-share');
const authLink = takeAuthLink();
const JournalGuest = lazy(() => import('./dashboard/JournalGuest.tsx'));
const LocalApp = lazy(async () => ({ default: await openApp() }));
const Access = lazy(async () => {
  if (typeof config === 'string') throw new Error('Invalid Eagle access configuration');
  const { createAccess } = await import('./access/Access.tsx');
  return { default: await createAccess(config, authLink) };
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<div className="eagle-loading" role="status" aria-label="Loading Eagle"><img src="/assets/eagle.png" alt="" /></div>}>
      {journalLink !== null && typeof config !== 'string' ? <JournalGuest config={config} link={journalLink} />
        : local && !authLink ? window.location.pathname === '/admin/monitor'
        ? <main className="eagle-start">O Monitor exige acesso administrativo.</main> : <LocalApp />
        : config === 'invalid' || config === 'local' ? <main className="eagle-start" role="alert">Eagle access is not configured.</main>
        : <Access />}
    </Suspense>
  </StrictMode>,
);
