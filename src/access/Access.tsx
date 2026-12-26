import { Activity, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Eye, EyeOff } from 'lucide-react';
import { EagleLoading } from '../EagleLoading.tsx';
import type { FormEvent, ReactNode } from 'react';
import { createClient } from '@supabase/supabase-js';
import type { AuthError, SupabaseClient } from '@supabase/supabase-js';
import { clearAccountStorageScope, storageGeneration } from '../accountStorage.ts';
import { authStorageKey, watchAccess } from './session.ts';
import type { AccessState } from './session.ts';
import type { AccessConfig, AuthLink } from './configuration.ts';
import { authFetch } from './authFetch.ts';
import { normalizeTeamUsername } from '../dashboard/teams.ts';
import { clearGoogleFlow, finishGoogle, startGoogle } from './google.ts';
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

function CredentialsPage({ title, children }: { title: string; children: ReactNode }) {
  return <>
    <header className="topbar">
      <div className="brand">
        <img className="brand-eagle" src="/assets/eagle.png" alt="" />
        <img className="brand-wordmark" src="/assets/eagle-wordmark.svg" alt="Eagle" />
      </div>
    </header>
    <main className="eagle-start eagle-access access-credentials">
      <div>
        <h1 id="access-title">{title}</h1>
        {children}
      </div>
    </main>
  </>;
}

const MIN_PASSWORD = 8;
const googleNotices = {
  unavailable: 'Google sign-in is not available yet.',
  failed: 'Could not sign in with Google. Please try again.',
};

function hasSavedSession(project: string) {
  try { return localStorage.getItem(authStorageKey(project)) !== null; } catch { return false; }
}

function PasswordFields({ label }: { label: string }) {
  return <>
    <label>{label}<input required type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} /></label>
    <label>Confirm password<input required type="password" name="confirm" autoComplete="new-password" minLength={MIN_PASSWORD} /></label>
  </>;
}

function isRateLimit(error: AuthError) {
  return error.status === 429 || Boolean(error.code?.endsWith('_rate_limit'));
}

const RATE_LIMIT = 'Too many attempts. Wait a few minutes and try again.';

function PasswordSetup({ auth, email, confirmed, accept }: { auth: Auth; email: string; confirmed: boolean; accept: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (password !== form.get('confirm')) return setError('The passwords do not match.');
    setBusy(true);
    setError('');
    try {
      const { error } = await auth.updateUser({ password });
      if (error) setError('Could not set your password. Choose a stronger password or request a new link.');
      else await accept();
    } catch {
      setError('Could not connect to Eagle. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <CredentialsPage title={confirmed ? 'Create your password' : 'Set your password'}>
    <form onSubmit={submit} aria-labelledby="access-title">
      {confirmed && <p role="status">Email confirmed. Choose a password to finish creating your account.</p>}
      <p>{email}</p>
      <PasswordFields label="New password" />
      {error && <p role="alert">{error}</p>}
      <button className="settings-button account-primary" disabled={busy}>Set password</button>
    </form>
  </CredentialsPage>;
}

const submitLabels = { signIn: 'Sign in', signUp: 'Create account', reset: 'Send reset link' };
const titles = { signIn: 'Sign in to Eagle', signUp: 'Create your account', reset: 'Reset your password' };

function SignInPassword({ busy, reset }: { busy: boolean; reset: () => void }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return <div className="access-password-field">
    <div className="access-password-label">
      <label htmlFor="access-password">Password</label>
      <button className="access-link" type="button" disabled={busy} onClick={reset}>Forgot password?</button>
    </div>
    <div className="access-password">
      <input id="access-password" type={visible ? 'text' : 'password'} required name="password"
        autoComplete="current-password" />
      <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
        onClick={() => setVisible(value => !value)}>
        <Icon size={15} aria-hidden="true" />
      </button>
    </div>
  </div>;
}

function GoogleMark() {
  return <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.05-3.71 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.85A11 11 0 0 0 12 23Z" />
    <path fill="#FBBC05" d="M5.84 14.1a6.63 6.63 0 0 1 0-4.2V7.05H2.15a11 11 0 0 0 0 9.9Z" />
    <path fill="#EA4335" d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.85 6.05L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z" />
  </svg>;
}

function Credentials({ auth, config, problem = '' }: { auth: Auth; config: AccessConfig; problem?: string }) {
  const [mode, setMode] = useState<keyof typeof submitLabels>('signIn');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(problem);
  const [notice, setNotice] = useState('');
  const [unconfirmed, setUnconfirmed] = useState('');
  const identifierInput = useRef<HTMLInputElement>(null);
  const redirect = window.location.origin + '/';

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    setUnconfirmed('');
    try {
      await operation();
    } catch {
      setError('Could not connect to Eagle. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function signIn(identifier: string, password: string) {
    if (identifier.startsWith('@') || !identifier.includes('@')) {
      const badCredentials = 'Could not sign in. Check your username and password.';
      const username = normalizeTeamUsername(identifier);
      if (!username) return setError(badCredentials);
      const response = await authFetch('/api/access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Eagle-Sign-In': 'username' },
        body: JSON.stringify({ username, password }),
      });
      if (response.status === 429) return setError(RATE_LIMIT);
      if (response.status >= 500) return setError('Username sign-in is unavailable. Try signing in with your email.');
      if (!response.ok) return setError(badCredentials);
      const { access_token, refresh_token } = await response.json();
      if (typeof access_token !== 'string' || typeof refresh_token !== 'string' || !access_token || !refresh_token)
        return setError(badCredentials);
      const { error } = await auth.setSession({ access_token, refresh_token });
      if (error) setError(badCredentials);
      return;
    }
    const email = identifier;
    const { error } = await auth.signInWithPassword({ email, password });
    if (!error) return;
    if (error.code === 'email_not_confirmed') {
      setUnconfirmed(email);
      setError('Confirm your email address before signing in. Check your inbox for the link.');
    } else setError(isRateLimit(error) ? RATE_LIMIT : 'Could not sign in. Check your email and password.');
  }

  async function signUp(email: string) {
    // The person chooses a password only after opening the link. Auth requires
    // one here, so send a throwaway: the database discards it on confirmation.
    const password = crypto.randomUUID() + 'Aa1!';
    const { error } = await auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
    // An address that already has an account must look the same as a new one.
    if (!error || error.code === 'user_already_exists' || error.code === 'email_exists') {
      setNotice('Check your email to confirm your address and choose a password. After that, an administrator must approve your access. If you already have an account, sign in or reset your password.');
    } else setError(isRateLimit(error) ? RATE_LIMIT
      : 'Could not create your account. Check your details and try again.');
  }

  async function sendReset(email: string) {
    const { error } = await auth.resetPasswordForEmail(email, { redirectTo: redirect });
    if (error) setError(isRateLimit(error) ? RATE_LIMIT : 'Could not send the reset link. Try again.');
    else setNotice('If an account exists for this address, check your email for a reset link.');
  }

  async function resend(email: string) {
    const { error } = await auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirect } });
    if (error) {
      setUnconfirmed(email);
      setError(isRateLimit(error) ? RATE_LIMIT : 'Could not send the confirmation email. Try again.');
    } else setNotice('Confirmation email requested. Check your inbox.');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const identifier = String(form.get('identifier')).trim();
    const password = String(form.get('password'));
    void run(() => mode === 'reset' ? sendReset(identifier) : mode === 'signUp' ? signUp(identifier) : signIn(identifier, password));
  }

  function change(next: typeof mode) {
    const input = identifierInput.current;
    if (input && next !== 'signIn' && input.value.indexOf('@') <= 0) input.value = '';
    input?.focus();
    setError('');
    setNotice('');
    setUnconfirmed('');
    setMode(next);
  }

  const signingIn = mode === 'signIn';
  return <CredentialsPage title={titles[mode]}>
    <form onSubmit={submit} aria-labelledby="access-title">
      <label>{signingIn ? 'Email or username' : 'Email'}
        <input required ref={identifierInput} type={signingIn ? 'text' : 'email'} name="identifier"
          autoComplete={signingIn ? 'username' : 'email'} autoCapitalize="none" spellCheck={false} />
      </label>
      {signingIn && <SignInPassword busy={busy} reset={() => change('reset')} />}
      {mode === 'signUp' && !notice && <p>We’ll send you a link to verify your email and set your password.</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {unconfirmed && <button className="access-link" type="button" disabled={busy}
        onClick={() => { void run(() => resend(unconfirmed)); }}>Resend confirmation email</button>}
      <button className="settings-button account-primary" type="submit" disabled={busy || (!signingIn && Boolean(notice))}>{submitLabels[mode]}</button>
      {mode !== 'reset' && <>
        <div className="access-divider">or</div>
        <button className="settings-button access-google" type="button" disabled={busy} onClick={() => {
          void run(async () => {
            const result = await startGoogle(config);
            if (result !== 'started') setError(googleNotices[result]);
          });
        }}><GoogleMark />Continue with Google</button>
      </>}
      <p className="access-switch">
        {signingIn ? 'Don’t have an account? ' : mode === 'signUp' ? 'Already have an account? ' : null}
        <button className="access-link" type="button" disabled={busy} onClick={() => change(signingIn ? 'signUp' : 'signIn')}>
          {signingIn ? 'Sign up' : mode === 'signUp' ? 'Sign in' : 'Back to sign in'}
        </button>
      </p>
    </form>
  </CredentialsPage>;
}

const notices = {
  pending: 'Your account is waiting for approval.',
  suspended: 'Your access has been suspended. An administrator can reinstate it.',
  expired: 'Your access or session has expired. Sign out and sign in again.',
  revoked: 'Your access has been permanently revoked.',
  uninvited: 'Your account could not be registered. Please try again.',
  signedOutLocally: 'Signed out on this device. Eagle could not confirm that the session ended on the server.',
  signOutFailed: 'Eagle is locked. Could not confirm sign-out on this device. Please try signing out again.',
  error: 'Could not verify access. Check your connection and try again.',
};

// A denied decision, and the ways out of it. Approval needs no action here:
// the session watcher rechecks by itself and opens the terminal.
function Blocked({ state, email, retry, signOut }: {
  state: Exclude<AccessState, 'login' | 'active'>; email?: string; retry: () => Promise<void> | undefined; signOut: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date>();
  if (state === 'checking' || state === 'signingOut') return <EagleLoading />;
  return <Page>
    {email && <p>{email}</p>}
    <p role="status">{notices[state]}</p>
    {state === 'pending' && checkedAt && <p role="status">Not approved yet. Last checked at {checkedAt.toLocaleTimeString()}.</p>}
    <div className="eagle-access-actions">
      <button className="settings-button" onClick={signOut}>Sign out</button>
      {state !== 'revoked' && <button className="settings-button account-primary" disabled={busy} onClick={async () => {
        setBusy(true);
        await retry();
        setCheckedAt(new Date());
        setBusy(false);
      }}>{state !== 'pending' ? 'Retry' : busy ? 'Checking…' : 'Check approval status'}</button>}
    </div>
  </Page>;
}

export function TerminalAccess({ auth, config, isolated, problem }: {
  auth: Auth; config: AccessConfig; isolated: () => Auth; problem?: string;
}) {
  const [{ state, actor, App, email }, setState] = useState<{ state: AccessState; actor?: Actor; App?: Terminal; email?: string }>({ state: 'checking' });
  const session = useRef<ReturnType<typeof watchAccess> | null>(null);
  useEffect(() => {
    let App: Terminal | undefined;
    const load = async (): Promise<Terminal> => window.location.pathname === '/admin/monitor'
      ? (await import('../monitor/Monitor.tsx')).Monitor : (await import('../App.tsx')).App;
    // With a session saved here, the code downloads while the account is checked. It still opens only once approved, and
    // a download that fails is tried again then.
    if (hasSavedSession(config.url)) void load().catch(() => {});
    const watcher = watchAccess(auth, config, (state, actor, email) => {
      const update = () => setState({ state, actor, App, email });
      // Apply the gate before the next paint, including the back/forward cache.
      if (App) flushSync(update);
      else update();
    }, undefined, async () => {
      App = await load();
    });
    session.current = watcher;
    return () => { watcher.close(); session.current = null; };
  }, [auth, config]);
  useEffect(() => {
    if (state !== 'active') document.title = 'Eagle Terminal';
  }, [state]);

  if (state === 'login') return <Credentials auth={auth} config={config} problem={problem} />;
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
    {state !== 'active' && <Blocked state={state} email={email}
      retry={() => session.current?.retry()} signOut={() => { void session.current?.signOut(); }} />}
  </>;
}

function InvalidLink() {
  return <Page>
    <p role="alert">This link could not be verified. Request a new link, or use Forgot password if you already opened it.</p>
    <a className="settings-button account-primary" href="/">Back to Eagle</a>
  </Page>;
}

// Run once, outside React's render/effect cycles. Never apply a password link to a
// previously saved session, even when another account signs in on a different tab.
export async function createAccess(config: AccessConfig, link: AuthLink) {
  clearAccountStorageScope();
  if (link === 'invalid') return InvalidLink;
  const global = { fetch: authFetch };
  const regular = () => createClient(config.url, config.key, {
    global, auth: { detectSessionInUrl: false, storageKey: authStorageKey(config.url) },
  }).auth;
  const isolated = () => createClient(config.url, config.key, {
    global,
    auth: { detectSessionInUrl: false, persistSession: false, autoRefreshToken: false, storageKey: crypto.randomUUID() },
  }).auth;
  if (!link || link.kind === 'google' || link.kind === 'googleFailed') {
    const auth = regular();
    let problem: string | undefined;
    if (link) {
      const session = link.kind === 'google' ? await finishGoogle(config, link.code) : null;
      const saved = session && await auth.setSession(session).then(({ error }) => !error, () => false);
      if (!saved) problem = googleNotices.failed;
      clearGoogleFlow();
    }
    return function Login() { return <TerminalAccess auth={auth} config={config} isolated={isolated} problem={problem} />; };
  }

  const auth = isolated();
  try {
    const { data, error } = await auth.setSession(link.tokens);
    const email = data.user?.email;
    if (error || !email) return InvalidLink;
    const accept = async () => {
      const current = (await auth.getSession()).data.session;
      if (!current || (await regular().setSession(current)).error) throw new Error('Session unavailable');
      window.location.replace('/');
    };
    // The address stays visible and this browser's saved session is untouched
    // until the person sets a password, so a crafted link cannot switch accounts.
    const confirmed = link.kind === 'confirmed';
    return function Setup() { return <PasswordSetup auth={auth} email={email} confirmed={confirmed} accept={accept} />; };
  } catch {
    return InvalidLink;
  }
}
