import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { accessConfig, takePasswordLink } from './access/configuration.ts';
import './styles.css';

const config = accessConfig(import.meta.env.VITE_EAGLE_SUPABASE_URL, import.meta.env.VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY);
const passwordLink = takePasswordLink();
const LocalApp = lazy(async () => ({ default: (await import('./App.tsx')).App }));
const Access = lazy(async () => {
  if (typeof config === 'string') throw new Error('Invalid Eagle access configuration');
  const { createAccess } = await import('./access/Access.tsx');
  return { default: await createAccess(config, passwordLink) };
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<div className="eagle-loading" role="status" aria-label="Loading Eagle"><img src="/assets/eagle.png" alt="" /></div>}>
      {config === 'local' && !passwordLink ? <LocalApp />
        : config === 'invalid' || config === 'local' ? <main className="eagle-start" role="alert">Eagle access is not configured.</main>
        : <Access />}
    </Suspense>
  </StrictMode>,
);
