import { useCallback, useEffect, useRef, useState } from 'react';
import { initialWorkspace, keepWorkspaceView, parseWorkspace, workspaceReducer, workspaceView } from './workspace.ts';
import type { Action, Workspace } from './workspace.ts';

const storageKey = 'eagle.workspace.v1'; // Keep the original key so saved workspaces can be upgraded.
const invalidWarning = 'Saved settings could not be restored. They are still in storage, and changes will apply in this tab.';
const sessionWarning = 'Changes could not be saved in this browser. They will apply in this tab.';

type Snapshot = { state: Workspace; saved: string | null; warning: string; savedView?: ReturnType<typeof workspaceView> };
export type ApplyAction = (action: Action) => Promise<boolean>;

export function readWorkspace(previous?: Snapshot): Snapshot {
  const current = previous ?? { state: initialWorkspace(), saved: null, warning: '' };
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === current.saved) return current;
    const state = saved === null ? initialWorkspace() : parseWorkspace(saved);
    if (!state) return { ...current, warning: invalidWarning };
    return { state: previous ? keepWorkspaceView(state, workspaceView(previous.state)) : state, saved, warning: '', savedView: workspaceView(state) };
  } catch {
    return { ...current, warning: sessionWarning };
  }
}

export function applyWorkspaceAction(current: Snapshot, action: Action): Snapshot {
  const state = workspaceReducer(current.state, action);
  if (state === current.state) return current;
  if (current.warning) return { ...current, state };

  try {
    // A background tab can save changes without replacing the last page opened in another tab.
    const changedView = action.type === 'reset-view' || state.activeDashboardId !== current.state.activeDashboardId ||
      state.activeFolderId !== current.state.activeFolderId || state.settingsSection !== current.state.settingsSection;
    const persisted = changedView || !current.savedView ? state : keepWorkspaceView(state, current.savedView);
    const saved = JSON.stringify(persisted);
    localStorage.setItem(storageKey, saved);
    return { state, saved, warning: '', savedView: workspaceView(persisted) };
  } catch {
    return { ...current, state, warning: sessionWarning };
  }
}

export function useWorkspace() {
  const [snapshot, setSnapshot] = useState(() => readWorkspace());
  const latest = useRef(snapshot);

  const update = useCallback((next: Snapshot) => {
    latest.current = next;
    setSnapshot(next);
  }, []);

  useEffect(() => {
    function refresh() {
      if (!latest.current.warning) update(readWorkspace(latest.current));
    }
    const sync = (event: StorageEvent) => {
      if (!latest.current.warning && event.storageArea === localStorage && (event.key === storageKey || event.key === null)) refresh();
    };
    window.addEventListener('storage', sync);
    refresh();
    return () => window.removeEventListener('storage', sync);
  }, [update]);

  const apply: ApplyAction = useCallback(async action => {
    function applyTo(current: Snapshot) {
      const next = applyWorkspaceAction(current, action);
      update(next);
      return next.state !== current.state;
    }

    if (latest.current.warning) return applyTo(latest.current);
    try {
      // Read and write under the same lock so other tabs cannot save a stale copy.
      if (navigator.locks) return await navigator.locks.request(storageKey, () => {
        const current = latest.current;
        return applyTo(current.warning ? current : readWorkspace(current));
      });
    } catch {
      // Keep editing in this tab if the browser denies the lock.
    }
    return applyTo({ ...latest.current, warning: sessionWarning });
  }, [update]);

  return { state: snapshot.state, apply, warning: snapshot.warning };
}
