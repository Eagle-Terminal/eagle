import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { accountLocal, accountStorageKey, matchesStorageChange } from '../../accountStorage.ts';
import { hasAccessSession } from '../../eagleFetch.ts';
import { fetchCatalog, hostedLibrary } from './hostedLibrary.ts';
import type { Workspace } from '../../workspace.ts';
import type { CommitBuilderProject } from '../../useWorkspace.ts';
import { emptyLibrary, libraryKey, readLibrary, type LibraryRepository } from './libraryStore.ts';
import { libraryChanged, localLibrary } from './localLibrary.ts';

function subscribe(refresh: () => void) {
  function storage(event: StorageEvent) {
    if (matchesStorageChange(event, libraryKey)) refresh();
  }
  window.addEventListener('storage', storage);
  window.addEventListener(libraryChanged, refresh);
  return () => {
    window.removeEventListener('storage', storage);
    window.removeEventListener(libraryChanged, refresh);
  };
}

function snapshot() {
  try { return accountLocal.getItem(libraryKey); }
  catch { return undefined; }
}

type Catalog = Awaited<ReturnType<typeof fetchCatalog>>;

function useHosted(community: boolean) {
  const hosted = hasAccessSession();
  const actor = hosted ? accountStorageKey('').split(':').at(-2) : undefined;
  const [snapshot, setSnapshot] = useState<{ actor?: string; community: boolean; data?: Catalog; error?: string }>();
  const operation = useRef<AbortController | null>(null);
  const displayed = useRef<AbortController | null>(null);
  const page = useRef<boolean | undefined>(undefined);
  const reload = useCallback(async () => {
    if (!actor || page.current !== community) return;
    operation.current?.abort();
    const request = new AbortController();
    operation.current = request;
    try {
      const data = await fetchCatalog(actor, community, request.signal);
      if (!request.signal.aborted) {
        // The current feed still serves covers and discussion while a refresh
        // is pending. Retire it only when the replacement is ready.
        displayed.current?.abort();
        displayed.current = request;
        operation.current = null;
        setSnapshot({ actor, community, data });
      }
    } catch {
      if (!request.signal.aborted) setSnapshot(old => ({
        actor, community, data: old?.actor === actor && old.community === community ? old.data : undefined,
        error: 'Could not refresh the Public Library. Your local scripts and installations are unchanged.',
      }));
    }
  }, [actor, community]);
  useEffect(() => {
    if (!actor) return;
    page.current = community;
    void reload();
    const refresh = () => { if (!document.hidden) void reload(); };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      operation.current?.abort();
      operation.current = null;
      displayed.current?.abort();
      displayed.current = null;
      page.current = undefined;
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [actor, community, reload]);
  return { hosted, reload, current: actor && snapshot?.actor === actor && snapshot.community === community ? snapshot : undefined };
}

export function useLibrary(state: Workspace, commit: CommitBuilderProject, community: boolean): LibraryRepository {
  const { hosted, current, reload } = useHosted(community);
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const stored = useMemo(() => {
    try {
      if (raw === undefined) throw Error('This browser blocked access to library storage.');
      return { data: readLibrary(raw), error: undefined };
    } catch (reason) {
      return { data: emptyLibrary(), error: reason instanceof Error ? reason.message : 'Cannot load the library.' };
    }
  }, [raw]);
  return useMemo(() => {
    const repository = hosted ? hostedLibrary(stored.data, state, commit, current?.data, reload)
      : localLibrary(stored.data, state, commit);
    // Capture a draft only after we know if the project already has a
    // publication. A missing response is not a new project at revision zero.
    const publishBlocked = hosted && !current?.data
      ? current?.error ?? 'Loading your publications…' : undefined;
    return { ...repository, publishBlocked, error: stored.error ?? current?.error };
  }, [stored, state, commit, current, hosted, reload]);
}
