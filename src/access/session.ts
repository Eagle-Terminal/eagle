import { authStorageKey, controlOpening, openingMark } from './startup.ts';
export { authStorageKey } from './startup.ts';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { clearAccountStorageScope, pauseAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { setAccessTokenProvider, eagleFetch } from '../eagleFetch.ts';
import { observeDeliveries } from '../monitor/delivery.ts';
import { hasVisiblePanelWindow, onPanelFocus } from './panelWindows.ts';
import type { Actor } from './actor.ts';
import type { AccessConfig } from './configuration.ts';

type AccountStatus = 'pending' | 'active' | 'suspended' | 'expired' | 'revoked' | 'uninvited';
type Account = Actor & { status: AccountStatus; expiresAt: string | null };
export type AccessState = AccountStatus | 'checking' | 'login' | 'error' | 'signingOut' | 'signedOutLocally' | 'signOutFailed';
type Auth = Pick<SupabaseClient['auth'], 'getSession' | 'onAuthStateChange' | 'signOut'>;

export async function checkAccess(session: Session, signal: AbortSignal, confirmRegistration?: () => Promise<boolean>, onMonitor?: (enabled: boolean) => void,
    opening = false): Promise<Account> {
  const options = {
    headers: { Authorization: 'Bearer ' + session.access_token },
    // The protected Preview also needs its Vercel cookie to reach the API.
    signal, mode: 'same-origin', redirect: 'error', cache: 'no-store', credentials: 'same-origin',
  } as const;
  const read = async (): Promise<Account> => {
    const response = await fetch('/api/access', opening
      ? { ...options, headers: { ...options.headers, 'X-Eagle-Opening': '1' } } : options);
    if (response.status === 401) return { id: session.user.id, status: 'expired', expiresAt: null, role: 'member' };
    if (!response.ok) throw new Error('Access unavailable');
    const { account, openingProfile } = await response.json();
    if (!account?.id || account.id !== session.user.id
      || !['owner', 'admin', 'member'].includes(account.role)
      || !['active', 'pending', 'suspended', 'expired', 'revoked', 'uninvited'].includes(account.status)
      || (account.expiresAt !== null && (typeof account.expiresAt !== 'string' || !Number.isFinite(Date.parse(account.expiresAt))))) {
      throw new Error('Invalid Eagle account');
    }
    onMonitor?.(response.headers?.get?.('X-Eagle-Monitor') === '1');
    if (opening && account.status === 'active' && (openingProfile === null ||
        (openingProfile?.id === account.id && typeof openingProfile.username === 'string'))) {
      return { ...account, openingProfile };
    }
    return account;
  };
  const account = await read();
  if (account.status !== 'uninvited') return account;
  signal.throwIfAborted();
  // Don't register an account that has left this browser while the first read
  // was pending.
  if (confirmRegistration && !await confirmRegistration()) return account;
  signal.throwIfAborted();
  // Creates a pending account for the verified session. Only an administrator
  // can approve it. The API reads the identity from the token alone.
  const response = await fetch('/api/access', {
    ...options, method: 'POST', headers: { ...options.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'register', commandId: crypto.randomUUID() }),
  });
  if (response.status === 401) return { ...account, status: 'expired' };
  if (response.status === 403) return account;
  if (!response.ok && response.status !== 409) throw new Error('Registration unavailable');
  return read();
}

function sameSession(current: Session | null, verified: Session) {
  return current?.user.id === verified.user.id && current.access_token === verified.access_token;
}

// A token rotates inside a Supabase session. A new login gets a different
// session_id, even for the same user. These claims only establish continuity
// while the previously verified token is valid. /api/access verifies the new one.
function sessionId(session: Session): string | undefined {
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(payload));
    if (claims.sub === session.user.id && typeof claims.session_id === 'string') return claims.session_id;
  } catch { return undefined; }
}

export function watchAccess(auth: Auth, config: AccessConfig, notify: (state: AccessState, actor?: Actor, email?: string) => void,
  reload = () => window.location.reload(), prepare?: () => Promise<void>) {
  const project = config.url;
  const sessionKey = authStorageKey(project);
  let checkedId: string | undefined;
  let opened = false;
  let checking: AbortController | undefined;
  let actor: Actor | undefined;
  let approved: { token: string; sessionId?: string; tokenUntil: number; accountUntil: number } | undefined;
  let disposed = false;
  let leaving = false;
  let retrySignOut = false;
  let parked = false;
  let expiry: number | undefined;
  let revision = 0;

  function lock(state: AccessState, email?: string) {
    approved = undefined;
    observeDeliveries();
    setAccessTokenProvider(null);
    if (actor && (state === 'error' || state === 'checking')) {
      // Hide and disconnect the mounted tree but retain in-memory drafts.
      pauseAccountStorageScope();
      notify(state, actor);
      return;
    }
    actor = undefined;
    window.clearTimeout(expiry);
    clearAccountStorageScope();
    notify(state, undefined, email);
  }

  function changeDocument() {
    // Never let an old module cache, chart worker or timer run for another user.
    leaving = true;
    ++revision;
    checking?.abort();
    actor = undefined;
    lock('checking');
    reload();
  }

  async function currentSession() {
    const { data, error } = await auth.getSession();
    if (error) throw error;
    return data.session;
  }

  function continuesApproval(session: Session | null) {
    if (!approved || !session || session.user?.id !== checkedId) return false;
    const now = Date.now();
    if (!(now < approved.accountUntil && now < approved.tokenUntil)) return false;
    return session.access_token === approved.token || (!!approved.sessionId && sessionId(session) === approved.sessionId);
  }

  async function check() {
    if (disposed || leaving || parked) return;
    const run = ++revision;
    checking?.abort();
    const controller = checking = new AbortController();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
      let session = await currentSession();
      if (!opened) openingMark('session');
      while (run === revision) {
        if (opened && checkedId !== session?.user.id) return changeDocument();
        if (!session) {
          checkedId = undefined;
          return lock('login');
        }
        signal.throwIfAborted();
        const verified = session;
        // A failed first check can offer Sign out. Keep any earlier displayed
        // identity until a replacement is confirmed and presented.
        checkedId ??= verified.user.id;
        let monitor = false;
        if (!opened) openingMark('request');
        const account = await checkAccess(verified, signal, async () => sameSession(await currentSession(), verified),
          enabled => { monitor = enabled; }, !opened && !controlOpening && window.location.pathname !== '/admin/monitor');
        if (run !== revision) return;
        if (!opened) openingMark('decision');
        if (account.status === 'active' && !opened && prepare) await prepare();
        if (run !== revision) return;
        signal.throwIfAborted();
        // A shared session may change without a timely auth event, including
        // while loading App. Bind the decision to the exact token we verified.
        const current = await currentSession();
        if (run !== revision) return;
        signal.throwIfAborted();
        if (!sameSession(current, verified)) {
          session = current;
          continue;
        }
        checkedId = account.id;
        if (account.status !== 'active') return lock(account.status, verified.user.email);
        observeDeliveries(monitor ? async events => {
          const result = await eagleFetch('/api/monitor', {method:'POST', headers:{'Content-Type':'application/json'},
            body:JSON.stringify({events}), signal:AbortSignal.timeout(8000)});
          return result.ok;
        } : undefined);
        if (!opened) openingMark('verified');
        return activate(account, verified);
      }
    } catch {
      if (run === revision) lock('error');
    } finally {
      if (checking === controller) checking = undefined;
    }
  }

  function activate(account: Account, verified: Session) {
    const end = account.expiresAt ? Date.parse(account.expiresAt) : Infinity;
    if (end <= Date.now()) return lock('expired');
    const alreadyActive = !!approved;
    approved = { token: verified.access_token, sessionId: sessionId(verified),
      tokenUntil: (verified.expires_at ?? 0) * 1000, accountUntil: end };
    window.clearTimeout(expiry);
    if (end - Date.now() < 2_147_483_647) {
      expiry = window.setTimeout(() => lock('expired'), end - Date.now());
    }
    // Don't invalidate pending requests on routine same-user checks.
    if (alreadyActive) {
      if (actor?.role !== account.role) notify('active', account);
      actor = account;
      return;
    }
    setAccountStorageScope(project, account.id);
    opened = true;
    actor = account;
    setAccessTokenProvider(async () => {
      if (!approved || Date.now() >= approved.accountUntil) return null;
      const current = await currentSession();
      if (!approved || Date.now() >= approved.accountUntil) return null;
      if (current?.user.id !== account.id) {
        changeDocument();
        return null;
      }
      // Keep using the verified token until the background check accepts its replacement.
      return continuesApproval(current) ? approved.token : null;
    }, config);
    notify('active', account);
  }

  async function signOut() {
    if ((leaving && !retrySignOut) || disposed) return;
    retrySignOut = false;
    leaving = true;
    const run = ++revision;
    checking?.abort();
    lock('signingOut');
    try {
      // Another tab can replace the SDK's shared session. A failed read is
      // not confirmation that the current session still belongs to us.
      const current = await currentSession();
      if (disposed) return;
      if (run !== revision) throw new Error('Shared session changed during sign-out');
      if (!current || current.user.id !== checkedId) return changeDocument();
      const { error } = await auth.signOut({ scope: 'local' });
      if (disposed) return;
      if (error) throw error;
      reload();
    } catch {
      // Local logout clears the client before contacting Auth. Never silently
      // reload or let a focus event reopen a session after a failed sign-out.
      const remaining = await currentSession().catch(() => undefined);
      if (disposed) return;
      if (remaining && remaining.user.id !== checkedId) return changeDocument();
      const cleared = remaining === null;
      retrySignOut = !cleared;
      lock(cleared ? 'signedOutLocally' : 'signOutFailed');
    }
  }

  function refresh() {
    if (!document.hidden || hasVisiblePanelWindow()) void check();
  }

  function focus() {
    // Focus and visibility often fire together. Do not cancel a decision
    // already in flight when moving between windows of the same workspace.
    if (!checking) refresh();
  }

  function pageHide(event: PageTransitionEvent) {
    if (!event.persisted || leaving) return;
    parked = true;
    ++revision;
    checking?.abort();
    lock('checking');
  }

  function pageShow(event: PageTransitionEvent) {
    // On the initial load the auth subscription already checks the session.
    // A slow subresource can delay pageshow until that request is in flight.
    if (!parked && !event.persisted) return;
    parked = false;
    refresh();
  }

  function sessionChanged() {
    if (disposed || parked) return;
    if (leaving) {
      ++revision;
      return;
    }
    if (approved) lock('checking');
    void check();
  }

  function storage(event: StorageEvent) {
    if (event.key === sessionKey && event.newValue && stillApproved()) return focus();
    if (event.key === null || event.key === sessionKey) sessionChanged();
  }

  // Check synchronously before the tab paints, even if another tab's
  // storage event has not arrived yet. Storage can never open the terminal.
  function stillApproved(eventSession?: Session) {
    try {
      const saved: Session | null = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
      return (!eventSession || sameSession(saved, eventSession)) && continuesApproval(saved);
    } catch { return false; }
  }

  function visibility() {
    if (document.hidden) return;
    if (stillApproved()) focus();
    else sessionChanged();
  }

  lock('checking');
  // Events can arrive out of order. They can close the gate, never open it.
  openingMark('watch');
  const { data: { subscription } } = auth.onAuthStateChange((event, session) => {
    // Supabase can emit both events around one renewal. Share the in-flight check.
    if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session && stillApproved(session)) focus();
    else sessionChanged();
  });
  const interval = window.setInterval(refresh, 60_000);
  const stopWatchingPanels = onPanelFocus(focus);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', pageHide);
  window.addEventListener('pageshow', pageShow);
  window.addEventListener('storage', storage);
  window.addEventListener('focus', focus);
  return {
    signOut,
    retry: () => check(),
    close() {
      disposed = true;
      ++revision;
      checking?.abort();
      window.clearTimeout(expiry);
      window.clearInterval(interval);
      stopWatchingPanels();
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
      window.removeEventListener('storage', storage);
      window.removeEventListener('focus', focus);
      approved = undefined;
      observeDeliveries();
      setAccessTokenProvider(null);
      clearAccountStorageScope();
    },
  };
}
