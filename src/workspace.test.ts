import test from 'node:test';
import assert from 'node:assert/strict';
import { allDashboards, BRAND_DIVIDER, HOME_DASHBOARD_ID, MARKETS_DASHBOARD_ID, dashboardIsPinned, dashboardTabQualifiers, initialWorkspace, keepWorkspaceView, parseWorkspace, topbarDividerGaps, visibleDashboards, workspaceReducer as reduce } from './workspace.ts';
import type { TopbarDivider, Workspace } from './workspace.ts';
import { DEFAULT_MARKET, watchlistState } from './dashboard/marketData.ts';
import { serializeWorkspace } from './dashboard/workspaceCompatibility.ts';
import { emptyStrategy } from './dashboard/strategies.ts';

function screener(): Workspace {
  let state = reduce(initialWorkspace(), { type: 'create-folder', id: 'screener', name: 'Screener' });
  for (let index = 1; index <= 3; index++) state = reduce(state, { type: 'create-dashboard', folderId: 'screener', id: `d${index}`, name: `Dashboard ${index}` });
  return state;
}

test('restores legacy Themes views on the dashboard and retains appearance without custom movement colors', () => {
  const legacy = { ...initialWorkspace(), settingsSection: 'themes',
    appearance: { theme: 'golden-hour', scale: 1.15, positive: { color: '#abbc69', bright: false }, negative: { color: '#e86c4d', bright: true } } };
  const restored = parseWorkspace(JSON.stringify(legacy))!;
  assert.equal(restored.activeDashboardId, HOME_DASHBOARD_ID);
  assert.equal(restored.settingsSection, undefined);
  assert.deepEqual(restored.appearance, { theme: 'golden-hour', scale: 1.15 });
});

test('fixed folders and Home are protected while supporting navigation', () => {
  let state = initialWorkspace();
  assert.deepEqual(state.folders.map(folder => folder.name), ['Home', 'Markets', 'Research', 'Journal']);
  assert.deepEqual(allDashboards(state).map(item => item.name), ['Home', 'Markets', 'Dashboard', 'Trades', 'Notebook', 'Model Books']);
  assert.equal(state.activeDashboardId, HOME_DASHBOARD_ID);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, HOME_DASHBOARD_ID]);
  for (const { id } of state.folders) {
    assert.equal(reduce(state, { type: 'delete-folder', id }), state);
    assert.equal(reduce(state, { type: 'rename-folder', id, name: 'Renomeada' }), state);
    assert.equal(reduce(state, { type: 'select-folder', id }).activeFolderId, id);
  }
  const target = { folderId: state.folders[0].id, id: HOME_DASHBOARD_ID };
  assert.equal(state.folders[0].dashboards[0].id, HOME_DASHBOARD_ID);
  assert.deepEqual(state.looseDashboards, []);
  for (const action of [
    { type: 'rename-dashboard', ...target, name: 'New Home' },
    { type: 'move-dashboard', ...target, destinationId: null },
    { type: 'delete-dashboard', ...target },
    { type: 'toggle-dashboard-separator', ...target },
  ] as const) assert.equal(reduce(state, action), state);
  state = reduce(state, { type: 'toggle-dashboard', ...target, scope: 'general' });
  assert.deepEqual(visibleDashboards(state).map(item => item.name), ['Markets', 'Home']);
  assert.equal(reduce(state, { type: 'select-dashboard', id: HOME_DASHBOARD_ID }).activeDashboardId, HOME_DASHBOARD_ID);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
});

test('a dashboard can be created without a folder and listed alongside dashboards from folders', () => {
  let state = screener();
  state = reduce(state, { type: 'select-folder', id: null });
  state = reduce(state, { type: 'create-dashboard', folderId: null, id: 'tracker', name: 'Theme Tracker' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(state.looseDashboards, [{ id: 'tracker', name: 'Theme Tracker', bookmarked: false }]);
  assert.deepEqual(allDashboards(state).filter(item => item.id !== HOME_DASHBOARD_ID && item.id !== MARKETS_DASHBOARD_ID && item.folderName !== 'Journal').map(item => item.id), ['tracker', 'd1', 'd2', 'd3']);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, 'tracker']);
});

test('a folder and the general list show independent pinned tabs, even for the same dashboard', () => {
  let state = screener();
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd1' });
  state = reduce(state, { type: 'create-folder', id: 'other', name: 'Other' });
  state = reduce(state, { type: 'create-dashboard', folderId: 'other', id: 'tracker', name: 'Tracker' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'other', id: 'tracker' });
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.equal(state.activeFolderId, 'screener');
  assert.equal(state.activeDashboardId, 'tracker');
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
  state = reduce(state, { type: 'select-dashboard', id: 'd2' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd2']);
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, 'tracker', 'd2']);
  const folderOnly = allDashboards(state).find(item => item.id === 'd1')!;
  assert.equal(dashboardIsPinned(folderOnly, 'general'), false);
  assert.equal(dashboardIsPinned(folderOnly, 'folder'), true);
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, 'tracker', 'd1', 'd2']);
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d2']);
});

test('pin order is independent per view and re-pinning appends to that view', () => {
  let state = screener();
  for (const id of ['d3', 'd1']) state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id });
  for (const id of ['d1', 'd3']) state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d3', 'd1']);

  for (let count = 0; count < 2; count++) state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd3' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd3']);
  state = reduce(state, { type: 'select-folder', id: null });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, 'd1', 'd3']);

  for (let count = 0; count < 2; count++) state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  const restored = parseWorkspace(JSON.stringify(state))!;
  assert.deepEqual(visibleDashboards(restored).map(item => item.id), [MARKETS_DASHBOARD_ID, 'd3', 'd1']);
  assert.deepEqual(allDashboards(restored).filter(item => item.folderId === 'screener').map(item => item.id), ['d1', 'd2', 'd3']);
  state = reduce(restored, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd3']);
});

test('legacy pins keep their existing order ahead of newly pinned dashboards', () => {
  const old: Workspace = {
    ...initialWorkspace(),
    activeDashboardId: null,
    looseDashboards: [...initialWorkspace().looseDashboards, ...['a', 'b', 'c'].map((id, index) => ({ id, name: id, bookmarked: index !== 0 }))],
  };
  let state = parseWorkspace(JSON.stringify(old))!;
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['b', 'c', MARKETS_DASHBOARD_ID]);
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: null, id: 'a' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['b', 'c', MARKETS_DASHBOARD_ID, 'a']);
});

test('only the currently open unpinned dashboard appears alongside pinned dashboards', () => {
  let state = screener();
  state = reduce(state, { type: 'select-folder', id: null });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, 'd1', 'd3']);
  state = reduce(state, { type: 'select-dashboard', id: 'd2' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, 'd1', 'd2']);
  state = reduce(state, { type: 'select-dashboard', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), [MARKETS_DASHBOARD_ID, 'd1']);
  assert.equal(state.activeDashboardId, 'd1');
});

test('deleting the selected folder releases its dashboards and preserves IDs, general pins and the open page', () => {
  let state = screener();
  state = reduce(state, { type: 'create-dashboard', folderId: null, id: 'loose', name: 'dashboard 3' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd2' });
  state = reduce(state, { type: 'toggle-dashboard-separator', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'select-dashboard', id: 'd3' });
  const bookmarkOrder = allDashboards(state).find(item => item.id === 'd3')?.generalBookmarkOrder;
  state = reduce(state, { type: 'delete-folder', id: 'screener' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(state.folders.map(folder => folder.id), initialWorkspace().folders.map(folder => folder.id));
  assert.equal(state.activeDashboardId, 'd3');
  assert.deepEqual(state.looseDashboards.map(item => item.id), ['loose', 'd1', 'd2', 'd3']);
  assert.deepEqual(state.looseDashboards.find(item => item.id === 'd3'), { id: 'd3', name: 'Dashboard 3 (2)', bookmarked: true, bookmarkOrder, separatorAfter: true });
  assert.equal(state.looseDashboards.find(item => item.id === 'd2')?.bookmarked, false);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
});

test('moving the open dashboard out of its folder preserves its general pin, separator, and page', () => {
  let state = screener();
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'toggle-dashboard-separator', folderId: 'screener', id: 'd3' });
  const bookmarkOrder = allDashboards(state).find(item => item.id === 'd3')?.generalBookmarkOrder;
  state = reduce(state, { type: 'move-dashboard', folderId: 'screener', destinationId: null, id: 'd3' });
  assert.equal(state.activeDashboardId, 'd3');
  assert.deepEqual(state.looseDashboards, [{ id: 'd3', name: 'Dashboard 3', bookmarked: true, bookmarkOrder, separatorAfter: true }]);
  assert.equal(state.folders.find(folder => folder.id === 'screener')?.dashboards.length, 2);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
});

test('renaming a folder preserves both types of pin and rejects a name used by another folder', () => {
  let state = screener();
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'create-folder', id: 'other', name: 'Research' });
  assert.equal(reduce(state, { type: 'rename-folder', id: 'screener', name: ' research ' }), state);
  const dashboards = state.folders.find(folder => folder.id === 'screener')?.dashboards;
  state = reduce(state, { type: 'rename-folder', id: 'screener', name: ' Ideas ' });
  const renamed = state.folders.find(folder => folder.id === 'screener');
  assert.equal(renamed?.name, 'Ideas');
  assert.equal(renamed?.dashboards, dashboards);
});

test('names are trimmed, duplicate names are refused within their scope, and folders keep separate dashboards', () => {
  let state = reduce(initialWorkspace(), { type: 'create-folder', id: 'one', name: ' Screener ' });
  assert.equal(state.folders.find(folder => folder.id === 'one')?.name, 'Screener');
  assert.equal(reduce(state, { type: 'create-folder', id: 'duplicate', name: 'screener' }), state);
  assert.equal(reduce(state, { type: 'create-folder', id: 'blank', name: '   ' }), state);
  state = reduce(state, { type: 'create-dashboard', folderId: 'one', id: 'first', name: 'Overview' });
  assert.equal(reduce(state, { type: 'create-dashboard', folderId: 'one', id: 'duplicate', name: 'overview' }), state);
  state = reduce(state, { type: 'create-folder', id: 'two', name: 'Other' });
  state = reduce(state, { type: 'create-dashboard', folderId: 'two', id: 'second', name: 'Overview' });
  assert.equal(state.folders.find(folder => folder.id === 'two')?.dashboards[0].name, 'Overview');
});

test('only conflicting tab names display their folder or Sem pasta', () => {
  const dashboards = [
    { id: 'one', name: 'Overview', bookmarked: true, folderId: 'ideas', folderName: 'Ideias' },
    { id: 'two', name: 'overview', bookmarked: true, folderId: 'research', folderName: 'Research' },
    { id: 'solo', name: 'Overview', bookmarked: true, folderId: null },
    { id: 'home-dashboard', name: 'HOME', bookmarked: true, folderId: null },
    { id: 'unique', name: 'Tracker', bookmarked: true, folderId: null },
  ];
  assert.deepEqual(dashboardTabQualifiers(dashboards), ['Pasta Ideias', 'Pasta Research', 'Sem pasta', undefined, undefined]);
  assert.deepEqual(dashboardTabQualifiers(dashboards.slice(0, 2)), ['Ideias', 'Research']);
});

test('top bar divider sides share one visual gap and the visible divider can be removed', () => {
  const home = HOME_DASHBOARD_ID;
  const dashboard = 'd1';
  const homeRight: TopbarDivider = { dashboardId: home, side: 'right' };
  const dashboardLeft: TopbarDivider = { dashboardId: dashboard, side: 'left' };
  let state = reduce(screener(), { type: 'add-topbar-divider', divider: homeRight });
  assert.equal(reduce(state, { type: 'add-topbar-divider', divider: homeRight }), state);
  state = reduce(state, { type: 'add-topbar-divider', divider: dashboardLeft });
  const gaps = topbarDividerGaps([home, dashboard], state);
  assert.deepEqual([...gaps], [[0, [BRAND_DIVIDER]], [1, [homeRight, dashboardLeft]]]);
  assert.deepEqual([...topbarDividerGaps([home], state)], [[0, [BRAND_DIVIDER]], [1, [homeRight]]]);
  state = reduce(state, { type: 'remove-topbar-divider', dividers: gaps.get(1)! });
  assert.deepEqual([...topbarDividerGaps([home, dashboard], state)], [[0, [BRAND_DIVIDER]]]);
});

test('the divider after EAGLE is on by default and can be removed and restored without tabs', () => {
  let state = initialWorkspace();
  assert.deepEqual([...topbarDividerGaps([], state)], [[0, [BRAND_DIVIDER]]]);
  state = reduce(state, { type: 'remove-topbar-divider', dividers: [BRAND_DIVIDER] });
  const restored = parseWorkspace(JSON.stringify(state))!;
  assert.equal(topbarDividerGaps([], restored).size, 0);
  state = reduce(restored, { type: 'add-topbar-divider', divider: BRAND_DIVIDER });
  assert.deepEqual([...topbarDividerGaps([], state)], [[0, [BRAND_DIVIDER]]]);

  const firstTabId = HOME_DASHBOARD_ID;
  const tabDivider: TopbarDivider = { dashboardId: firstTabId, side: 'left' };
  state = reduce(state, { type: 'add-topbar-divider', divider: tabDivider });
  const gap = topbarDividerGaps([firstTabId], state).get(0)!;
  assert.deepEqual(gap, [BRAND_DIVIDER, tabDivider]);
  state = reduce(state, { type: 'remove-topbar-divider', dividers: gap });
  assert.equal(topbarDividerGaps([firstTabId], state).size, 0);
});

test('saved top bar dividers follow dashboard IDs and are cleared when the dashboard is deleted', () => {
  let state = screener();
  const divider: TopbarDivider = { dashboardId: 'd1', side: 'right' };
  state = reduce(state, { type: 'add-topbar-divider', divider });
  state = reduce(state, { type: 'move-dashboard', folderId: 'screener', id: 'd1', destinationId: null });
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
  state = reduce(state, { type: 'delete-dashboard', folderId: null, id: 'd1' });
  assert.deepEqual(state.topbarDividers, []);
  assert.equal(parseWorkspace(JSON.stringify({ ...state, topbarDividers: [divider] })), null);
});

test('divider shape is saved per gap and applies to every divider sharing that gap', () => {
  const id = 'd1';
  let state = reduce(screener(), { type: 'add-topbar-divider', divider: { dashboardId: id, side: 'left' } });
  state = reduce(state, { type: 'add-topbar-divider', divider: { dashboardId: id, side: 'right' } });
  const first = topbarDividerGaps([id], state).get(0)!;
  state = reduce(state, { type: 'set-topbar-divider-shape', dividers: first, shape: 'dot' });

  const saved = parseWorkspace(JSON.stringify(state))!;
  const gaps = topbarDividerGaps([id], saved);
  assert.deepEqual(gaps.get(0)?.map(item => item.shape), ['dot', 'dot']);
  assert.equal(gaps.get(1)?.[0].shape, undefined);

  state = reduce(saved, { type: 'set-topbar-divider-shape', dividers: gaps.get(0)!, shape: 'line' });
  assert.deepEqual(topbarDividerGaps([id], state).get(0)?.map(item => item.shape), ['line', 'line']);
});

test('cross-tab changes preserve the local view and recover when its dashboard is removed', () => {
  const current = screener();
  const saved = reduce(current, { type: 'create-dashboard', id: 'solo', name: 'Tracker', folderId: null });
  const synced = keepWorkspaceView({ ...saved, activeFolderId: null }, current);
  assert.equal(synced.activeFolderId, 'screener');
  assert.equal(synced.activeDashboardId, current.activeDashboardId);
  assert.equal(synced.looseDashboards.find(item => item.id === 'solo')?.name, 'Tracker');

  const withoutFolder = reduce(saved, { type: 'delete-folder', id: 'screener' });
  const withoutDashboard = reduce(withoutFolder, { type: 'delete-dashboard', id: 'd3', folderId: null });
  const recovered = keepWorkspaceView(withoutDashboard, current);
  assert.equal(recovered.activeFolderId, null);
  assert.equal(recovered.activeDashboardId, null);
});

test('saved state restores folder selection, active dashboard and bookmarks exactly', () => {
  const state = reduce(screener(), { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd1' });
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
});

test('a version 1 workspace gains Home and keeps user pins and dividers', () => {
  const state = reduce(screener(), { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  const folders = state.folders.filter(folder => folder.id === 'screener');
  const legacy = {
    version: 1,
    bookmarks: { home: true, markets: true },
    folders,
    activeFolderId: null,
    view: { kind: 'standard', id: 'markets' },
    topbarDividers: [{ tab: { kind: 'standard', id: 'home' }, side: 'right' }, { tab: { kind: 'dashboard', id: 'd1' }, side: 'left' }],
  };
  const upgraded = parseWorkspace(JSON.stringify(legacy))!;
  assert.deepEqual(upgraded.folders.find(folder => folder.id === 'screener'), folders[0]);
  assert.equal(upgraded.activeDashboardId, null);
  assert.deepEqual(visibleDashboards(upgraded).map(item => item.id), [MARKETS_DASHBOARD_ID, 'd1']);
  assert.deepEqual(upgraded.topbarDividers, [
    { dashboardId: HOME_DASHBOARD_ID, side: 'right' }, { dashboardId: 'd1', side: 'left' },
  ]);
  assert.deepEqual(parseWorkspace(JSON.stringify(upgraded)), upgraded);
  const folderView = parseWorkspace(JSON.stringify({ ...legacy, activeFolderId: 'screener', view: { kind: 'folder', id: 'screener' } }))!;
  assert.equal(folderView.activeFolderId, 'screener');
  assert.equal(folderView.activeDashboardId, null);
  const dashboardView = parseWorkspace(JSON.stringify({ ...legacy, view: { kind: 'dashboard', id: 'd2' } }))!;
  assert.equal(dashboardView.activeDashboardId, 'd2');
});

test('version 2 replaces Classic while preserving custom dashboards and folder contents', () => {
  const marketsId = 'eagle-classic:markets';
  const chart = { id: 'p1', kind: 'chart', x: 0, y: 0, w: 8, h: 8 };
  const legacy = {
    version: 2,
    folders: [
      { id: 'eagle-classic', name: 'Classic', dashboards: [
        { id: HOME_DASHBOARD_ID, name: 'Home', bookmarked: false, generalBookmark: true, generalBookmarkOrder: 2 },
        { id: marketsId, name: 'Markets', bookmarked: false },
        { id: 'custom', name: 'Overview', bookmarked: false, generalBookmark: true, generalBookmarkOrder: 3, panels: [chart] },
      ] },
      { id: 'my-research', name: 'research', dashboards: [{ id: 'report', name: 'Report', bookmarked: true }] },
    ],
    looseDashboards: [{ id: 'user-home', name: 'Home', bookmarked: false }],
    activeFolderId: 'eagle-classic',
    activeDashboardId: marketsId,
    topbarDividers: [{ dashboardId: marketsId, side: 'left' }, { dashboardId: HOME_DASHBOARD_ID, side: 'right' }],
  };
  const upgraded = parseWorkspace(JSON.stringify(legacy))!;
  assert.deepEqual(upgraded.folders.map(folder => folder.name), ['Home', 'Markets', 'Research', 'Journal']);
  assert.equal(upgraded.folders.find(folder => folder.id === 'my-research')?.dashboards[0].id, 'report');
  assert.equal(reduce(upgraded, { type: 'delete-folder', id: 'my-research' }), upgraded);
  assert.deepEqual(visibleDashboards(upgraded).map(item => item.id), [MARKETS_DASHBOARD_ID, HOME_DASHBOARD_ID, 'custom']);
  assert.deepEqual(upgraded.looseDashboards.find(item => item.id === 'custom')?.panels, [chart]);
  assert.deepEqual(upgraded.topbarDividers, [{ dashboardId: HOME_DASHBOARD_ID, side: 'right' }]);
  assert.equal(upgraded.activeFolderId, null);
  assert.equal(upgraded.activeDashboardId, null);
  const renamed = reduce(upgraded, { type: 'rename-dashboard', id: 'user-home', folderId: null, name: 'My Home' });
  assert.equal(renamed.looseDashboards.find(item => item.id === 'user-home')?.name, 'My Home');
  assert.deepEqual(parseWorkspace(JSON.stringify(upgraded)), upgraded);
});

test('moves a loose Home into the fixed folder and keeps its pin and divider', () => {
  const state = initialWorkspace();
  const [home, ...folders] = state.folders;
  const divider = { dashboardId: HOME_DASHBOARD_ID, side: 'right' } as const;
  const dashboard = { ...home.dashboards[0], bookmarked: true, bookmarkOrder: 3 };
  const old = { ...state, folders, looseDashboards: [dashboard], activeDashboardId: HOME_DASHBOARD_ID, topbarDividers: [divider] };
  const saved = parseWorkspace(JSON.stringify(old))!;
  assert.deepEqual(saved.folders[0], { ...home, dashboards: [dashboard] });
  assert.deepEqual(saved.looseDashboards, []);
  assert.deepEqual(saved.topbarDividers, [divider]);
  const opened = reduce(saved, { type: 'select-folder', id: home.id });
  assert.equal(opened.activeDashboardId, HOME_DASHBOARD_ID);
  assert.deepEqual(visibleDashboards(opened).map(item => item.id), [HOME_DASHBOARD_ID]);
});

test('saved Gráfico becomes Markets and retains its identity and dashboards', () => {
  const state = initialWorkspace();
  const [home, markets, ...otherFolders] = state.folders;
  const chart = { ...markets, id: 'previous-chart', name: 'Gráfico', dashboards: [{ id: 'chart-dashboard', name: 'Chart', bookmarked: true }] };
  const custom = { id: 'custom-markets', name: 'markets', dashboards: [] };
  const upgraded = parseWorkspace(JSON.stringify({
    ...state,
    version: 3,
    folders: [home, chart, ...otherFolders, custom],
    activeFolderId: chart.id,
    activeDashboardId: 'chart-dashboard',
  }))!;
  assert.deepEqual(upgraded.folders[1], { ...chart, name: 'Markets', dashboards: [markets.dashboards[0], ...chart.dashboards] });
  assert.deepEqual(upgraded.folders.at(-1), { ...custom, name: 'Markets (2)' });
  assert.equal(upgraded.activeFolderId, chart.id);
  assert.equal(upgraded.activeDashboardId, 'chart-dashboard');
  assert.equal(reduce(upgraded, { type: 'delete-folder', id: chart.id }), upgraded);
  assert.deepEqual(parseWorkspace(JSON.stringify(upgraded)), upgraded);
});

test('invalid saved data is rejected, including missing dashboard references', () => {
  assert.equal(parseWorkspace('{broken'), null);
  assert.equal(parseWorkspace('null'), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), activeFolderId: 'missing' })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), activeDashboardId: 'missing' })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), folders: [] })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), folders: [null] })), null);
});

test('dashboard panels are saved on user dashboards, follow moves and are validated when restored', () => {
  const chart = { id: 'p1', kind: 'chart', x: 0, y: 0, w: 8, h: 8 };
  let state = reduce(screener(), { type: 'set-dashboard-panels', folderId: 'screener', id: 'd1', panels: [chart] });
  assert.deepEqual(state.folders.find(folder => folder.id === 'screener')?.dashboards[0].panels, [chart]);
  const withHomePanel = reduce(state, { type: 'set-dashboard-panels', folderId: state.folders[0].id, id: HOME_DASHBOARD_ID, panels: [chart] });
  assert.deepEqual(parseWorkspace(JSON.stringify(withHomePanel))?.folders[0].dashboards[0].panels, [chart]);
  for (const panels of [[{ ...chart, w: 0 }], [{ ...chart, x: 30 }], [{ ...chart, y: -1 }], [{ ...chart, kind: '' }], [chart, chart], [{ ...chart, x: 1.5 }]]) {
    assert.equal(reduce(state, { type: 'set-dashboard-panels', folderId: 'screener', id: 'd1', panels }), state);
  }
  state = reduce(state, { type: 'move-dashboard', folderId: 'screener', id: 'd1', destinationId: null });
  assert.deepEqual(state.looseDashboards.find(item => item.id === 'd1')?.panels, [chart]);
  // A saved layout taller than the grid keeps its height.
  const tall = reduce(state, { type: 'set-dashboard-panels', folderId: null, id: 'd1', panels: [{ ...chart, y: 40 }] });
  assert.deepEqual(parseWorkspace(JSON.stringify(tall)), tall);
  const saved = JSON.parse(JSON.stringify(state));
  const dashboardIndex = state.looseDashboards.findIndex(item => item.id === 'd1');
  saved.looseDashboards[dashboardIndex].panels = [{ ...chart, w: 'wide' }];
  assert.equal(parseWorkspace(JSON.stringify(saved)), null);
});

test('Markets opens its four-panel layout and restoration preserves changes to it', () => {
  const initial = initialWorkspace();
  const folder = initial.folders.find(item => item.name === 'Markets')!;
  const legacy = { ...initial, folders: initial.folders.map(item => item === folder
    ? { ...item, dashboards: [{ id: 'existing', name: 'Markets', bookmarked: true }] } : item) };
  const migrated = parseWorkspace(JSON.stringify(legacy))!;
  const filtered = reduce(migrated, { type: 'select-folder', id: folder.id });
  assert.equal(filtered.activeDashboardId, HOME_DASHBOARD_ID);
  const opened = reduce(filtered, { type: 'select-dashboard', id: MARKETS_DASHBOARD_ID });
  assert.equal(opened.activeDashboardId, MARKETS_DASHBOARD_ID);
  const unpinned = reduce(opened, { type: 'toggle-dashboard', folderId: folder.id, id: MARKETS_DASHBOARD_ID, scope: 'folder' });
  assert.deepEqual(visibleDashboards(unpinned).map(item => item.id), ['existing', MARKETS_DASHBOARD_ID]);
  const home = (state: Workspace) => reduce(state, { type: 'select-dashboard', id: HOME_DASHBOARD_ID });
  assert.deepEqual(visibleDashboards(home(opened)).map(item => item.id), [MARKETS_DASHBOARD_ID, HOME_DASHBOARD_ID]);
  assert.deepEqual(visibleDashboards(home(unpinned)).map(item => item.id), [HOME_DASHBOARD_ID]);
  const dashboards = allDashboards(opened).filter(item => item.folderId === folder.id);
  assert.deepEqual(dashboards.map(item => item.name), ['Markets (2)', 'Markets']);
  assert.deepEqual(dashboards[0].panels?.map(({ kind, x, y }) => [kind, x, y]), [
    ['fundamentals', 0, 0], ['notes', 0, 20], ['chart', 8, 0], ['watchlist', 8, 23],
  ]);
  const changed = reduce(opened, { type: 'set-dashboard-panels', folderId: folder.id, id: MARKETS_DASHBOARD_ID, panels: [] });
  assert.deepEqual(parseWorkspace(JSON.stringify(changed)), changed);
});

test('a watchlist da conta aparece em Home e Markets com seleção e lateral independentes', () => {
  const state = initialWorkspace();
  const home = state.folders[0].dashboards[0];
  const markets = state.folders[1].dashboards[0];
  home.panels = [
    { id: 'one', kind: 'watchlist', x: 0, y: 0, w: 18, h: 18 },
    { id: 'two', kind: 'watchlist', x: 18, y: 0, w: 18, h: 18 },
  ];
  const add = reduce(parseWorkspace(JSON.stringify(state))!, {
    type: 'update-market-data', folderId: state.folders[1].id, id: markets.id,
    update: data => ({ ...data, listId: 'ftmo', lists: [...data.lists, {
      id: 'ftmo', name: 'FTMO', folderId: 'my-watchlists', symbols: ['AAPL'],
      columns: [{ id: 'Ticker', width: 120 }], screen: { condition: 'PRICE > MA200' },
    }] }),
  });
  const changed = reduce(add, {
    type: 'update-market-data', folderId: state.folders[0].id, id: home.id, watchlistPanelId: 'two',
    update: data => ({ ...data, listId: 'ftmo', treeCollapsed: true,
      folders: data.folders.map(folder => folder.id === 'my-watchlists' ? { ...folder, closed: true } : folder),
      lists: data.lists.map(list =>
      list.id === 'ftmo' ? { ...list, symbols: [...list.symbols, 'MSFT'] } : list) }),
  });
  const raw = serializeWorkspace(changed);
  assert.equal(raw.split('"name":"FTMO"').length, 2);
  const reopened = parseWorkspace(raw)!;
  const [first, second] = reopened.folders[0].dashboards[0].panels!;
  assert.equal(first.watchlist, undefined);
  assert.equal(second.watchlist?.treeCollapsed, true);
  assert.equal(second.watchlist?.folders.find(folder => folder.id === 'my-watchlists')?.closed, true);
  assert.equal(reopened.folders[1].dashboards[0].marketData?.folders.find(folder => folder.id === 'my-watchlists')?.closed, undefined);
  assert.equal(reopened.folders[0].dashboards[0].marketData?.listId, undefined);
  assert.equal(reopened.folders[1].dashboards[0].marketData?.listId, 'ftmo');
  assert.deepEqual(reopened.folders[1].dashboards[0].marketData?.lists.at(-1)?.symbols, ['AAPL', 'MSFT']);
  assert.deepEqual(second.watchlist?.lists.at(-1)?.screen, { condition: 'PRICE > MA200' });
  assert.equal(initialWorkspace().accountMarket, undefined);
});

test('migra as listas antigas de páginas e caixas sem perder histórico ou duplicar as listas fixas', () => {
  const state = initialWorkspace();
  const home = state.folders[0].dashboards[0];
  const markets = state.folders[1].dashboards[0];
  home.marketData = { ...DEFAULT_MARKET, lists: [...DEFAULT_MARKET.lists,
    { id: 'home', name: 'Home list', folderId: null, symbols: ['AAPL'] }] };
  markets.marketData = { ...DEFAULT_MARKET, lists: [...DEFAULT_MARKET.lists,
    { id: 'ftmo', name: 'FTMO', folderId: null, symbols: ['MSFT'], history: { '2026-03-13': ['MSFT'] } }] };
  markets.panels!.find(panel => panel.kind === 'watchlist')!.watchlist = watchlistState({
    ...DEFAULT_MARKET, lists: [...DEFAULT_MARKET.lists, { id: 'ftmo', name: 'FTMO', folderId: null, symbols: ['NVDA'] }],
  });
  const migrated = parseWorkspace(JSON.stringify(state))!;
  const lists = migrated.accountMarket!.lists;
  assert.equal(lists.length, DEFAULT_MARKET.lists.length + 2);
  assert.deepEqual(lists.find(list => list.id === 'ftmo')?.symbols, ['MSFT', 'NVDA']);
  assert.deepEqual(lists.find(list => list.id === 'ftmo')?.history, { '2026-03-13': ['MSFT'] });
  assert.deepEqual(parseWorkspace(serializeWorkspace(migrated))!.accountMarket, migrated.accountMarket);
});

test('migrates legacy watchlists to Universe and Favorites without discarding user settings', () => {
  const state = initialWorkspace();
  const [home, folder] = state.folders;
  const [dashboard] = folder.dashboards;
  const universe = DEFAULT_MARKET.lists[0];
  const legacy = {
    ...DEFAULT_MARKET, hasUniverseDefaults: undefined, hasEmptyMarketDefaults: undefined, notes: { ORBX: 'Nota salva' },
    folders: DEFAULT_MARKET.folders.filter(item => item.name !== 'Favorites'),
    noteBook: { folders: [], entries: {
      checklist: { title: 'Checklist', text: 'Review fundamentals, technical context, and risk.', favorite: true },
      'saved-note': { title: 'Saved note', text: 'My notes' },
    }, order: ['note:checklist', 'note:saved-note'] satisfies ('note:checklist' | 'note:saved-note')[] },
    lists: [
      { id: 'screen', name: 'SCREENER', folderId: 'universe', symbols: ['ORBX', 'NRTX', 'LUMA', 'VYRA', 'QORA', 'VELX'] },
      { ...universe, name: 'Fav', favorite: true, symbols: ['ORBX', 'NRTX'] },
    ],
  };
  function restore(marketData: NonNullable<Workspace['looseDashboards'][number]['marketData']>) {
    const saved = { ...state, folders: [home, { ...folder, dashboards: [{ ...dashboard, marketData }] }, ...state.folders.slice(2)] };
    return parseWorkspace(JSON.stringify(saved))!.folders[1].dashboards[0].marketData!;
  }
  const migrated = restore(legacy);
  assert.deepEqual(migrated.folders.map(item => item.name), ['Favorites', 'Universe', 'My watchlists']);
  assert.deepEqual(migrated.lists.map(item => item.name), DEFAULT_MARKET.lists.map(item => item.name));
  assert.deepEqual(migrated.lists[0].symbols, []);
  assert.deepEqual(migrated.notes, legacy.notes);
  assert.deepEqual(migrated.noteBook?.entries, { 'saved-note': legacy.noteBook.entries['saved-note'] });
  assert.deepEqual(migrated.noteBook?.order, ['note:saved-note']);
  const retired = '%D';
  const suffix = '570c1594-0925-4de6-b338-ec287bb11ba1';
  const formula = { id: `custom:${retired}:${suffix}`, label: 'My signal', formula: 'ADR * 2', width: 120 };
  const explicit = restore({ ...legacy, hasEmptyMarketDefaults: true,
    lists: [
      { ...universe, sort: { id: retired, direction: 'descending' } },
      { id: 'saved', name: 'Saved', folderId: null, symbols: [], columns: [{ id: retired }, { id: 'Sector' }, { id: 'Theme' }, { id: 'Industry' }, { id: 'Sub-Industry' }, { id: 'Ticker', width: 120 }, formula],
        sort: { id: formula.id, direction: 'ascending', previous: { id: retired, direction: 'descending' } } },
    ],
    columnTemplates: [{ name: 'Saved template', columns: [{ id: retired }, { id: 'Sector' }, { id: 'Theme' }, { id: 'Industry' }, { id: 'Sub-Industry' }, formula] }],
  } as unknown as typeof DEFAULT_MARKET);
  assert.equal(explicit.lists[0].sort, undefined);
  // As três da taxonomia ficam: a classificação vem do diretório do universo, que chega depois
  // desta leitura. Theme é dado do próprio usuário e some quando não há nenhum.
  const taxonomy = [{ id: 'Sector' }, { id: 'Industry' }, { id: 'Sub-Industry' }];
  assert.deepEqual(explicit.lists[1].columns, [...taxonomy, { id: 'Ticker', width: 120 }]);
  assert.equal(explicit.lists[1].sort, undefined);
  // o template não tinha Ticker: antes sobrava nada e caía no padrão, agora as três ficam
  assert.deepEqual(explicit.columnTemplates, [{ name: 'Saved template', columns: taxonomy }]);
  const customized = { ...legacy, hasEmptyMarketDefaults: true as const, lists: [
    { ...universe, name: 'Favorites', symbols: ['AAPL'] },
    { id: 'universe-sp500', name: 'S&P500', folderId: 'universe', symbols: [] },
    { id: 'universe-nasdaq', name: 'Nasdaq', folderId: 'universe', symbols: ['MSFT'] },
    { id: 'universe-dow-jones', name: 'Dow Jones', folderId: 'universe', symbols: [] },
  ] };
  const restored = restore(customized);
  assert.deepEqual(restored.lists[0], { ...universe, symbols: ['AAPL'] });
  assert.deepEqual(restored.lists.find(item => item.name === 'Nasdaq')?.symbols, ['MSFT']);
  assert.ok(!restored.lists.some(item => item.name === 'S&P500' || item.name === 'Dow Jones'));
  assert.equal(JSON.stringify(restore(restored)), JSON.stringify(restored));
});

test('restores Journal notes and model books without saved demo prices', () => {
  const prices = [{ date: '2026-10-12', value: 100 }];
  const demo = { ticker: 'DEMO-BREAK', capturedOn: '2026-10-12', prices, demo: true };
  const saved = { ticker: 'AAPL', capturedOn: '2026-10-12', prices };
  const model = { id: 'my-example', title: 'My example', notes: 'My observations.', tags: ['Review'] };
  const workspace = { ...initialWorkspace(),
    journalNotebook: { folders: [], entries: {
      review: { title: 'My review', text: 'My comments.', snapshot: demo },
      saved: { title: 'Saved review', text: 'My comments.', snapshot: saved },
    } },
    journalModelBooks: [{ id: 'my-book', title: 'My book', description: '', examples: [
      { ...model, snapshot: demo },
      { ...model, id: 'auto', title: demo.ticker, notes: '', tags: [], snapshot: demo },
      { ...model, id: 'saved', snapshot: saved },
    ] }],
  };
  const restored = parseWorkspace(JSON.stringify(workspace))!;
  assert.equal(restored.journalNotebook?.entries.review.snapshot, undefined);
  assert.equal(restored.journalNotebook?.entries.review.text, 'My comments.');
  assert.deepEqual(restored.journalNotebook?.entries.saved.snapshot, saved);
  assert.deepEqual(restored.journalModelBooks?.[0].examples, [
    { ...model, snapshot: undefined }, { ...model, id: 'saved', snapshot: saved },
  ]);
  assert.deepEqual(parseWorkspace(JSON.stringify(restored)), JSON.parse(JSON.stringify(restored)));
});

test('restores a workspace without its retired preview data even after the first migration', () => {
  const workspace = initialWorkspace();
  const dashboard = workspace.folders.flatMap(folder => folder.dashboards).find(item => item.id === MARKETS_DASHBOARD_ID)!;
  const universe = DEFAULT_MARKET.lists[0];
  dashboard.marketData = {
    ...DEFAULT_MARKET,
    symbol: 'ORBX', linkSymbols: { red: 'ORBX', blue: 'AAPL' }, comparisonSymbols: ['ORBX', 'AAPL'],
    pinnedWatchSymbols: ['ORBX', 'AAPL'], flags: { ORBX: 'red', AAPL: 'blue' },
    notes: { ORBX: 'My note' },
    noteBook: { folders: [], entries: {
      checklist: { title: 'Checklist', text: 'Review fundamentals, technical context, and risk.', favorite: true },
      personal: { title: 'Checklist', text: 'My own trading plan' },
    } },
    lists: [{ ...universe, symbols: ['ORBX', 'AAPL'], history: { '2026-10-12': ['ORBX', 'AAPL'] } }, ...DEFAULT_MARKET.lists.slice(1)],
    companies: { ORBX: { sector: 'Aerospace' }, AAPL: { sector: 'Technology' } },
    fundamentals: { ORBX: { 'RS Rating': 81 }, AAPL: { 'EPS Growth Rate': 5 } },
    financialResults: {
      ORBX: { quarter: [
        { period: 'Q1 2025', eps: 2.6, epsChange: 16.8, sales: 4.5, salesChange: 15.4 },
        { period: 'Q2 2025', eps: 2.44, epsChange: 18.9, sales: 4.32, salesChange: 10.4 },
        { period: 'Q3 2025', eps: 2.28, epsChange: 11.5, sales: 4.14, salesChange: 10 },
      ] },
      AAPL: { quarter: [{ period: 'Q1 2025', eps: 2 }] },
    },
    priceHistory: { ORBX: { '2026-10-12': 108 }, AAPL: { '2026-10-12': 220 } },
    watchMetrics: { ORBX: { PRICE: 108 }, AAPL: { PRICE: 220 } },
  };
  const restored = parseWorkspace(JSON.stringify(workspace))!;
  const data = allDashboards(restored).find(item => item.id === MARKETS_DASHBOARD_ID)!.marketData!;
  for (const field of ['companies', 'fundamentals', 'financialResults', 'priceHistory', 'watchMetrics'] as const) {
    assert.equal(data[field]?.ORBX, undefined, field);
    assert.deepEqual(data[field]?.AAPL, dashboard.marketData[field]?.AAPL, field);
  }
  assert.equal(data.symbol, undefined);
  assert.deepEqual(data.linkSymbols, { blue: 'AAPL' });
  assert.deepEqual(data.comparisonSymbols, ['AAPL']);
  assert.deepEqual(data.pinnedWatchSymbols, ['AAPL']);
  assert.deepEqual(data.flags, { AAPL: 'blue' });
  assert.deepEqual(data.lists[0].symbols, ['AAPL']);
  assert.deepEqual(data.lists[0].history, { '2026-10-12': ['AAPL'] });
  assert.deepEqual(data.notes, { ORBX: 'My note' });
  assert.deepEqual(data.noteBook?.entries, { personal: { title: 'Checklist', text: 'My own trading plan' } });
  assert.deepEqual(parseWorkspace(JSON.stringify(restored)), JSON.parse(JSON.stringify(restored)));
});

test('a chart panel keeps its view per interval, apart from its settings, and a new panel starts without one', () => {
  const chart = { id: 'p1', kind: 'chart', x: 0, y: 0, w: 8, h: 8 };
  let state = reduce(screener(), { type: 'set-dashboard-panels', folderId: 'screener', id: 'd1', panels: [chart] });
  const target = { folderId: 'screener', id: 'd1', panelId: 'p1' };
  const daily = { symbol: 'SPY', interval: '1D' as const, follow: true, bars: 504, offset: 3, from: 1_650_000_000, to: 1_710_000_000 };
  const hourly = { symbol: 'SPY', interval: '1h' as const, follow: false, bars: 120, offset: 0, from: 1_700_000_000, to: 1_700_400_000 };
  state = reduce(state, { type: 'set-chart-view', ...target, view: daily });
  state = reduce(state, { type: 'set-chart-view', ...target, view: hourly });
  const panel = () => state.folders.find(folder => folder.id === 'screener')!.dashboards[0].panels![0];
  assert.deepEqual(panel().chartView, { '1D': daily, '1h': hourly });
  assert.equal(panel().chartSettings, undefined, 'the view is not a chart setting');
  assert.equal(reduce(state, { type: 'set-chart-view', ...target, view: { ...daily } }), state, 'an unchanged view is not saved again');
  for (const view of [{ ...daily, bars: 0 }, { ...daily, interval: '2x' }, { ...daily, to: 1 }]) {
    assert.equal(reduce(state, { type: 'set-chart-view', ...target, view: view as typeof daily }), state);
  }
  assert.equal(reduce(state, { type: 'set-chart-view', ...target, panelId: 'nope', view: daily }), state);
  // Moving the panels keeps the view; a new chart panel opens on the default view.
  state = reduce(state, { type: 'set-dashboard-panels', folderId: 'screener', id: 'd1', panels: [{ ...chart, x: 8 }, { ...chart, id: 'p2', x: 16 }] });
  assert.deepEqual(panel().chartView, { '1D': daily, '1h': hourly });
  assert.equal(state.folders.find(folder => folder.id === 'screener')!.dashboards[0].panels![1].chartView, undefined);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
  const saved = JSON.parse(JSON.stringify(state));
  saved.folders.find((folder: { id: string }) => folder.id === 'screener').dashboards[0].panels[0].chartView = { '1h': daily };
  assert.equal(parseWorkspace(JSON.stringify(saved)), null, 'a view is stored under its own interval');
});

test('adding a separator in a joined dashboard keeps the current chart view over a stale layout snapshot', () => {
  const location = { folderId: 'screener', id: 'd1' };
  const chart = { id: 'a', kind: 'chart', x: 0, y: 0, w: 12, h: 12 };
  const notes = { id: 'notes', kind: 'notes', x: 12, y: 0, w: 12, h: 12 };
  const view = { symbol: 'AAPL', interval: '1D' as const, follow: true, bars: 120, offset: 10,
    from: 1_650_000_000, to: 1_710_000_000, scale: 'manual' as const, priceLow: 90, priceHigh: 150 };
  let state = reduce(screener(), { ...location, type: 'set-dashboard-panels', panels: [chart, notes] });
  state = reduce(state, { ...location, type: 'set-chart-view', panelId: chart.id, view });
  state = reduce(state, { ...location, type: 'set-panel-color', panelId: chart.id, color: 'blue' });
  state = reduce(state, { ...location, type: 'set-dashboard-preference', key: 'joined', value: true, scope: 'page' });
  const separator = { id: 'line', kind: 'separator', overlay: true as const, separatorOrientation: 'vertical' as const, x: 12, y: 0, w: 1, h: 12 };
  const addSeparator = { ...location, type: 'set-dashboard-panels' as const, panels: [chart, notes, separator] };
  assert.equal(reduce(state, { ...addSeparator, panels: [{ ...chart, w: 11 }, notes, separator] }), state);
  assert.equal(reduce(state, { ...addSeparator, panels: [notes, chart, separator] }), state);
  state = reduce(state, addSeparator);
  const restored = parseWorkspace(JSON.stringify(state))!;
  const panels = restored.folders.find(folder => folder.id === 'screener')!.dashboards[0].panels!;
  assert.deepEqual(panels, [{ ...chart, color: 'blue', chartView: { '1D': view } }, notes, separator]);
  state = reduce(state, { ...location, type: 'set-dashboard-preference', key: 'joined', value: false, scope: 'page' });
  state = reduce(state, { ...location, type: 'update-panel-options', panelId: notes.id, options: { size: 'large' } });
  const after = state.folders.find(folder => folder.id === 'screener')!.dashboards[0].panels!;
  assert.deepEqual(after[1], { ...notes, size: 'large' });
  assert.deepEqual(after[0], panels[0]);
});

test('fits default Journal grids to one screen and keeps custom layouts', () => {
  const initial = initialWorkspace();
  const base = initial.folders.find(folder => folder.name === 'Journal')!;
  const legacyGrid = [[0, 0, 14, 12], [0, 12, 14, 8], [0, 20, 14, 14], [14, 0, 22, 12], [14, 12, 22, 22], [0, 34, 36, 20]];
  const old = { ...initial, journalSetup: 3 as const, folders: initial.folders.map(folder => folder !== base ? folder : {
    ...folder, dashboards: folder.dashboards.map(page => page.name === 'Dashboard' ? {
      ...page, preferences: { verticalScroll: true, joined: true }, panels: page.panels?.map((panel, index) => {
        const [x, y, w, h] = legacyGrid[index];
        return { ...panel, x, y, w, h };
      }),
    } : page),
  }) };
  const migrated = parseWorkspace(JSON.stringify(old))!;
  const restored = migrated.folders.find(folder => folder.name === 'Journal')!.dashboards[0];
  assert.deepEqual(restored.preferences, { joined: true });
  assert.equal(restored.panels?.every(panel => panel.y + panel.h <= 36), true);
  assert.deepEqual(restored.panels, base.dashboards[0].panels);
  assert.equal(restored.panels?.at(-1)?.kind, 'journal-calendar');
  const custom = { ...old, folders: old.folders.map(folder => folder.id !== base.id ? folder : {
    ...folder, dashboards: folder.dashboards.map(page => page.id !== restored.id ? page : {
      ...page, panels: [{ id: 'my-notes', kind: 'notes', x: 0, y: 0, w: 18, h: 12 }],
    }),
  }) };
  const retained = parseWorkspace(JSON.stringify(custom))!.folders.find(folder => folder.name === 'Journal')!.dashboards[0];
  assert.deepEqual(retained.panels?.map(panel => panel.kind), ['notes']);
  assert.equal(retained.preferences?.verticalScroll, true);
  const range = { from: '2026-03-01', to: '2026-03-31' };
  const ranged = reduce(migrated, { type: 'set-journal-date-range', range });
  assert.deepEqual(parseWorkspace(JSON.stringify(ranged))?.journalDateRange, range);
  assert.equal(reduce(ranged, { type: 'set-journal-date-range', range: { from: range.to, to: range.from } }), ranged);
});

test('wings ride any edge of their chart, as many as wanted, and go when the chart goes', () => {
  let state = initialWorkspace();
  const id = HOME_DASHBOARD_ID;
  const dashboard = () => allDashboards(state).find(item => item.id === id)!;
  const folderId = dashboard().folderId;
  const panels = () => dashboard().panels ?? [];
  const wings = () => panels().filter(panel => panel.wing !== undefined);
  const add = (panelId: string, chartId: string, kind: string) =>
    reduce(state, { type: 'add-wing', folderId, id, panelId, chartId, kind });

  state = reduce(state, { type: 'add-dashboard-panel', folderId, id, panel: { id: 'c1', kind: 'chart', x: 0, y: 0, w: 8, h: 8 } });
  state = reduce(state, { type: 'add-dashboard-panel', folderId, id, panel: { id: 'c2', kind: 'chart', x: 0, y: 0, w: 8, h: 8 } });
  state = reduce(state, { type: 'add-dashboard-panel', folderId, id, panel: { id: 'n1', kind: 'notes', x: 0, y: 0, w: 8, h: 8 } });

  // Nasce na esquerda, descendo a partir do topo: não há teto, e a pessoa arrasta depois.
  for (const [panelId, kind] of [['w1', 'notes'], ['w2', 'fundamentals'], ['w3', 'watchlist'], ['w4', 'alerts'], ['w5', 'notes']] as const) {
    state = add(panelId, 'c1', kind);
  }
  assert.deepEqual(wings().map(panel => [panel.id, panel.wing!.side, Number(panel.wing!.at.toFixed(2))]),
    [['w1', 'left', 0.08], ['w2', 'left', 0.18], ['w3', 'left', 0.28], ['w4', 'left', 0.38], ['w5', 'left', 0.48]]);

  // Só gráfico recebe asa, e só com um id livre e um app de verdade.
  assert.equal(add('w6', 'n1', 'notes'), state);
  assert.equal(add('w6', 'ausente', 'notes'), state);
  assert.equal(add('w1', 'c2', 'notes'), state);
  assert.equal(add('w6', 'c1', 'separator'), state);

  // A asa anda para qualquer das quatro bordas, menos para o meio.
  const move = (panelId: string, side: string, at: number) =>
    reduce(state, { type: 'move-wing', folderId, id, panelId, side: side as 'left', at });
  state = move('w1', 'bottom', 0.3);
  state = move('w2', 'top', 0.75);
  state = move('w3', 'right', 0.1);
  assert.deepEqual(wings().filter(panel => panel.id < 'w4').map(panel => [panel.wing!.side, panel.wing!.at]),
    [['bottom', 0.3], ['top', 0.75], ['right', 0.1]]);
  assert.equal(move('w1', 'middle', 0.3), state);
  assert.equal(move('n1', 'top', 0.3), state);
  // Fora da borda não existe: o lugar é preso entre as pontas.
  state = move('w4', 'right', 9);
  assert.equal(wings().find(panel => panel.id === 'w4')!.wing!.at, 1);

  // A watchlist de uma asa nasce própria: é ali que a pessoa escolhe a lista que quer ver.
  assert.ok(wings().find(panel => panel.id === 'w3')!.watchlist);
  // A asa não ocupa célula da página, mas guarda uma célula válida porque é o mesmo formato gravado.
  assert.deepEqual([...new Set(wings().map(panel => [panel.x, panel.y, panel.w, panel.h].join(',')))], ['0,0,1,1']);

  state = reduce(state, { type: 'remove-wing', folderId, id, panelId: 'w2' });
  assert.deepEqual(wings().map(panel => panel.id), ['w1', 'w3', 'w4', 'w5']);
  // remove-wing só apaga asa: um painel da página fica onde está.
  assert.equal(reduce(state, { type: 'remove-wing', folderId, id, panelId: 'n1' }), state);

  // Apagar o gráfico leva as asas dele junto.
  state = reduce(state, { type: 'set-dashboard-panels', folderId, id, panels: panels().filter(panel => panel.id !== 'c1') });
  assert.deepEqual(panels().map(panel => panel.id), ['c2', 'n1']);
});

test('as estratégias ficam na conta, e uma inválida não derruba o que já estava lá', () => {
  const at = '2026-12-22T00:00:00.000Z';
  const breakout = emptyStrategy('s1', 'Breakout', 'AAPL', at);
  const valida = { ...breakout, entry: [{ left: 'close', op: '>' as const, right: 'sma(200)' }] };
  const state = reduce(initialWorkspace(), { type: 'update-strategies', update: () => [valida] });
  assert.deepEqual(state.strategies, [valida]);

  // Uma estratégia de regras sem regra nenhuma é recusada, e o estado fica como estava.
  assert.equal(reduce(state, { type: 'update-strategies', update: () => [breakout] }), state);
  // Id repetido também não entra.
  assert.equal(reduce(state, { type: 'update-strategies', update: list => [...list, valida] }), state);

  // Gravada em formato que esta versão não conhece, a conta inteira não é lida.
  const texto = JSON.stringify({ ...state, strategies: [{ ...valida, window: { unit: 'weeks', amount: 2 } }] });
  assert.equal(parseWorkspace(texto), null);
  assert.deepEqual(parseWorkspace(JSON.stringify(state))?.strategies, [valida]);
});

test('as colunas salvas no formato da primeira versão não derrubam o espaço de trabalho', () => {
  const base = initialWorkspace();
  const painel = { id: 'p-strat', kind: 'strategies', x: 0, y: 0, w: 24, h: 18 };
  const comPainel = (strategyColumns: unknown) => JSON.stringify({ ...base, looseDashboards: [
    { id: 'd-strat', name: 'Sistemática', bookmarked: false, panels: [{ ...painel, strategyColumns }] }] });

  /* Um painel que o validador recusa invalida o dashboard, e o dashboard inválido
     invalida a conta inteira: quem tivesse as colunas no formato antigo abriria o
     Eagle com tudo zerado. Por isso os dois formatos continuam sendo lidos. */
  const antigo = parseWorkspace(comPainel(['profit', 'history']));
  assert.ok(antigo, 'o formato antigo tem de continuar legível');
  assert.equal(allDashboards(antigo).length, allDashboards(base).length + 1);

  const novo = parseWorkspace(comPainel([{ id: 'profit' }, { id: 'history', width: 70 }]));
  assert.ok(novo, 'o formato de hoje tem de ser legível');
  const guardado = allDashboards(novo).find(d => d.id === 'd-strat');
  assert.equal(guardado?.panels?.[0].strategyColumns?.length, 2);

  // Uma largura que não caberia na tela continua sendo recusada.
  assert.equal(parseWorkspace(comPainel([{ id: 'profit', width: 9999 }])), null);
  // E a coluna que esta versão não conhece também.
  assert.equal(parseWorkspace(comPainel(['sharpe'])), null);
});

test('apagar uma pasta de estratégias devolve as estratégias dela à raiz', () => {
  const base = initialWorkspace();
  const feita = (overrides: Record<string, unknown>) => ({
    id: 's1', name: 'Breakout', mode: 'rules', code: '', entry: [{ left: 'close', op: '>', right: 'sma(200)' }],
    exit: [], universe: { kind: 'symbol', symbol: 'AAPL' }, window: { unit: 'years', amount: 1 },
    created: '2026-12-22T10:00:00.000Z', updated: '2026-12-22T10:00:00.000Z', ...overrides,
  });
  const comPasta = reduce(reduce(base,
    { type: 'update-strategy-folders', update: () => [{ id: 'f1', name: 'Sistemáticas' }] }),
    { type: 'update-strategies', update: () => [feita({ folderId: 'f1' }) as never] });
  assert.equal(comPasta.strategies?.[0].folderId, 'f1');

  const semPasta = reduce(comPasta, { type: 'update-strategy-folders', update: () => [] });
  assert.deepEqual(semPasta.strategyFolders, []);
  /* A estratégia continua inteira, só que fora de pasta: sumir com o trabalho da pessoa
     porque ela apagou uma pasta seria perder o que ela escreveu. */
  assert.equal(semPasta.strategies?.length, 1);
  assert.equal(semPasta.strategies?.[0].folderId, null);
  assert.equal(semPasta.strategies?.[0].name, 'Breakout');
});
