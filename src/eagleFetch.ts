import type { AccessConfig } from './access/configuration.ts';

// The anonymous terminal keeps the original fetch behaviour until access is configured.
// Once a session has existed, clearing it must not allow stale workers to fall back.
type TokenProvider = () => Promise<string | null>;
let provider: TokenProvider | null | undefined;
let project: AccessConfig | undefined;

export function setAccessTokenProvider(next: TokenProvider | null, config?: AccessConfig) {
  provider = next;
  project = next ? config : undefined;
}

/** Identity of the current session, to discard what an earlier one read. */
export const accessSession = (): unknown => provider;

export function hasAccessSession() {
  return typeof provider === 'function';
}

export function eagleFetch(path: string, init?: RequestInit): Promise<Response> {
  const session = provider;
  if (session === undefined) return fetch(path, init);
  if (!session || !/^\/api\/[a-z0-9-]+(?:\?[^#]*)?$/.test(path)) {
    return Promise.reject(new Error('Invalid Eagle API request'));
  }
  return authorizedFetch(session, path, init);
}

const teamProcedures = new Set([
  'eagle_team_profile', 'eagle_team_set_username', 'eagle_team_find_username', 'eagle_team_state',
  'eagle_team_messages', 'eagle_team_command', 'eagle_team_thesis_reviews', 'eagle_team_journal_shares',
]);

// Only the approved IAM session can reach Team. Never accept a URL or token
// from a caller, or read a second Supabase session from browser storage.
export function eagleTeamFetch(name: string, args?: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  if (!provider || !project || !teamProcedures.has(name)) {
    return Promise.reject(new Error('Invalid Eagle Team request'));
  }
  const timeout = AbortSignal.timeout(20_000);
  return authorizedFetch(provider, project.url + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: project.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args ?? {}), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

const libraryReads = new Set([
  'library_publications', 'library_releases', 'library_latest', 'library_sources',
  'library_comments', 'library_follows', 'library_favorites',
]);
const libraryWrites = new Set(['library_comments', 'library_follows', 'library_favorites']);
const libraryCalls = new Set(['library_my_projects', 'library_counts', 'library_authors', 'library_publish']);

// Use the existing verified session and the project's publishable key. Only
// the approved catalog operations are reachable here, never a caller's URL.
export function eagleLibraryFetch(target: string, method: 'GET' | 'DELETE' | 'POST',
  query: Record<string, string>, data?: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const rpc = libraryCalls.has(target);
  if (!provider || !project || (rpc ? method !== 'POST' :
      !(method === 'GET' ? libraryReads : libraryWrites).has(target))) {
    return Promise.reject(new Error('Invalid Eagle Library request'));
  }
  const path = project.url + '/rest/v1/' + (rpc ? 'rpc/' : '') + target;
  const timeout = AbortSignal.timeout(20_000);
  return authorizedFetch(provider, path + '?' + new URLSearchParams(query), {
    method, headers: { apikey: project.key, 'Content-Type': 'application/json' },
    body: method === 'POST' ? JSON.stringify(data ?? {}) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

// A failed session read is equivalent to a missing token. Keep network errors
// outside this catch so the monitor still sees genuine provider failures.
async function readAccessToken(session: TokenProvider) {
  try { return await session(); }
  catch { return null; }
}

function authorizedFetch(session: TokenProvider, path: string, init?: RequestInit) {
  return readAccessToken(session).then(async token => {
    if (!token || session !== provider) throw new Error('Eagle session changed');
    init?.signal?.throwIfAborted();
    const headers = new Headers(init?.headers);
    headers.set('Authorization', 'Bearer ' + token);
    const internal = path.startsWith('/api/');
    if (import.meta.env?.EAGLE_ACCESS_ENV === 'staging' && typeof window !== 'undefined' &&
        path.startsWith('/api/chart-history?')) {
      const mode = new URLSearchParams(window.location.search).get('eaglePerf');
      if (mode === 'base' || mode === 'on' || mode === 'origin' || mode === 'probe') {
        headers.set('X-Eagle-Perf', '1');
        if (mode === 'origin' || mode === 'base') {
          headers.set('X-Eagle-Origin', '1');
          headers.set('X-Eagle-Standard', '1');
        }
      }
    }
    const response = await fetch(path, {
      ...init, headers, redirect: 'error', cache: 'no-store',
      mode: internal ? 'same-origin' : 'cors',
      credentials: internal ? 'same-origin' : 'omit',
    });
    if (session !== provider) throw new Error('Eagle session changed');
    return response;
  });
}
