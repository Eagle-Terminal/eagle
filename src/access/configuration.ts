export type AccessConfig = { url: string; key: string };

const CORE = 'fbslneizynkxartimtdw';
const RESERVED = new Set([CORE, 'tvrkpoulnyyjlhfgraeh', 'skiyoymazgsedmpprfar']);

// Shared by the browser and the API. Staging trusts a single independently
// configured project ref, never a project inferred from the submitted URL.
export function accessConfig(url?: string, key?: string, environment?: string, stagingRef?: string): AccessConfig | 'local' | 'invalid' {
  if (environment === 'local' && url === undefined && key === undefined && stagingRef === undefined) return 'local';
  let ref: string;
  if (environment === 'production' && stagingRef === undefined) ref = CORE;
  else if (environment === 'staging' && stagingRef && /^[a-z0-9]{20}$/.test(stagingRef) && !RESERVED.has(stagingRef)) ref = stagingRef;
  else return 'invalid';
  const project = 'https://' + ref + '.supabase.co';
  if ((url !== project && url !== project + '/') || !key || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return 'invalid';
  return { url: project, key };
}

export const GOOGLE_FLOW = 'eagle-google';

export function googleFlowStarted() {
  try {
    return sessionStorage.getItem(GOOGLE_FLOW + '-code-verifier') !== null;
  } catch {
    return false;
  }
}

type Tokens = { access_token: string; refresh_token: string };
export type AuthLink = null | 'invalid'
  | { kind: 'password' | 'confirmed'; tokens: Tokens }
  | { kind: 'google'; code: string } | { kind: 'googleFailed' };

const returned = ['access_token', 'refresh_token', 'code', 'error', 'error_code', 'error_description'];

// Read the return from an Auth e-mail or from Google once, and remove it from
// the address bar and history before anything else can run.
export function takeAuthLink(): AuthLink {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  const code = query.get('code');
  const error = hash.get('error_code') ?? hash.get('error') ?? query.get('error_code') ?? query.get('error');
  // Auth reports errors in both places. Codes arrive in the query, tokens in the hash.
  const inHash = returned.some(key => key !== 'code' && hash.has(key));
  const inQuery = ['code', 'error', 'error_code'].some(key => query.has(key));
  if (!inHash && !inQuery) return null;
  if (inQuery) for (const key of returned) query.delete(key);
  const search = inQuery ? (query.size ? '?' + query : '') : window.location.search;
  window.history.replaceState(window.history.state, '', window.location.pathname + search + (inHash ? '' : window.location.hash));

  const google = googleFlowStarted();
  if (error !== null) return google && error !== 'otp_expired' ? { kind: 'googleFailed' } : 'invalid';
  const access_token = hash.get('access_token');
  const refresh_token = hash.get('refresh_token');
  if (inHash) {
    const type = hash.get('type');
    if (!access_token || !refresh_token) return 'invalid';
    if (type === 'invite' || type === 'recovery') return { kind: 'password', tokens: { access_token, refresh_token } };
    return type === 'signup' ? { kind: 'confirmed', tokens: { access_token, refresh_token } } : 'invalid';
  }
  // A code is useful only to the tab holding the matching verifier.
  return google && code ? { kind: 'google', code } : 'invalid';
}
