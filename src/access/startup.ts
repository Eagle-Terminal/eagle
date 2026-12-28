// Use the existing Supabase key explicitly so the storage listener and the
// Auth client always watch the same project, even without BroadcastChannel.
export function authStorageKey(project: string) {
  return 'sb-' + new URL(project).hostname.split('.')[0] + '-auth-token';
}

// Staging can compare the old opening sequence without changing data settings.
function openingOptions() {
  if (import.meta.env?.EAGLE_ACCESS_ENV !== 'staging' || typeof window === 'undefined') return {};
  const options = new URLSearchParams(window.location.search);
  return { mode: options.get('startup'), tracing: options.get('eaglePerf') === 'on' && options.has('detail') };
}
const { mode, tracing } = openingOptions();
export const controlOpening = mode === 'control';
export const lazyOpening = mode === 'lazy';

// Keep only the first occurrence, even if the session is refreshed later.
export function openingMark(step: 'entry' | 'imports' | 'accessCode' | 'client' | 'watch' | 'session' | 'request' |
    'decision' | 'appCode' | 'verified' | 'layout' | 'chart') {
  if (!tracing) return;
  const name = 'eagle:' + step;
  if (!performance.getEntriesByName(name, 'mark').length) performance.mark(name);
}
