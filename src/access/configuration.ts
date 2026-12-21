export type AccessConfig = { url: string; key: string };

export function accessConfig(url?: string, key?: string): AccessConfig | 'local' | 'invalid' {
  if (url === undefined && key === undefined) return 'local';
  // Keep the new terminal isolated from the lab, even with an outdated environment file.
  const project = 'https://fbslneizynkxartimtdw.supabase.co';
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
