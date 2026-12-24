import { createContext, useContext, useState } from 'react';
import type { FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { storageGeneration } from '../accountStorage.ts';
import { hasAccessSession } from '../eagleFetch.ts';

type Auth = SupabaseClient['auth'];
type PasswordResult = 'updated' | 'invalid' | 'rejected' | 'failed';
export const PasswordChange = createContext<((current: string, password: string) => Promise<PasswordResult>) | null>(null);

// Never sign the browser client in with the password being checked. Bind the
// operation to the approved account, not to the editable contact in the profile.
export async function changePassword(auth: Auth, isolated: () => Auth, owner: string,
  current: string, password: string): Promise<PasswordResult> {
  const generation = storageGeneration();
  if (!hasAccessSession() || !current || !password || current === password) return 'failed';
  const session = (await auth.getSession()).data.session;
  if (!session || session.user.id !== owner) return 'failed';
  const { data: { user }, error } = await auth.getUser(session.access_token);
  if (error || user?.id !== owner || !user.email) return 'failed';
  const verifier = isolated();
  try {
    const login = await verifier.signInWithPassword({ email: user.email, password: current });
    if (login.error) return login.error.code === 'invalid_credentials' ? 'invalid' : 'failed';
    const active = (await auth.getSession()).data.session;
    if (login.data.user?.id !== owner || active?.user.id !== owner || active.access_token !== session.access_token
      || !hasAccessSession() || generation !== storageGeneration()) return 'failed';
    const result = await verifier.updateUser({ current_password: current, password });
    if (result.error) return 'rejected';
    return result.data.user?.id === owner ? 'updated' : 'failed';
  } finally {
    await verifier.signOut({ scope: 'local' }).catch(() => undefined);
  }
}

export function PasswordSettings() {
  const change = useContext(PasswordChange);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!change || busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const current = String(data.get('current') ?? '');
    const next = String(data.get('next') ?? '');
    if (!current || !next) return setError('Fill in all three fields.');
    if (next !== data.get('confirm')) return setError('The new passwords do not match.');
    if (next === current) return setError('Choose a different password.');
    setBusy(true);
    setError('');
    form.reset();
    try {
      const result = await change(current, next);
      if (result === 'invalid') setError('The current password is incorrect.');
      else if (result === 'rejected') setError('Password rejected. Choose a stronger password and try again.');
      else if (result !== 'updated') setError('Could not change your password. Sign in again and retry.');
    } catch {
      setError('Could not change your password. Sign in again and retry.');
    } finally { setBusy(false); }
  }

  return <fieldset className="settings-card">
    <legend>Password</legend>
    {!editing ? <>
      <button type="button" className="settings-button" disabled={!change} onClick={() => setEditing(true)}>Change password</button>
      {!change && <p>Available when account sign-in is connected.</p>}
    </> : <form className="profile-detail-editor" onSubmit={submit}>
      <label>Current password<input type="password" autoComplete="current-password" name="current" required disabled={busy} /></label>
      <label>New password<input type="password" autoComplete="new-password" name="next" required minLength={8} disabled={busy} /></label>
      <label>Confirm new password<input type="password" autoComplete="new-password" name="confirm" required minLength={8} disabled={busy} /></label>
      <p>After saving, sign in again with your new password.</p>
      <p>If you only use Google, you have no current password. Sign out and choose Forgot password on the sign-in screen to create one.</p>
      {error && <p role="alert">{error}</p>}
      <div className="account-actions">
        <button type="submit" className="settings-button account-primary" disabled={busy}>Save password</button>
        <button type="button" className="settings-button" disabled={busy} onClick={() => { setEditing(false); setError(''); }}>Cancel</button>
      </div>
    </form>}
  </fieldset>;
}
