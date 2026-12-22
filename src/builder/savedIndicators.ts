import { useSyncExternalStore } from 'react';
import { accountLocal, matchesStorageChange } from '../accountStorage.ts';
import { projectKey, readProjects } from './scripts.ts';
import { libraryKey, readLibraryInstallations } from './library/libraryStore.ts';

export type SavedIndicator = { id: string; name: string; source: string };
const none: readonly SavedIndicator[] = [];
const changed = 'eagle:builder-projects';

// Other tabs receive storage events. The writing tab is notified only after both
// the project and its workspace updates have been committed successfully.
export function notifyBuilderProjects() {
  window.dispatchEvent(new window.Event(changed));
}

function subscribe(refresh: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (matchesStorageChange(event, projectKey, libraryKey)) refresh();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(changed, refresh);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(changed, refresh);
  };
}

// A chart stores the script ID and its own inputs, never a copy of the source.
// Reuse snapshots across charts, even when a panel or metric was edited.
let last: string | null = null;
let lastLibrary: string | null = null;
let indicators = none;
function snapshot() {
  try {
    const raw = accountLocal.getItem(projectKey);
    const library = accountLocal.getItem(libraryKey);
    if (raw === last && library === lastLibrary) return indicators;
    // Both catalogs are independent. If one record is corrupt the other must
    // continue to work. A private script always wins on an unexpected ID clash.
    const merged = new Map<string, SavedIndicator>();
    for (const read of [() => readProjects(raw), () => readLibraryInstallations(library)]) {
      try {
        for (const { id, name, source, type } of read()) {
          if (type === 'Indicator' && source.trim() && !merged.has(id)) merged.set(id, { id, name, source });
        }
      } catch { /* No usable studies in this catalog. Never reuse stale code. */ }
    }
    const next = [...merged.values()];
    if (next.length !== indicators.length || next.some((item, index) => {
      const old = indicators[index];
      return item.id !== old.id || item.source !== old.source || item.name !== old.name;
    })) indicators = next;
    last = raw;
    lastLibrary = library;
    return indicators;
  } catch {
    return none;
  }
}

const disabled = () => () => {};
const empty = () => none;
export function useBuilderIndicators(enabled = true): readonly SavedIndicator[] {
  return useSyncExternalStore(enabled ? subscribe : disabled, enabled ? snapshot : empty, empty);
}
