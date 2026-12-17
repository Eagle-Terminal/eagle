import { useCallback, useEffect, useRef, useState } from 'react';
import { allDashboards, initialWorkspace, keepWorkspaceView, parseWorkspace, workspaceReducer, workspaceView } from './workspace.ts';
import { validAssetAlertTrigger } from './dashboard/assetAlerts.ts';
import type { AssetAlert, AssetAlertTrigger } from './dashboard/assetAlerts.ts';
import type { Action, Dashboard, Workspace } from './workspace.ts';

const storageKey = 'eagle.workspace.v1'; // Keep the original key so saved workspaces can be upgraded.
const invalidWarning = 'Saved settings could not be restored. They are still in storage, and changes will apply in this tab.';
const historyLimit = 50;
const actionsOutsideUndo = new Set<Action['type']>(['select-folder', 'select-dashboard', 'open-settings', 'set-chart-view']);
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

function persistWorkspace(current: Snapshot, state: Workspace, changedView = false): Snapshot {
  if (current.warning) return { ...current, state };
  try {
    // A background tab can save changes without replacing the last page opened in another tab.
    const persisted = changedView || !current.savedView ? state : keepWorkspaceView(state, current.savedView);
    const saved = JSON.stringify(persisted);
    localStorage.setItem(storageKey, saved);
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

export type RemoteEvent = { seq: number; rule: AssetAlert; ruleId: string; complete: boolean; trigger: AssetAlertTrigger };
export function mergeRemoteEvents(state: Workspace, events: RemoteEvent[]) {
  const triggers = [...state.assetAlertTriggers ?? []];
  const known = new Set(triggers.map(t => t.id));
  let alerts = state.assetAlerts;
  for (const { trigger, rule, ruleId, complete } of events) {
    if (!validAssetAlertTrigger(trigger) || known.has(trigger.id) ||
        known.has(ruleId + ':' + trigger.at + ':0')) continue;
    known.add(trigger.id);
    triggers.push(trigger);
    if (complete) alerts = alerts?.map(item => item.id === ruleId && JSON.stringify(item) === JSON.stringify(rule)
      ? { ...item, enabled: false, completed: true } : item);
  }
  return triggers.length === (state.assetAlertTriggers?.length ?? 0) ? state :
    { ...state, assetAlerts: alerts, assetAlertTriggers: triggers.sort((a, b) => a.at - b.at) };
}

export function useWorkspace() {
  const [snapshot, setSnapshot] = useState(() => readWorkspace());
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
      if (!latest.current.warning && event.storageArea === localStorage && (event.key === storageKey || event.key === null)) refresh();
    };
    window.addEventListener('storage', sync);
    refresh();
    return () => window.removeEventListener('storage', sync);
  }, [syncSnapshot, update]);

  const transact = useCallback(async (operation: (current: Snapshot) => Snapshot) => {
    function applyTo(current: Snapshot) {
      const next = operation(current);
      update(next);
      return next.state !== current.state;
    }

    if (latest.current.warning) return applyTo(latest.current);
    const locks = navigator.locks;
    if (locks) {
      let entered = false;
      try {
        return await locks.request(storageKey, () => {
          entered = true;
          const current = latest.current;
          return applyTo(current.warning ? current : syncSnapshot(current));
        });
      } catch (error) {
        if (entered) throw error;
        return applyTo({ ...latest.current, warning: sessionWarning });
      }
    }
    return applyTo({ ...latest.current, warning: sessionWarning });
  }, [syncSnapshot, update]);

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

  const undo = useCallback(() => transact(current => {
    const previous = history.current.pop();
    if (!previous) return current;
    const viewed = keepWorkspaceView(previous, workspaceView(current.state));
    const state = current.state.activeDashboardId && !viewed.activeDashboardId ? previous : viewed;
    return persistWorkspace(current, keepChartViews(state, current.state), state === previous);
  }), [transact]);

  const restore = useCallback((data: Workspace, expected: string | null) => transact(current => {
    const next = parseWorkspace(JSON.stringify(data));
    if (!next || current.warning || current.saved !== expected) return current;
    // Keep a rollback copy in this tab before replacing local data.
    try { window.sessionStorage.setItem('eagle.before-restore.v1', JSON.stringify(current.state)); } catch { return current; }
    const restored = persistWorkspace(current, next, true);
    if (restored.warning) return current;
    history.current = [];
    return restored;
  }), [transact]);
  const receive = useCallback((events: RemoteEvent[]) => transact(current => {
    const next = mergeRemoteEvents(current.state, events);
    if (next === current.state) return current;
    history.current = history.current.map(item => mergeRemoteEvents(item, events));
    return persistWorkspace(current, next);
  }), [transact]);
  return { state: snapshot.state, saved: snapshot.saved, restore, receive, apply, undo, warning: snapshot.warning };
}
