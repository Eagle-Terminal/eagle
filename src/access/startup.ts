// Use the existing Supabase key explicitly so the storage listener and the
// Auth client always watch the same project, even without BroadcastChannel.
export function authStorageKey(project: string) {
  return 'sb-' + new URL(project).hostname.split('.')[0] + '-auth-token';
}

// Staging can compare the old opening sequence without changing data settings.
export const controlOpening = import.meta.env?.EAGLE_ACCESS_ENV === 'staging' && typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('startup') === 'control';
