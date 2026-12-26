// Only the internal username route needs the private Preview's access cookie.
// Supabase Auth always receives credentials through its explicit headers.
export function authFetch(input: RequestInfo | URL, init?: RequestInit) {
  const timeout = AbortSignal.timeout(20_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const credentials = input === '/api/access' ? 'same-origin' : 'omit';
  return fetch(input, { ...init, signal, cache: 'no-store', credentials, redirect: 'error' });
}
