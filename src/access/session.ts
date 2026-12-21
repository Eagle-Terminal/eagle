import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import type { Actor } from './actor.ts';

type AccountStatus = 'pending' | 'active' | 'suspended' | 'expired' | 'revoked' | 'uninvited';
type Account = Actor & { status: AccountStatus; expiresAt: string | null };
export type AccessState = AccountStatus | 'checking' | 'login' | 'error' | 'signingOut';
type Auth = Pick<SupabaseClient['auth'], 'getSession' | 'onAuthStateChange' | 'signOut'>;

export async function checkAccess(session: Session, signal: AbortSignal): Promise<Account> {
  const options = {
    headers: { Authorization: 'Bearer ' + session.access_token },
    signal, mode: 'same-origin', redirect: 'error', cache: 'no-store', credentials: 'omit',
  } as const;
  const read = async (): Promise<Account> => {
    const response = await fetch('/api/access', options);
    if (response.status === 401) return { id: session.user.id, status: 'expired', expiresAt: null, role: 'member' };
    if (!response.ok) throw new Error('Access unavailable');
    const { account } = await response.json();
    if (!account?.id || account.id !== session.user.id
      || !['owner', 'admin', 'member'].includes(account.role)
      || !['active', 'pending', 'suspended', 'expired', 'revoked', 'uninvited'].includes(account.status)
      || (account.expiresAt !== null && (typeof account.expiresAt !== 'string' || !Number.isFinite(Date.parse(account.expiresAt))))) {
      throw new Error('Invalid Eagle account');
    }
    return account;
  };
  const account = await read();
  if (account.status !== 'uninvited') return account;
  // Only the API can match a verified address to a pending invitation.
  const response = await fetch('/api/access', {
    ...options, method: 'POST', headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'acceptInvite', commandId: crypto.randomUUID() }),
  });
  if (response.status === 403) return account;
  if (!response.ok && response.status !== 409) throw new Error('Invite unavailable');
  return read();
}

export function watchAccess(auth: Auth, project: string, notify: (state: AccessState, actor?: Actor) => void,
  reload = () => window.location.reload()) {
  let opened: string | undefined;
  let checking: AbortController | undefined;
  let allowed: string | undefined;
  let currentRole: Actor['role'] | undefined;
  let allowedUntil = 0;
  let disposed = false;
  let leaving = false;
  let expiry: number | undefined;
  let revision = 0;

  function lock(state: AccessState) {
    allowed = undefined;
    window.clearTimeout(expiry);
    setAccessTokenProvider(null);
    clearAccountStorageScope();
    notify(state);
  }

  async function check(next?: Session | null) {
    if (disposed || leaving) return;
    const run = ++revision;
    checking?.abort();
    const controller = checking = new AbortController();
    try {
      const session = next === undefined ? (await auth.getSession()).data.session : next;
      if (run !== revision) return;
      if (opened && opened !== session?.user.id) {
        // Old module caches, chart workers and timers must never be reused by another account.
        leaving = true;
        lock('checking');
        reload();
        return;
      }
      if (!session) return lock('login');
      const account = await checkAccess(session, AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]));
      if (run !== revision) return;
      if (account.status !== 'active') return lock(account.status);
      const end = account.expiresAt ? Date.parse(account.expiresAt) : Infinity;
      if (end <= Date.now()) return lock('expired');
      allowedUntil = end;
      window.clearTimeout(expiry);
      if (end - Date.now() < 2_147_483_647) {
        expiry = window.setTimeout(() => lock('expired'), end - Date.now());
      }
      // The fetch layer invalidates all in-flight requests when its provider changes.
      if (allowed === account.id) {
        if (currentRole !== account.role) notify('active', account);
        currentRole = account.role;
        return;
      }
      setAccountStorageScope(project, account.id);
      opened = allowed = account.id;
      currentRole = account.role;
      setAccessTokenProvider(async () => {
        if (allowed !== account.id || Date.now() >= allowedUntil) return null;
        const { data } = await auth.getSession();
        return allowed === account.id && Date.now() < allowedUntil && data.session?.user.id === account.id ? data.session.access_token : null;
      });
      notify('active', account);
    } catch {
      if (run === revision) lock('error');
    }
  }

  async function signOut() {
    if (leaving || disposed) return;
    leaving = true;
    ++revision;
    checking?.abort();
    lock('signingOut');
    try {
      const { error } = await auth.signOut({ scope: 'local' });
      if (disposed) return;
      if (error && (await auth.getSession()).data.session) throw error;
      reload();
    } catch {
      if (!disposed) {
        leaving = false;
        lock('error');
      }
    }
  }

  function refresh() {
    if (!document.hidden) void check();
  }

  function pageHide(event: PageTransitionEvent) {
    if (!event.persisted) return;
    ++revision;
    checking?.abort();
    lock('checking');
  }

  lock('checking');
  const { data: { subscription } } = auth.onAuthStateChange((_event, session) => { void check(session); });
  const interval = window.setInterval(refresh, 60_000);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pagehide', pageHide);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  return {
    signOut,
    retry: () => check(),
    close() {
      disposed = true;
      ++revision;
      checking?.abort();
      window.clearTimeout(expiry);
      window.clearInterval(interval);
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
      allowed = undefined;
      setAccessTokenProvider(null);
      clearAccountStorageScope();
    },
  };
}
