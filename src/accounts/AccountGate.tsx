import { AccessActor } from '../access/actor.ts';
import { useContext, useEffect, useState } from 'react';
import { EagleLoading } from '../EagleLoading.tsx';
import type { ReactNode } from 'react';
import type { TeamProfile } from '../dashboard/teams.ts';
import { normalizeTeamUsername } from '../dashboard/teams.ts';
import { getAccountProfile, setAccountUsername, TeamServiceError } from './teamService.ts';
import './accounts.css';

export type EagleAccount = {
  profile: TeamProfile;
  setUsername: (username: string) => Promise<boolean>;
};

function Entry({ children }: { children: ReactNode }) {
  return <main className="eagle-start"><div>
    <img src="/assets/eagle.png" alt="" />
    <h1>Eagle Terminal</h1>
    {children}
  </div></main>;
}

// Supabase authentication and IAM approval already happened in TerminalAccess.
// The only remaining step here is binding an approved actor to a Team username.
export function AccountGate({ id, signOut, children }: {
  id: string; signOut: () => void; children: (account: EagleAccount) => ReactNode;
}) {
  const actor = useContext(AccessActor);
  const [profile, setProfile] = useState<TeamProfile | 'loading' | 'failed' | null>(() => {
    const value = actor?.id === id ? actor.openingProfile : undefined;
    if (value === null) return null;
    if (value?.id === id && typeof value.username === 'string' && normalizeTeamUsername(value.username)) return value;
    return 'loading';
  });

  function verify(value: TeamProfile) {
    if (value.id !== id || !normalizeTeamUsername(value.username)) throw Error('Invalid Team profile');
    return value;
  }

  useEffect(() => {
    if (profile !== 'loading') return;
    const abort = new AbortController();
    void getAccountProfile(abort.signal).then(value => {
      if (!abort.signal.aborted) setProfile(value === null ? null : verify(value));
    }).catch(() => {
      if (!abort.signal.aborted) setProfile('failed');
    });
    return () => abort.abort();
  }, [id, profile]);

  async function saveUsername(username: string) {
    const handle = normalizeTeamUsername(username);
    if (!handle) return false;
    try {
      setProfile(verify(await setAccountUsername(handle)));
      return true;
    } catch (error) {
      if (error instanceof TeamServiceError && error.code === '23505') return false;
      throw error;
    }
  }

  if (profile === 'loading') return <EagleLoading />;
  if (profile === 'failed') return <Entry><p role="alert">Could not load your profile.</p>
    <button type="button" className="settings-button" onClick={() => setProfile('loading')}>Retry</button>
    <button type="button" className="settings-button" onClick={signOut}>Sign out</button>
  </Entry>;
  if (!profile) return <Entry><UsernameForm save={saveUsername} signOut={signOut} /></Entry>;

  return children({ profile, setUsername: saveUsername });
}

function UsernameForm({ save, signOut }: { save: (value: string) => Promise<boolean>; signOut: () => void }) {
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
    <button className="settings-button" type="button" disabled={busy} onClick={signOut}>Sign out</button>
  </form>;
}
