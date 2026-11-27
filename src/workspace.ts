export type StandardPage = 'home' | 'markets';
export type View = { kind: 'standard'; id: StandardPage } | { kind: 'dashboard'; id: string };
export type Dashboard = { id: string; name: string; bookmarked: boolean; generalBookmark?: boolean; separatorAfter?: boolean };
export type Folder = { id: string; name: string; dashboards: Dashboard[] };
export type LocatedDashboard = Dashboard & { folderId: string | null };
export type Workspace = {
  version: 1;
  bookmarks: Record<StandardPage, boolean>;
  folders: Folder[];
  looseDashboards: Dashboard[];
  activeFolderId: string | null;
  view: View;
  lastStandardPage?: StandardPage;
};

export type Action =
  | { type: 'toggle-standard'; id: StandardPage }
  | { type: 'select-standard'; id: StandardPage }
  | { type: 'select-folder'; id: string | null }
  | { type: 'select-dashboard'; id: string }
  | { type: 'toggle-dashboard'; folderId: string | null; id: string; scope: 'general' | 'folder' }
  | { type: 'create-folder'; id: string; name: string }
  | { type: 'rename-folder'; id: string; name: string }
  | { type: 'delete-folder'; id: string }
  | { type: 'create-dashboard'; folderId: string | null; id: string; name: string }
  | { type: 'toggle-dashboard-separator'; folderId: string | null; id: string }
  | { type: 'rename-dashboard'; folderId: string | null; id: string; name: string }
  | { type: 'move-dashboard'; folderId: string | null; id: string; destinationId: string | null }
  | { type: 'delete-dashboard'; folderId: string | null; id: string };

export const STORAGE_KEY = 'eagle.workspace.v1';
export const PAGE_NAMES: Record<StandardPage, string> = { home: 'Home', markets: 'Markets' };
export const STANDARD_PAGES: StandardPage[] = ['home', 'markets'];

export function initialWorkspace(): Workspace {
  return { version: 1, bookmarks: { home: true, markets: true }, folders: [], looseDashboards: [], activeFolderId: null, view: { kind: 'standard', id: 'home' }, lastStandardPage: 'home' };
}

export function activeFolder(state: Workspace) {
  return state.folders.find(folder => folder.id === state.activeFolderId);
}

export function allDashboards(state: Workspace): LocatedDashboard[] {
  return [
    ...state.looseDashboards.map(item => ({ ...item, folderId: null })),
    ...state.folders.flatMap(folder => folder.dashboards.map(item => ({ ...item, folderId: folder.id }))),
  ];
}

export function visibleDashboards(state: Workspace, dashboards = allDashboards(state)) {
  if (state.activeFolderId !== null) {
    return dashboards.filter(item => item.folderId === state.activeFolderId && item.bookmarked);
  }
  const current = state.view;
  if (current.kind === 'standard' && !state.bookmarks[current.id]) return [];
  return dashboards.filter(item => dashboardIsPinned(item, 'general') || (current.kind === 'dashboard' && item.id === current.id));
}

export function dashboardIsPinned(dashboard: LocatedDashboard, scope: 'general' | 'folder') {
  return scope === 'general' && dashboard.folderId !== null ? dashboard.generalBookmark === true : dashboard.bookmarked;
}

export function visibleStandardPages(state: Workspace, dashboardTabs = visibleDashboards(state)): StandardPage[] {
  if (state.activeFolderId === null && state.view.kind === 'standard' && !dashboardTabs.length) return [state.view.id];
  return STANDARD_PAGES.filter(id => state.bookmarks[id]);
}

export function hasDashboardName(dashboards: Dashboard[], name: string, exceptId?: string) {
  return dashboards.some(item => item.id !== exceptId && item.name.toLocaleLowerCase() === name.toLocaleLowerCase());
}

function dashboardGroup(state: Workspace, folderId: string | null) {
  return folderId === null ? state.looseDashboards : state.folders.find(folder => folder.id === folderId)?.dashboards;
}

function updateDashboards(state: Workspace, folderId: string | null, dashboards: Dashboard[]): Workspace {
  if (folderId === null) return { ...state, looseDashboards: dashboards };
  return { ...state, folders: state.folders.map(folder => folder.id === folderId ? { ...folder, dashboards } : folder) };
}

function dashboardWithoutFolder(dashboard: Dashboard): Dashboard {
  const { generalBookmark, ...item } = dashboard;
  return { ...item, bookmarked: generalBookmark === true };
}

function releaseFolderDashboards(looseDashboards: Dashboard[], folderDashboards: Dashboard[]) {
  const names = new Set([...looseDashboards, ...folderDashboards].map(item => item.name.toLocaleLowerCase()));
  const looseNames = new Set(looseDashboards.map(item => item.name.toLocaleLowerCase()));
  return folderDashboards.map(dashboard => {
    const item = dashboardWithoutFolder(dashboard);
    if (!looseNames.has(item.name.toLocaleLowerCase())) return item;
    for (let index = 2; ; index++) {
      const suffix = ` (${index})`;
      const name = item.name.slice(0, 80 - suffix.length).trimEnd() + suffix;
      if (names.has(name.toLocaleLowerCase())) continue;
      names.add(name.toLocaleLowerCase());
      return { ...item, name };
    }
  });
}

export function workspaceReducer(state: Workspace, action: Action): Workspace {
  switch (action.type) {
    case 'toggle-standard':
      return { ...state, bookmarks: { ...state.bookmarks, [action.id]: !state.bookmarks[action.id] } };
    case 'select-standard': {
      const keepFolder = state.bookmarks[action.id] && activeFolder(state)?.dashboards.some(item => item.bookmarked);
      return { ...state, activeFolderId: keepFolder ? state.activeFolderId : null, view: { kind: 'standard', id: action.id }, lastStandardPage: action.id };
    }
    case 'select-folder': {
      if (action.id !== null && !state.folders.some(item => item.id === action.id)) return state;
      const activeFolderId = state.activeFolderId === action.id ? null : action.id;
      return { ...state, activeFolderId };
    }
    case 'select-dashboard': {
      const dashboard = allDashboards(state).find(item => item.id === action.id);
      if (!dashboard) return state;
      const activeFolderId = state.activeFolderId === dashboard.folderId ? state.activeFolderId : null;
      return { ...state, activeFolderId, view: { kind: 'dashboard', id: action.id } };
    }
    case 'create-folder': {
      const name = action.name.trim();
      if (!name || name.length > 80 || state.folders.some(item => item.id === action.id || item.name.toLocaleLowerCase() === name.toLocaleLowerCase()) || allDashboards(state).some(item => item.id === action.id)) return state;
      return { ...state, folders: [...state.folders, { id: action.id, name, dashboards: [] }], activeFolderId: action.id };
    }
    case 'rename-folder': {
      const name = action.name.trim();
      if (!name || name.length > 80 || !state.folders.some(folder => folder.id === action.id)) return state;
      if (state.folders.some(folder => folder.id !== action.id && folder.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return state;
      return { ...state, folders: state.folders.map(folder => folder.id === action.id ? { ...folder, name } : folder) };
    }
    case 'delete-folder': {
      const folder = state.folders.find(item => item.id === action.id);
      if (!folder) return state;
      return {
        ...state,
        folders: state.folders.filter(item => item.id !== action.id),
        looseDashboards: [...state.looseDashboards, ...releaseFolderDashboards(state.looseDashboards, folder.dashboards)],
        activeFolderId: state.activeFolderId === action.id ? null : state.activeFolderId,
      };
    }
    case 'create-dashboard': {
      const dashboards = dashboardGroup(state, action.folderId);
      const name = action.name.trim();
      if (!dashboards || !name || name.length > 80 || hasDashboardName(dashboards, name)) return state;
      if (allDashboards(state).some(item => item.id === action.id) || state.folders.some(folder => folder.id === action.id)) return state;
      const updated = updateDashboards(state, action.folderId, [...dashboards, { id: action.id, name, bookmarked: false }]);
      return { ...updated, view: { kind: 'dashboard', id: action.id } };
    }
    case 'toggle-dashboard':
    case 'toggle-dashboard-separator':
    case 'rename-dashboard':
    case 'move-dashboard':
    case 'delete-dashboard': {
      const dashboards = dashboardGroup(state, action.folderId);
      const dashboard = dashboards?.find(item => item.id === action.id);
      if (!dashboards || !dashboard) return state;

      if (action.type === 'toggle-dashboard') {
        if (action.scope === 'folder' && action.folderId === null) return state;
        const updated = action.scope === 'general' && action.folderId !== null
          ? { ...dashboard, generalBookmark: !dashboard.generalBookmark }
          : { ...dashboard, bookmarked: !dashboard.bookmarked };
        return updateDashboards(state, action.folderId, dashboards.map(item => item.id === dashboard.id ? updated : item));
      }
      if (action.type === 'toggle-dashboard-separator') {
        const updated = { ...dashboard, separatorAfter: !dashboard.separatorAfter };
        return updateDashboards(state, action.folderId, dashboards.map(item => item.id === dashboard.id ? updated : item));
      }
      if (action.type === 'rename-dashboard') {
        const name = action.name.trim();
        if (!name || name.length > 80 || hasDashboardName(dashboards, name, dashboard.id)) return state;
        const updated = { ...dashboard, name };
        return updateDashboards(state, action.folderId, dashboards.map(item => item.id === dashboard.id ? updated : item));
      }

      const remaining = dashboards.filter(item => item.id !== dashboard.id);
      if (action.type === 'move-dashboard') {
        const destination = dashboardGroup(state, action.destinationId);
        if (!destination || action.destinationId === action.folderId || hasDashboardName(destination, dashboard.name)) return state;
        let moved = dashboard;
        if (action.destinationId === null) moved = dashboardWithoutFolder(dashboard);
        else if (action.folderId === null) moved = { ...dashboard, generalBookmark: dashboard.bookmarked, bookmarked: false };
        const sourceUpdated = updateDashboards(state, action.folderId, remaining);
        return updateDashboards(sourceUpdated, action.destinationId, [...destination, moved]);
      }

      const updated = updateDashboards(state, action.folderId, remaining);
      if (state.view.kind !== 'dashboard' || state.view.id !== dashboard.id) return updated;
      return { ...updated, view: { kind: 'standard', id: state.lastStandardPage ?? 'home' } };
    }
  }
}

// Validate persisted data before it can become navigation state.
export function parseWorkspace(value: string): Workspace | null {
  try {
    const state = JSON.parse(value) as Omit<Workspace, 'view' | 'looseDashboards'> & {
      view: View | { kind: 'folder'; id: string }; looseDashboards?: Dashboard[];
    };
    if (state?.version !== 1 || typeof state.bookmarks?.home !== 'boolean' || typeof state.bookmarks?.markets !== 'boolean' || !Array.isArray(state.folders)) return null;
    const ids = new Set<string>();
    const validIdentity = (item: { id: string; name: string }) => {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80) return false;
      ids.add(item.id);
      return true;
    };
    const validDashboards = (items: Dashboard[]) => Array.isArray(items) && items.every(item =>
      validIdentity(item) && typeof item.bookmarked === 'boolean' &&
      (item.generalBookmark === undefined || typeof item.generalBookmark === 'boolean') &&
      (item.separatorAfter === undefined || typeof item.separatorAfter === 'boolean'),
    );
    const looseDashboards = state.looseDashboards === undefined ? [] : state.looseDashboards;
    if (!validDashboards(looseDashboards)) return null;
    for (const folder of state.folders) {
      if (!validIdentity(folder) || !validDashboards(folder.dashboards)) return null;
    }
    if (state.activeFolderId !== null && !state.folders.some(folder => folder.id === state.activeFolderId)) return null;
    if (state.lastStandardPage !== undefined && !STANDARD_PAGES.includes(state.lastStandardPage)) return null;
    const view = state.view;
    if (!view) return null;
    if (view.kind === 'standard') {
      if (!STANDARD_PAGES.includes(view.id)) return null;
    } else if (view.kind === 'folder') {
      if (view.id !== state.activeFolderId || !state.folders.some(folder => folder.id === view.id)) return null;
      return { ...state, looseDashboards, view: { kind: 'standard', id: state.lastStandardPage ?? 'home' } };
    } else if (view.kind === 'dashboard') {
      if (!allDashboards({ ...state, looseDashboards, view }).some(item => item.id === view.id)) return null;
    } else return null;
    return { ...state, looseDashboards, view };
  } catch { return null; }
}
