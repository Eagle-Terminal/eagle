import { useCallback, useEffect, useState } from 'react';
import { findAccountUsername, getTeamDirectory, getTeamMessages } from '../accounts/teamService.ts';
import { findTeamUsername, normalizeTeamUsername } from './teams.ts';
import type { TeamProfile } from './teams.ts';

const refreshInterval = 4500;

function useTeamResource<T>(key: string | undefined, fetch: (key: string, signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{ key: string; data?: T; error?: boolean }>();

  useEffect(() => {
    if (!key) return;
    const abort = new AbortController();
    let next: ReturnType<typeof setTimeout>;
    async function refresh(query: string) {
      try {
        const data = await fetch(query, abort.signal);
        if (!abort.signal.aborted) setSnapshot({ key: query, data });
      } catch {
        if (!abort.signal.aborted) setSnapshot({ key: query, error: true });
      } finally {
        if (!abort.signal.aborted) next = setTimeout(() => void refresh(query), refreshInterval);
      }
    }
    void refresh(key);
    return () => { abort.abort(); clearTimeout(next); };
  }, [key, fetch, revision]);

  const reload = useCallback(() => setRevision(value => value + 1), []);
  return { ...(snapshot?.key === key ? snapshot : undefined), reload };
}

const directoryFor = (_id: string, signal: AbortSignal) => getTeamDirectory(signal);
export const useRemoteDirectory = (id?: string) => useTeamResource(id, directoryFor);
export const useRemoteMessages = (room?: string) => useTeamResource(room, getTeamMessages);

export function useUsernameLookup(query: string, people: readonly TeamProfile[], connected: boolean) {
  const username = normalizeTeamUsername(query);
  const [lookup, setLookup] = useState<{ username: string; result: TeamProfile | null; failed?: boolean }>();

  useEffect(() => {
    if (!connected || !username) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void findAccountUsername(username, abort.signal).then(result => {
        if (!abort.signal.aborted) setLookup({ username, result });
      }).catch(() => {
        if (!abort.signal.aborted) setLookup({ username, result: null, failed: true });
      });
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [connected, username]);

  if (!connected) return { match: findTeamUsername(people, query), pending: false, failed: false };
  const result = lookup?.username === username ? lookup : undefined;
  return { match: result?.result ?? undefined, pending: Boolean(username && !result), failed: Boolean(result?.failed) };
}
