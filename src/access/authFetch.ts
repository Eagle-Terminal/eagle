// Every browser request to Supabase Auth: bounded, uncached and without cookies.
export function authFetch(input: RequestInfo | URL, init?: RequestInit) {
  const timeout = AbortSignal.timeout(20_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal, cache: 'no-store', credentials: 'omit', redirect: 'error' });
}
