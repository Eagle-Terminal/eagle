export type StandardPage = 'home' | 'markets';
export type View = { kind: 'standard'; id: StandardPage } | { kind: 'folder' | 'dashboard'; id: string };
export type Dashboard = { id: string; name: string; bookmarked: boolean };
export type Folder = { id: string; name: string; dashboards: Dashboard[] };
export type Workspace = {
  version: 1;
  bookmarks: Record<StandardPage, boolean>;
  folders: Folder[];
  activeFolderId: string | null;
  view: View;
  lastStandardPage?: StandardPage;
};

export type Action =
  | { type: 'toggle-standard'; id: StandardPage }
  | { type: 'select-standard'; id: StandardPage }
  | { type: 'select-folder'; id: string }
  | { type: 'select-dashboard'; folderId: string; id: string }
  | { type: 'toggle-dashboard'; folderId: string; id: string }
  | { type: 'create-folder'; id: string; name: string }
  | { type: 'create-dashboard'; folderId: string; id: string; name: string };

export const STORAGE_KEY = 'eagle.workspace.v1';
export const PAGE_NAMES: Record<StandardPage, string> = { home: 'Home', markets: 'Markets' };
export const STANDARD_PAGES: StandardPage[] = ['home', 'markets'];

export function initialWorkspace(): Workspace {
  return { version: 1, bookmarks: { home: true, markets: true }, folders: [], activeFolderId: null, view: { kind: 'standard', id: 'home' }, lastStandardPage: 'home' };
}

export function activeFolder(state: Workspace) {
  return state.folders.find(folder => folder.id === state.activeFolderId);
}

export function pinnedDashboards(state: Workspace) {
  return activeFolder(state)?.dashboards.filter(dashboard => dashboard.bookmarked) ?? [];
}

export function visibleStandardPages(state: Workspace): StandardPage[] {
  return STANDARD_PAGES.filter(id => state.bookmarks[id] || (state.view.kind === 'standard' && state.view.id === id));
}

export function workspaceReducer(state: Workspace, action: Action): Workspace {
  switch (action.type) {
    case 'toggle-standard':
      return { ...state, bookmarks: { ...state.bookmarks, [action.id]: !state.bookmarks[action.id] } };
    case 'select-standard':
      return { ...state, view: { kind: 'standard', id: action.id }, lastStandardPage: action.id };
    case 'select-folder': {
      const folder = state.folders.find(item => item.id === action.id);
      if (!folder) return state;
      if (state.activeFolderId === folder.id) {
        return { ...state, activeFolderId: null, view: state.view.kind === 'standard' ? state.view : { kind: 'standard', id: state.lastStandardPage ?? 'home' } };
      }
      const current = state.view;
      const keepView = current.kind === 'dashboard' && folder.dashboards.some(item => item.id === current.id);
      const first = folder.dashboards.find(item => item.bookmarked);
      return { ...state, activeFolderId: folder.id, view: keepView ? current : first ? { kind: 'dashboard', id: first.id } : { kind: 'folder', id: folder.id } };
    }
    case 'select-dashboard': {
      const folder = state.folders.find(item => item.id === action.folderId);
      if (!folder?.dashboards.some(item => item.id === action.id)) return state;
      return { ...state, activeFolderId: folder.id, view: { kind: 'dashboard', id: action.id } };
    }
    case 'toggle-dashboard':
      return { ...state, folders: state.folders.map(folder => folder.id !== action.folderId ? folder : {
        ...folder, dashboards: folder.dashboards.map(item => item.id === action.id ? { ...item, bookmarked: !item.bookmarked } : item),
      }) };
    case 'create-folder': {
      const name = action.name.trim();
      if (!name || name.length > 80 || state.folders.some(item => item.id === action.id || item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return state;
      return { ...state, folders: [...state.folders, { id: action.id, name, dashboards: [] }], activeFolderId: action.id, view: { kind: 'folder', id: action.id } };
    }
    case 'create-dashboard': {
      const folder = state.folders.find(item => item.id === action.folderId);
      const name = action.name.trim();
      if (!folder || !name || name.length > 80 || state.folders.some(item => item.dashboards.some(dashboard => dashboard.id === action.id)) || folder.dashboards.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) return state;
      return { ...state, activeFolderId: folder.id, view: { kind: 'dashboard', id: action.id }, folders: state.folders.map(item => item.id !== folder.id ? item : {
        ...item, dashboards: [...item.dashboards, { id: action.id, name, bookmarked: true }],
      }) };
    }
  }
}

// Validate persisted data before it can become navigation state.
export function parseWorkspace(value: string): Workspace | null {
  try {
    const state = JSON.parse(value) as Workspace;
    if (state?.version !== 1 || typeof state.bookmarks?.home !== 'boolean' || typeof state.bookmarks?.markets !== 'boolean' || !Array.isArray(state.folders)) return null;
    const ids = new Set<string>();
    const validIdentity = (item: { id: string; name: string }) => {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80) return false;
      ids.add(item.id);
      return true;
    };
    for (const folder of state.folders) {
      if (!validIdentity(folder) || !Array.isArray(folder.dashboards)) return null;
      for (const dashboard of folder.dashboards) if (!validIdentity(dashboard) || typeof dashboard.bookmarked !== 'boolean') return null;
    }
    if (state.activeFolderId !== null && !state.folders.some(folder => folder.id === state.activeFolderId)) return null;
    if (state.lastStandardPage !== undefined && !STANDARD_PAGES.includes(state.lastStandardPage)) return null;
    const view = state.view;
    if (!view) return null;
    if (view.kind === 'standard') {
      if (!STANDARD_PAGES.includes(view.id)) return null;
    } else if (view.kind === 'folder') {
      if (view.id !== state.activeFolderId || !activeFolder(state)) return null;
    } else if (view.kind === 'dashboard') {
      if (!activeFolder(state)?.dashboards.some(item => item.id === view.id)) return null;
    } else return null;
    return state;
  } catch { return null; }
}
