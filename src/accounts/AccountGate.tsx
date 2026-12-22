import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { TeamProfile } from '../dashboard/teams.ts';
import { normalizeTeamUsername } from '../dashboard/teams.ts';
import { getAccountProfile, setAccountUsername, supabase, TeamServiceError } from './teamService.ts';
import './accounts.css';

export type EagleAccount = {
  profile: TeamProfile;
  email?: string;
  setUsername: (username: string) => Promise<boolean>;
  setEmail: (email: string) => Promise<boolean>;
  signOut: () => Promise<boolean>;
};

const returnToTerminal = () => window.location.origin + '/';

function Entry({ children }: { children: ReactNode }) {
  return <main className="eagle-start"><div>
    <img src="/assets/eagle.png" alt="" />
    <h1>Eagle Terminal</h1>
    {children}
  </div></main>;
}

export function AccountGate({ children }: { children: (account: EagleAccount) => ReactNode }) {
  const [session, setSession] = useState<Session | null>();
  const [recovering, setRecovering] = useState(false);
  const [revision, retry] = useState(0);
  const [profile, setProfile] = useState<{ id: string; value: TeamProfile | null; failed?: boolean }>();
  const id = session?.user.id;

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      else if (event === 'SIGNED_OUT') {
        setRecovering(false);
        setProfile(undefined);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!id) return;
    const abort = new AbortController();
    void getAccountProfile(abort.signal).then(value => {
      if (!abort.signal.aborted) setProfile({ id, value });
    }).catch(() => {
      if (!abort.signal.aborted) setProfile({ id, value: null, failed: true });
    });
    return () => abort.abort();
  }, [id, revision]);

  async function saveUsername(username: string) {
    if (!id) return false;
    try {
      const value = await setAccountUsername(username);
      setProfile({ id, value });
      return true;
    } catch (error) {
      if (error instanceof TeamServiceError && error.code === '23505') return false;
      throw error;
    }
  }

  async function signOut() {
    try { return !(await supabase!.auth.signOut({ scope: 'local' })).error; }
    catch { return false; }
  }

  if (!supabase) return <Entry><p role="alert">The account service is unavailable.</p></Entry>;
  if (session === undefined) return <Entry><p role="status">Loading your account…</p></Entry>;
  if (recovering && session) return <Entry><ResetPassword done={() => setRecovering(false)} /></Entry>;
  if (!session) return <Entry><AccountForm /></Entry>;
  if (!profile || profile.id !== id) return <Entry><p role="status">Loading your profile…</p></Entry>;
  if (profile.failed) return <Entry><p role="alert">Could not load your profile.</p>
    <button type="button" className="settings-button" onClick={() => retry(value => value + 1)}>Retry</button>
    <button type="button" className="settings-button" onClick={() => void signOut()}>Sign out</button>
  </Entry>;
  if (!profile.value) return <Entry><UsernameForm save={saveUsername} signOut={signOut} /></Entry>;

  return children({
    profile: profile.value, email: session.user.email, signOut,
    setUsername: async username => {
      try { return await saveUsername(username); } catch { return false; }
    },
    setEmail: async email => {
      try {
        return !(await supabase!.auth.updateUser({ email }, { emailRedirectTo: returnToTerminal() })).error;
      } catch { return false; }
    },
  });
}

function AccountForm() {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setStatus('');
    setBusy(true);
    try {
      if (mode === 'reset') {
        const { error } = await supabase!.auth.resetPasswordForEmail(email.trim(), { redirectTo: returnToTerminal() });
        if (error) setError('Could not send the reset link. Try again.');
        else setStatus('If an account exists for this address, check your email for a reset link.');
      } else if (mode === 'signup') {
        const { error, data } = await supabase!.auth.signUp({
          email: email.trim(), password, options: { emailRedirectTo: returnToTerminal() },
        });
        if (error) setError(error.code === 'weak_password' ? 'Choose a stronger password.' : 'Could not create the account. Check your email and try again.');
        else if (!data.session) {
          setPassword('');
          setMode('signin');
          setStatus('Check your email to confirm your account, then sign in.');
        }
      } else {
        const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password });
        if (error) setError(error.code === 'email_not_confirmed' ? 'Confirm your email before signing in.' : 'Could not sign in with those details.');
      }
    } catch { setError('Could not reach the account service. Try again.'); }
    finally { setBusy(false); }
  }

  return <form className="eagle-account-form" onSubmit={event => void submit(event)}>
    <label>Email<input type="email" name="email" autoComplete="email" required
      value={email} onChange={event => setEmail(event.currentTarget.value)} /></label>
    {mode !== 'reset' && <label>Password<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
      required minLength={mode === 'signup' ? 8 : undefined} value={password} onChange={event => setPassword(event.currentTarget.value)} /></label>}
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
    <button className="settings-button account-primary" type="submit" disabled={busy}>
      {mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}
    </button>
    <div className="account-actions">
      {(mode === 'signin' ? ['signup', 'reset'] as const : ['signin'] as const).map(value =>
        <button key={value} className="settings-button" type="button" disabled={busy}
          onClick={() => { setMode(value); setError(''); setStatus(''); }}>
          {value === 'signup' ? 'Create account' : value === 'reset' ? 'Forgot password' : 'Back to sign in'}
        </button>)}
    </div>
  </form>;
}

function UsernameForm({ save, signOut }: { save: (value: string) => Promise<boolean>; signOut: () => Promise<boolean> }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form className="eagle-account-form" onSubmit={async event => {
    event.preventDefault();
    if (busy || !normalizeTeamUsername(value)) return;
    setBusy(true);
    setError('');
    try {
      if (!await save(value)) setError('That username is already taken.');
    } catch { setError('Could not save your username. Try again.'); }
    finally { setBusy(false); }
  }}>
    <label>Choose your username<input value={value} name="username" autoComplete="username" placeholder="@username" maxLength={41} required
      onChange={event => { setValue(event.currentTarget.value); setError(''); }} /></label>
    {error && <p role="alert">{error}</p>}
    <button className="settings-button account-primary" type="submit" disabled={busy || !normalizeTeamUsername(value)}>Continue to Eagle</button>
    <button className="settings-button" type="button" disabled={busy} onClick={() => void signOut()}>Sign out</button>
  </form>;
}

function ResetPassword({ done }: { done: () => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <form className="eagle-account-form" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { error } = await supabase!.auth.updateUser({ password: value });
      if (error) setError('Could not update your password. Choose a stronger password or request a new reset link.');
      else done();
    } catch { setError('Could not reach the account service. Try again.'); }
    finally { setBusy(false); }
  }}>
    <label>New password<input type="password" minLength={8} required autoComplete="new-password"
      value={value} onChange={event => setValue(event.currentTarget.value)} /></label>
    {error && <p role="alert">{error}</p>}
    <button className="settings-button account-primary" type="submit" disabled={busy}>Update password</button>
  </form>;
}
