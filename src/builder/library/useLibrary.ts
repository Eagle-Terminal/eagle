import { useMemo, useSyncExternalStore } from 'react';
import { accountLocal, matchesStorageChange } from '../../accountStorage.ts';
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

// The only composition point for the local backend. A hosted implementation
// can supply the same view, author drafts and commands to both studio pages.
export function useLibrary(state: Workspace, commit: CommitBuilderProject): LibraryRepository {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const stored = useMemo(() => {
    try {
      if (raw === undefined) throw Error('This browser blocked access to library storage.');
      return { data: readLibrary(raw), error: undefined };
    } catch (reason) {
      return { data: emptyLibrary(), error: reason instanceof Error ? reason.message : 'Cannot load the library.' };
    }
  }, [raw]);
  return useMemo(() => ({ ...localLibrary(stored.data, state, commit), error: stored.error }), [stored, state, commit]);
}
