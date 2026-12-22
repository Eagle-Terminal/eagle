import { Activity, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { FormEvent, ReactNode } from 'react';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clearAccountStorageScope, storageGeneration } from '../accountStorage.ts';
import { authStorageKey, watchAccess } from './session.ts';
import type { AccessState } from './session.ts';
import type { AccessConfig, takePasswordLink } from './configuration.ts';
import { AccessActor } from './actor.ts';
import type { Actor } from './actor.ts';
import { changePassword, PasswordChange } from './PasswordSettings.tsx';
import './access.css';

type Auth = SupabaseClient['auth'];
type Terminal = typeof import('../App.tsx').App;

function Page({ children }: { children: ReactNode }) {
  return <main className="eagle-start eagle-access">
    <div>
      <h1>
        <img className="brand-eagle" src="/assets/eagle.png" alt="" />
        <img className="brand-wordmark" src="/assets/eagle-wordmark.svg" alt="Eagle" />
      </h1>
      {children}
    </div>
  </main>;
}

function Credentials({ auth, setup }: { auth: Auth; setup?: { email: string; accept: () => Promise<void> } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reset, setReset] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (setup && password !== form.get('confirm')) return setError('The passwords do not match.');
    setBusy(true);
    setError('');
    try {
      if (reset) {
        const { error } = await auth.resetPasswordForEmail(String(form.get('email')).trim(), {
          redirectTo: window.location.origin + '/',
        });
        if (error) setError('Could not send the reset link. Try again.');
        else setSent(true);
      } else if (setup) {
        const { error } = await auth.updateUser({ password });
        if (error) return setError('Could not set your password. Choose a stronger password or request a new link.');
        await setup.accept();
      } else {
        const { error } = await auth.signInWithPassword({ email: String(form.get('email')).trim(), password });
        if (error) setError('Could not sign in. Check your email and password.');
      }
    } catch {
      setError('Could not connect to Eagle. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <Page>
    <form onSubmit={submit}>
      {setup
        ? <p>{setup.email}</p>
        : <label>Email<input required type="email" name="email" autoComplete="username" /></label>}
      {!reset && <label>{setup ? 'New password' : 'Password'}
        <input required type="password" name="password" autoComplete={setup ? 'new-password' : 'current-password'} />
      </label>}
      {setup && <label>Confirm password<input required type="password" name="confirm" autoComplete="new-password" /></label>}
      {error && <p role="alert">{error}</p>}
      {sent && <p role="status">If an account exists for this address, check your email for a reset link.</p>}
      <button className="settings-button account-primary" disabled={busy || sent}>
        {setup ? 'Set password' : reset ? 'Send reset link' : 'Sign in'}
      </button>
      {!setup && <button className="settings-button" type="button" disabled={busy} onClick={() => {
        setError('');
        setSent(false);
        setReset(!reset);
      }}>{reset ? 'Back to sign in' : 'Forgot password'}</button>}
    </form>
  </Page>;
}

const notices = {
  pending: 'Your account is waiting for approval.',
  suspended: 'Your access has been suspended.',
  expired: 'Your access or session has expired.',
  revoked: 'Your access has been revoked.',
  uninvited: 'An invitation is required to access Eagle.',
  checking: 'Checking access…',
  signingOut: 'Signing out…',
  signedOutLocally: 'Signed out on this device. Eagle could not confirm that the session ended on the server.',
  signOutFailed: 'Eagle is locked. Could not confirm sign-out on this device. Please try signing out again.',
  error: 'Could not verify access. Check your connection and try again.',
};

export function TerminalAccess({ auth, config, isolated }: { auth: Auth; config: AccessConfig; isolated: () => Auth }) {
  const [{ state, actor, App }, setState] = useState<{ state: AccessState; actor?: Actor; App?: Terminal }>({ state: 'checking' });
  const session = useRef<ReturnType<typeof watchAccess> | null>(null);
  useEffect(() => {
    let App: Terminal | undefined;
    const watcher = watchAccess(auth, config, (state, actor) => {
      const update = () => setState({ state, actor, App });
      // Apply the gate before the next paint, including the back/forward cache.
      if (App) flushSync(update);
      else update();
    }, undefined, async () => { App = (await import('../App.tsx')).App; });
    session.current = watcher;
    return () => { watcher.close(); session.current = null; };
  }, [auth, config]);
  useEffect(() => {
    if (state !== 'active') document.title = 'Eagle Terminal';
  }, [state]);

  if (state === 'login') return <Credentials auth={auth} />;
  if (state === 'signedOutLocally') return <Page>
    <p role="alert">{notices[state]}</p>
    <a className="settings-button account-primary" href="/">Return to sign in</a>
  </Page>;
  if (state === 'signOutFailed') return <Page>
    <p role="alert">{notices[state]}</p>
    <button className="settings-button" onClick={() => session.current?.signOut()}>Retry sign out</button>
  </Page>;
  return <>
    {App && actor && <Activity mode={state === 'active' ? 'visible' : 'hidden'}>
      <AccessActor value={actor}>
        <PasswordChange value={async (current, next) => {
          const result = await changePassword(auth, isolated, actor.id, current, next);
          if (result === 'updated' && (await auth.getSession()).data.session?.user.id === actor.id) await session.current?.signOut();
          return result;
        }}>
          <App key={storageGeneration()} onSignOut={() => { void session.current?.signOut(); }} />
        </PasswordChange>
      </AccessActor>
    </Activity>}
    {state !== 'active' && <Page>
      <p role="status">{notices[state]}</p>
      {state !== 'checking' && state !== 'signingOut' && <div className="eagle-access-actions">
        <button className="settings-button" onClick={() => session.current?.signOut()}>Sign out</button>
        <button className="settings-button account-primary" onClick={() => session.current?.retry()}>Retry</button>
      </div>}
    </Page>}
  </>;
}

function InvalidLink() {
  return <Page>
    <p role="alert">This link could not be verified. Request a new link.</p>
    <a className="settings-button account-primary" href="/">Back to Eagle</a>
  </Page>;
}

// Run once, outside React's render/effect cycles. Never apply a password link to a
// previously saved session, even when another account signs in on a different tab.
export async function createAccess(config: AccessConfig, link: ReturnType<typeof takePasswordLink>) {
  clearAccountStorageScope();
  if (link === 'invalid') return InvalidLink;
  const global = {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const timeout = AbortSignal.timeout(20_000);
      const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
      return fetch(input, { ...init, signal, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    },
  };
  const regular = () => createClient(config.url, config.key, {
    global, auth: { detectSessionInUrl: false, storageKey: authStorageKey(config.url) },
  }).auth;
  const isolated = () => createClient(config.url, config.key, {
    global,
    auth: { detectSessionInUrl: false, persistSession: false, autoRefreshToken: false, storageKey: crypto.randomUUID() },
  }).auth;
  if (!link) {
    const auth = regular();
    return function Login() { return <TerminalAccess auth={auth} config={config} isolated={isolated} />; };
  }

  const auth = isolated();
  try {
    const { data, error } = await auth.setSession(link);
    const email = data.user?.email;
    if (error || !email) return InvalidLink;
    const accept = async () => {
      const current = (await auth.getSession()).data.session;
      if (!current || (await regular().setSession(current)).error) throw new Error('Session unavailable');
      window.location.replace('/');
    };
    return function PasswordSetup() { return <Credentials auth={auth} setup={{ email, accept }} />; };
  } catch {
    return InvalidLink;
  }
}
