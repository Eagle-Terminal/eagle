// The anonymous terminal keeps the original fetch behaviour until access is configured.
// Once a session has existed, clearing it must not allow stale workers to fall back.
type TokenProvider = () => Promise<string | null>;
let provider: TokenProvider | null | undefined;

export function setAccessTokenProvider(next: TokenProvider | null) {
  provider = next;
}

export function hasAccessSession() {
  return typeof provider === 'function';
}

export function eagleFetch(path: string, init?: RequestInit): Promise<Response> {
  const session = provider;
  if (session === undefined) return fetch(path, init);
  if (!session || !/^\/api\/[a-z0-9-]+(?:\?[^#]*)?$/.test(path)) {
    return Promise.reject(new Error('Invalid Eagle API request'));
  }
  return session().then(async token => {
    if (!token || session !== provider) throw new Error('Eagle session changed');
    init?.signal?.throwIfAborted();
    const headers = new Headers(init?.headers);
    headers.set('Authorization', 'Bearer ' + token);
    const response = await fetch(path, { ...init, headers, redirect: 'error', cache: 'no-store', credentials: 'omit' });
    if (session !== provider) throw new Error('Eagle session changed');
    return response;
  });
}
