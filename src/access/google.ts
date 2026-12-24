import { createClient } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';
import { authFetch } from './authFetch.ts';
import type { AccessConfig } from './configuration.ts';
import { googleFlowStarted, GOOGLE_FLOW } from './configuration.ts';

const VERIFIER = '-code-verifier';

// Only the one-time PKCE verifier survives the trip to Google, in this tab.
// Session tokens stay in memory and never reach sessionStorage.
function flowStorage() {
  const memory = new Map<string, string>();
  return {
    getItem: (key: string) => key.endsWith(VERIFIER) ? sessionStorage.getItem(key) : memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key.endsWith(VERIFIER)) sessionStorage.setItem(key, value);
      else memory.set(key, value);
    },
    removeItem: (key: string) => {
      if (key.endsWith(VERIFIER)) sessionStorage.removeItem(key);
      else memory.delete(key);
    },
  };
}

// Separate from the regular client, whose e-mail links must keep working on
// another device, where a PKCE verifier would not exist.
function googleClient(config: AccessConfig) {
  return createClient(config.url, config.key, {
    global: { fetch: authFetch },
    auth: {
      flowType: 'pkce', detectSessionInUrl: false, autoRefreshToken: false, persistSession: true,
      storageKey: GOOGLE_FLOW, storage: flowStorage(),
    },
  }).auth;
}

export function clearGoogleFlow() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(GOOGLE_FLOW)) sessionStorage.removeItem(key);
  } catch { /* Storage is unavailable, so no flow can have been saved. */ }
}

export async function startGoogle(config: AccessConfig,
  navigate = (url: string) => window.location.assign(url)): Promise<'started' | 'unavailable' | 'failed'> {
  // Without this check a disabled provider leaves the user on a raw JSON error.
  const response = await authFetch(config.url + '/auth/v1/settings', { headers: { apikey: config.key } });
  if (!response.ok) return 'failed';
  if ((await response.json())?.external?.google !== true) return 'unavailable';
  clearGoogleFlow();
  const { data, error } = await googleClient(config).signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + '/', skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error || !data.url || !googleFlowStarted()) return 'failed';
  navigate(data.url);
  return 'started';
}

export async function finishGoogle(config: AccessConfig, code: string): Promise<Session | null> {
  try {
    const { data, error } = await googleClient(config).exchangeCodeForSession(code);
    return error ? null : data.session;
  } catch {
    return null;
  } finally {
    clearGoogleFlow();
  }
}
