import { eagleFetch } from './eagleFetch.ts';

export type AccountProfile = {
  id: string;
  name: string;
  country: string;
  generation: string;
  rev: number;
};

export async function readAccountProfile(signal: AbortSignal): Promise<AccountProfile> {
  const response = await eagleFetch('/api/access', { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
  if (!response.ok) throw Error('Profile unavailable');
  const { account, profile, sync } = await response.json();
  if (account?.status !== 'active' || typeof profile?.id !== 'string' || !profile.id ||
      typeof profile.displayName !== 'string' || !profile.displayName.trim() ||
      (profile.country !== null && (typeof profile.country !== 'string' || !/^[A-Z]{2}$/.test(profile.country))) ||
      !Number.isSafeInteger(profile.rev) || profile.rev < 1 ||
      typeof sync?.generation !== 'string' || !sync.generation) throw Error('Invalid profile');
  return {
    id: profile.id, name: profile.displayName, country: profile.country ?? '',
    generation: sync.generation, rev: profile.rev,
  };
}

export async function saveAccountProfile(current: AccountProfile, field: 'name' | 'country', value: string, commandId: string) {
  // Only synced fields go into the command. In particular, never send a local
  // photo, email, phone or a username as if they were part of the Auth record.
  const next = { ...current, [field]: value };
  const response = await eagleFetch('/api/access', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      action: 'updateProfile', commandId, expectedRev: current.rev, generation: current.generation,
      displayName: next.name, ...(field === 'country' ? { country: next.country || null } : {}),
    }),
  });
  if (response.status === 409) return 'conflict' as const;
  if (!response.ok) throw Error('Profile save failed');
  const updated = await response.json();
  if (updated?.id !== current.id || updated.rev !== current.rev + 1) throw Error('Invalid profile revision');
  return { ...next, rev: updated.rev as number };
}
