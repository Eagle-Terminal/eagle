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

export function takePasswordLink() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  if (!['access_token', 'refresh_token', 'error', 'error_code'].some(key => params.has(key))) return null;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  const type = params.get('type');
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if ((type !== 'invite' && type !== 'recovery') || !access_token || !refresh_token || params.has('error') || params.has('error_code')) {
    return 'invalid' as const;
  }
  return { access_token, refresh_token };
}
