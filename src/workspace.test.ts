import test from 'node:test';
import assert from 'node:assert/strict';
import { allDashboards, BRAND_DIVIDER, CLASSIC_FOLDER_ID, dashboardIsPinned, dashboardTabQualifiers, initialWorkspace, isClassicDashboard, keepWorkspaceView, parseWorkspace, topbarDividerGaps, visibleDashboards, workspaceReducer as reduce } from './workspace.ts';
import type { TopbarDivider, Workspace } from './workspace.ts';

function screener(): Workspace {
  let state = reduce(initialWorkspace(), { type: 'create-folder', id: 'screener', name: 'Screener' });
  for (let index = 1; index <= 3; index++) state = reduce(state, { type: 'create-dashboard', folderId: 'screener', id: `d${index}`, name: `Dashboard ${index}` });
  return state;
}

test('Classic dashboards are protected from editing and support navigation and pins', () => {
  let state = initialWorkspace();
  const classic = state.folders[0];
  const [home, markets, journal] = classic.dashboards;
  assert.equal(classic.name, 'Classic');
  assert.deepEqual(classic.dashboards.map(item => item.name), ['Home', 'Markets', 'Journal', 'Themes', 'Research']);
  assert.deepEqual(visibleDashboards(state), []);
  assert.equal(reduce(state, { type: 'delete-folder', id: classic.id }), state);
  for (const dashboard of [markets, home]) {
    state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: classic.id, id: dashboard.id });
  }
  state = reduce(state, { type: 'select-dashboard', id: journal.id });
  assert.deepEqual(visibleDashboards(state).map(item => item.name), ['Markets', 'Home', 'Journal']);
  const target = { folderId: classic.id, id: journal.id };
  for (const action of [
    { type: 'rename-dashboard', ...target, name: 'New Journal' },
    { type: 'move-dashboard', ...target, destinationId: null },
    { type: 'delete-dashboard', ...target },
    { type: 'toggle-dashboard-separator', ...target },
  ] as const) assert.equal(reduce(state, action), state);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
});

test('a user dashboard named Home remains editable', () => {
  const state = reduce(initialWorkspace(), { type: 'create-dashboard', id: 'user-home', folderId: null, name: 'Home' });
  assert.equal(isClassicDashboard('user-home'), false);
  const renamed = reduce(state, { type: 'rename-dashboard', id: 'user-home', folderId: null, name: 'My Home' });
  assert.equal(renamed.looseDashboards[0].name, 'My Home');
});

test('a dashboard can be created without a folder and listed alongside dashboards from folders', () => {
  let state = screener();
  state = reduce(state, { type: 'select-folder', id: null });
  state = reduce(state, { type: 'create-dashboard', folderId: null, id: 'tracker', name: 'Theme Tracker' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(state.looseDashboards, [{ id: 'tracker', name: 'Theme Tracker', bookmarked: false }]);
  assert.deepEqual(allDashboards(state).filter(item => item.folderId !== CLASSIC_FOLDER_ID).map(item => item.id), ['tracker', 'd1', 'd2', 'd3']);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['tracker']);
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
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['tracker', 'd2']);
  const folderOnly = allDashboards(state).find(item => item.id === 'd1')!;
  assert.equal(dashboardIsPinned(folderOnly, 'general'), false);
  assert.equal(dashboardIsPinned(folderOnly, 'folder'), true);
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['tracker', 'd1', 'd2']);
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(visibleDashboards(state), []);
});

test('pin order is independent per view and re-pinning appends to that view', () => {
  let state = screener();
  for (const id of ['d3', 'd1']) state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id });
  for (const id of ['d1', 'd3']) state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d3', 'd1']);

  for (let count = 0; count < 2; count++) state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd3' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd3']);
  state = reduce(state, { type: 'select-folder', id: null });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd3']);

  for (let count = 0; count < 2; count++) state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  const restored = parseWorkspace(JSON.stringify(state))!;
  assert.deepEqual(visibleDashboards(restored).map(item => item.id), ['d3', 'd1']);
  assert.deepEqual(allDashboards(restored).filter(item => item.folderId === 'screener').map(item => item.id), ['d1', 'd2', 'd3']);
  state = reduce(restored, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd3']);
});

test('legacy pins keep their existing order ahead of newly pinned dashboards', () => {
  const old: Workspace = {
    ...initialWorkspace(),
    looseDashboards: ['a', 'b', 'c'].map((id, index) => ({ id, name: id, bookmarked: index !== 0 })),
  };
  let state = parseWorkspace(JSON.stringify(old))!;
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['b', 'c']);
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: null, id: 'a' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['b', 'c', 'a']);
});

test('only the currently open unpinned dashboard appears alongside pinned dashboards', () => {
  let state = screener();
  state = reduce(state, { type: 'select-folder', id: null });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd3']);
  state = reduce(state, { type: 'select-dashboard', id: 'd2' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd2']);
  state = reduce(state, { type: 'select-dashboard', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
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
  assert.deepEqual(state.folders.map(folder => folder.id), [CLASSIC_FOLDER_ID]);
  assert.equal(state.activeDashboardId, 'd3');
  assert.deepEqual(state.looseDashboards.map(item => item.id), ['loose', 'd1', 'd2', 'd3']);
  assert.deepEqual(state.looseDashboards[3], { id: 'd3', name: 'Dashboard 3 (2)', bookmarked: true, bookmarkOrder, separatorAfter: true });
  assert.equal(state.looseDashboards[2].bookmarked, false);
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
  const home = initialWorkspace().folders[0].dashboards[0].id;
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

  const firstTabId = state.folders[0].dashboards[0].id;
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
  assert.equal(synced.looseDashboards[0].name, 'Tracker');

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

test('an older workspace gains Classic with its old special tabs cleared and keeps user pins and dividers', () => {
  const state = reduce(screener(), { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  const folders = state.folders.filter(folder => folder.id !== CLASSIC_FOLDER_ID);
  const legacy = {
    version: 1,
    bookmarks: { home: true, markets: true },
    folders,
    activeFolderId: null,
    view: { kind: 'standard', id: 'markets' },
    topbarDividers: [{ tab: { kind: 'standard', id: 'home' }, side: 'right' }, { tab: { kind: 'dashboard', id: 'd1' }, side: 'left' }],
  };
  const upgraded = parseWorkspace(JSON.stringify(legacy))!;
  assert.deepEqual(upgraded.folders[0], folders[0]);
  assert.equal(upgraded.activeDashboardId, null);
  assert.deepEqual(visibleDashboards(upgraded).map(item => item.id), ['d1']);
  assert.deepEqual(upgraded.topbarDividers, [
    { dashboardId: upgraded.folders[1].dashboards[0].id, side: 'right' }, { dashboardId: 'd1', side: 'left' },
  ]);
  assert.deepEqual(parseWorkspace(JSON.stringify(upgraded)), upgraded);
  const folderView = parseWorkspace(JSON.stringify({ ...legacy, activeFolderId: 'screener', view: { kind: 'folder', id: 'screener' } }))!;
  assert.equal(folderView.activeFolderId, 'screener');
  assert.equal(folderView.activeDashboardId, null);
  const dashboardView = parseWorkspace(JSON.stringify({ ...legacy, view: { kind: 'dashboard', id: 'd2' } }))!;
  assert.equal(dashboardView.activeDashboardId, 'd2');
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
  const classic = initialWorkspace().folders[0].dashboards[0];
  assert.equal(reduce(state, { type: 'set-dashboard-panels', folderId: CLASSIC_FOLDER_ID, id: classic.id, panels: [chart] }), state);
  for (const panels of [[{ ...chart, w: 0 }], [{ ...chart, x: 30 }], [{ ...chart, y: -1 }], [{ ...chart, kind: '' }], [chart, chart], [{ ...chart, x: 1.5 }]]) {
    assert.equal(reduce(state, { type: 'set-dashboard-panels', folderId: 'screener', id: 'd1', panels }), state);
  }
  state = reduce(state, { type: 'move-dashboard', folderId: 'screener', id: 'd1', destinationId: null });
  assert.deepEqual(state.looseDashboards[0].panels, [chart]);
  // A saved layout taller than the grid keeps its height.
  const tall = reduce(state, { type: 'set-dashboard-panels', folderId: null, id: 'd1', panels: [{ ...chart, y: 40 }] });
  assert.deepEqual(parseWorkspace(JSON.stringify(tall)), tall);
  const saved = JSON.parse(JSON.stringify(state));
  saved.looseDashboards[0].panels = [{ ...chart, w: 'wide' }];
  assert.equal(parseWorkspace(JSON.stringify(saved)), null);
});
