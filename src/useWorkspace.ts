import { useCallback, useEffect, useRef, useState } from 'react';
import { accountLocal, accountStorageKey, isAccountStorageLocked, matchesStorageChange, storageGeneration } from './accountStorage.ts';
import { allDashboards, initialWorkspace, keepWorkspaceView, parseWorkspace, workspaceReducer, workspaceView } from './workspace.ts';
import type { Action, Dashboard, Workspace } from './workspace.ts';
import { serializeWorkspace } from './dashboard/workspaceCompatibility.ts';
import type { Appearance } from './appearance.ts';
import { signature } from './persistence/appearanceSync.ts';
import { markBuilderCreation, newWorkspaceEpoch } from './persistence/continuity.ts';

const storageKey = 'eagle.workspace.v1'; // Keep the original key so saved workspaces can be upgraded.
const invalidWarning = 'Saved settings could not be restored. They are still in storage, and changes will apply in this tab.';
const historyLimit = 50;
const actionsOutsideUndo = new Set<Action['type']>(['select-folder', 'select-dashboard', 'open-settings', 'set-chart-view', 'select-watchlist-symbol']);
const sessionWarning = 'Changes could not be saved in this browser. They will apply in this tab.';

type Snapshot = { state: Workspace; saved: string | null; warning: string; savedView?: ReturnType<typeof workspaceView> };
export type ApplyAction = (action: Action) => Promise<boolean>;
export type BuilderStoreChange = {
  key: 'eagle.builder.v1' | 'eagle.library.v1'; before: string | null; after: string | null;
};
export const builderStorageChanged = 'eagle:builder-storage-changed';
type BuilderChange = { state: Workspace; value: string; reconcile: (previous: Workspace) => Workspace };
export type CommitBuilderProject = (key: string, prepare: (state: Workspace) => BuilderChange) => Promise<void>;

export function readWorkspace(previous?: Snapshot): Snapshot {
  const current = previous ?? { state: initialWorkspace(), saved: null, warning: '' };
  try {
    const saved = accountLocal.getItem(storageKey);
    if (saved === current.saved) return current;
    const state = saved === null ? initialWorkspace() : parseWorkspace(saved);
    if (!state) return { ...current, warning: invalidWarning };
    return { state: previous ? keepWorkspaceView(state, workspaceView(previous.state)) : state, saved, warning: '', savedView: workspaceView(state) };
  } catch {
    return { ...current, warning: sessionWarning };
  }
}

function persistWorkspace(current: Snapshot, state: Workspace, changedView = false): Snapshot {
  if (current.warning) return { ...current, state };
  try {
    // A background tab can save changes without replacing the last page opened in another tab.
    const persisted = changedView || !current.savedView ? state : keepWorkspaceView(state, current.savedView);
    const saved = serializeWorkspace(persisted);
    if (current.saved === null) newWorkspaceEpoch();
    accountLocal.setItem(storageKey, saved);
    return { state, saved, warning: '', savedView: workspaceView(persisted) };
  } catch {
    return { ...current, state, warning: sessionWarning };
  }
}

export function applyWorkspaceAction(current: Snapshot, action: Action): Snapshot {
  const state = workspaceReducer(current.state, action);
  if (state === current.state) return current;
  const changedView = action.type === 'reset-view' || state.activeDashboardId !== current.state.activeDashboardId ||
    state.activeFolderId !== current.state.activeFolderId || state.settingsSection !== current.state.settingsSection;
  return persistWorkspace(current, state, changedView);
}

export function handleUndoShortcut(event: KeyboardEvent, undo: () => Promise<boolean>) {
  if (event.defaultPrevented || (!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'z') return;
  const target = event.target as Element | null;
  if (target?.closest?.('textarea, [contenteditable]:not([contenteditable="false"]), input:not([type]), input:is([type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"], [type="number"])')) return;
  event.preventDefault();
  void undo();
}

function keepChartViews(previous: Workspace, current: Workspace): Workspace {
  const dashboards = new Map(allDashboards(current).map(dashboard => [dashboard.id, dashboard]));
  function restoreDashboard(dashboard: Dashboard): Dashboard {
    const panels = dashboards.get(dashboard.id)?.panels;
    if (!dashboard.panels || !panels) return dashboard;
    const currentCharts = new Map(panels.filter(panel => panel.kind === 'chart').map(panel => [panel.id, panel]));
    return { ...dashboard, panels: dashboard.panels.map(panel => {
      const currentChart = currentCharts.get(panel.id);
      return panel.kind === 'chart' && currentChart && currentChart.chartView !== panel.chartView
        ? { ...panel, chartView: currentChart.chartView } : panel;
    }) };
  }
  return {
    ...previous,
    looseDashboards: previous.looseDashboards.map(restoreDashboard),
    folders: previous.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(restoreDashboard) })),
  };
}

export function useWorkspace() {
  const [snapshot, setSnapshot] = useState(() => readWorkspace());
  const [generation] = useState(storageGeneration);
  const latest = useRef(snapshot);
  const history = useRef<Workspace[]>([]);

  const syncSnapshot = useCallback((current: Snapshot) => {
    const synced = readWorkspace(current);
    if (synced.saved !== current.saved || synced.warning) history.current = [];
    return synced;
  }, []);

  const update = useCallback((next: Snapshot) => {
    latest.current = next;
    setSnapshot(next);
  }, []);

  useEffect(() => {
    function refresh() {
      if (!latest.current.warning) update(syncSnapshot(latest.current));
    }
    const sync = (event: StorageEvent) => {
      if (!latest.current.warning && event.storageArea === localStorage && matchesStorageChange(event, storageKey)) refresh();
    };
    window.addEventListener('storage', sync);
    refresh();
    return () => window.removeEventListener('storage', sync);
  }, [syncSnapshot, update]);

  const transact = useCallback(async (operation: (current: Snapshot) => Snapshot, requireSave = false) => {
    function expired() {
      if (generation === storageGeneration() && !isAccountStorageLocked()) return false;
      if (requireSave) throw new Error('Your session changed. Reopen the Builder before saving.');
      return true;
    }
    function applyTo(current: Snapshot) {
      if (expired()) return false;
      const next = operation(current);
      update(next);
      // The edit remains visible on quota failure, but callers must keep drafts
      // and never report a successful save for an in-memory change.
      return next.state !== current.state && !next.warning;
    }

    if (expired()) return false;
    if (latest.current.warning) return applyTo(latest.current);
    const locks = navigator.locks;
    if (locks) {
      let entered = false;
      try {
        return await locks.request(accountStorageKey(storageKey), () => {
          entered = true;
          if (expired()) return false;
          const current = latest.current;
          return applyTo(current.warning ? current : syncSnapshot(current));
        });
      } catch (error) {
        if (entered) throw error;
        return applyTo({ ...latest.current, warning: sessionWarning });
      }
    }
    return applyTo({ ...latest.current, warning: sessionWarning });
  }, [generation, syncSnapshot, update]);

  const apply: ApplyAction = useCallback(action => transact(current => {
    const next = applyWorkspaceAction(current, action);
    if (action.type === 'reset-view') history.current = [];
    else if (next.state !== current.state && !actionsOutsideUndo.has(action.type) &&
      (action.type !== 'update-market-data' || action.undoable !== false)) {
      history.current.push(current.state);
      if (history.current.length > historyLimit) history.current.shift();
    }
    return next;
  }), [transact]);

  // Builder scripts and the corresponding catalog entries share the workspace lock.
  // A stale tab must check both records after acquiring it, before either write.
  const commitBuilderProject: CommitBuilderProject = useCallback(async (key, prepare) => {
    await transact(current => {
      const { state, value, reconcile } = prepare(current.state);
      if (state !== current.state && current.warning) throw new Error('Cannot save changes to this workspace.');
      const previous = accountLocal.getItem(key);
      try {
        if (previous === null) markBuilderCreation(key);
        accountLocal.setItem(key, value);
      }
      catch { throw new Error('This browser could not save your scripts. Copy your code before leaving.'); }
      // Even if the current layout no longer contains the app/indicator, older
      // undo entries may still refer to it. Reconcile those entries too.
      const next = state === current.state ? current : persistWorkspace(current, state);
      if (state !== current.state && next.warning) {
        if (previous === null) accountLocal.removeItem(key);
        else accountLocal.setItem(key, previous);
        throw new Error('Could not save the workspace. Your scripts were not changed.');
      }
      // Keep unrelated dashboard edits undoable without restoring deleted scripts.
      // Stop at the first incompatible snapshot (e.g. a conflicting app name).
      const compatible: Workspace[] = [];
      for (let index = history.current.length - 1; index >= 0; index--) {
        try { compatible.push(reconcile(history.current[index])); }
        catch { break; }
      }
      history.current = compatible.reverse();
      return next;
    }, true);
    window.dispatchEvent(new window.Event(builderStorageChanged));
  }, [transact]);

  const undo = useCallback(() => transact(current => {
    const previous = history.current.pop();
    if (!previous) return current;
    const viewed = keepWorkspaceView(previous, workspaceView(current.state));
    const state = current.state.activeDashboardId && !viewed.activeDashboardId ? previous : viewed;
    return persistWorkspace(current, keepChartViews(state, current.state), state === previous);
  }), [transact]);

  const replaceAppearance = useCallback((expected: string, appearance: Appearance) => transact(current => {
    if (current.warning || signature(current.state.appearance) !== expected) return current;
    const next = persistWorkspace(current, { ...current.state, appearance });
    if (!next.warning) history.current = history.current.map(entry => ({ ...entry, appearance }));
    return next;
  }), [transact]);

  // The download was prepared from a specific raw snapshot. Compare it again
  // under the workspace lock before touching any current or tab-local state.
  const replaceWorkspace = useCallback((expected: string | null, incoming: Workspace,
    records: BuilderStoreChange[] = []) => transact(current => {
    if (current.warning || current.saved !== expected ||
        records.some(record => accountLocal.getItem(record.key) !== record.before)) return current;
    const state = keepWorkspaceView(incoming, workspaceView(current.state));
    // No awaits inside the workspace lock. Shrink first so that a full store
    // can still accept a replacement. Restore exact bytes on a quota failure.
    const writes = records.filter(r => r.after !== r.before)
      .sort((a, b) => ((a.after?.length ?? 0) - (a.before?.length ?? 0)) - ((b.after?.length ?? 0) - (b.before?.length ?? 0)));
    const written: BuilderStoreChange[] = [];
    function set(key: string, value: string | null) {
      if (value === null) accountLocal.removeItem(key);
      else accountLocal.setItem(key, value);
    }
    let next: Snapshot;
    try {
      for (const record of writes) {
        set(record.key, record.after);
        written.push(record);
      }
      next = persistWorkspace(current, state);
      if (next.warning && writes.length) throw new DOMException('Cannot save Builder workspace.', 'QuotaExceededError');
    } catch (reason) {
      for (const record of written.reverse()) set(record.key, record.before);
      throw reason;
    }
    if (next.warning) return { ...current, warning: next.warning };
    history.current = [];
    return next;
  }), [transact]);

  return { state: snapshot.state, apply, commitBuilderProject, undo, warning: snapshot.warning, replaceAppearance, replaceWorkspace };
}
