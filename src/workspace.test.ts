import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY } from './chart/chartSettings.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { allDashboards, BRAND_DIVIDER, HOME_DASHBOARD_ID, MARKETS_DASHBOARD_ID, dashboardIsPinned, dashboardTabQualifiers, initialWorkspace, keepWorkspaceView, parseWorkspace, topbarDividerGaps, visibleDashboards, workspaceReducer as reduce } from './workspace.ts';
import type { TopbarDivider, Workspace } from './workspace.ts';
import { DEFAULT_MARKET } from './dashboard/marketData.ts';
import { applyTeamCommand, localTeamProfileId } from './dashboard/teams.ts';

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

test('syncs the Team handle when Username changes in Eagle Profile', () => {
  let state = reduce(initialWorkspace(), { type: 'update-profile', changes: { name: 'Desk Lead', username: 'Desk.Lead' } });
  state = reduce(state, { type: 'update-teams', update: teams => applyTeamCommand(teams, localTeamProfileId, {
    type: 'create', id: 'desk', name: 'Desk',
  }) });
  state = reduce(state, { type: 'update-teams', update: teams => applyTeamCommand(teams, localTeamProfileId, {
    type: 'profile', id: 'analyst', username: 'Research.Analyst',
  }) });
  const unchanged = reduce(state, { type: 'update-profile', changes: { username: '@RESEARCH.ANALYST' } });
  assert.equal(unchanged, state);
  const updated = reduce(state, { type: 'update-profile', changes: { username: 'Desk.New' } });
  const restored = parseWorkspace(JSON.stringify(updated))!;
  assert.equal(restored.profile?.username, 'Desk.New');
  assert.equal(restored.teams?.profiles.find(profile => profile.id === localTeamProfileId)?.username, 'Desk.New');
  assert.equal(restored.teams?.teams[0].ownerId, localTeamProfileId);
});

test('drops retired Mini Chart panels and preferences without losing the saved dashboard', () => {
  const panel = { id: 'notes', kind: 'notes', x: 0, y: 0, w: 6, h: 6 };
  const legacy = {
    ...initialWorkspace(),
    looseDashboards: [{ id: 'research', name: 'Research view', bookmarked: false, panels: [
      { ...panel, title: 'Private notes' },
      { ...panel, id: 'legacy', kind: 'mini-chart', x: 6, miniChart: { period: '1D' } },
    ] }],
    activeDashboardId: 'research',
    catalogPreferences: {
      favorites: ['mini-chart', 'notes'],
      sections: { 'mini-chart': 'RESEARCH', notes: 'CORE' },
      order: { RESEARCH: ['mini-chart', 'heat-map'] },
    },
  };
  const restored = parseWorkspace(JSON.stringify(legacy));
  assert.equal(restored?.activeDashboardId, 'research');
  assert.deepEqual(restored?.looseDashboards[0].panels, [panel]);
  assert.deepEqual(restored?.catalogPreferences, {
    favorites: ['notes'], sections: { notes: 'CORE' }, order: { RESEARCH: ['heat-map'] },
  });
});

test('keeps App sounds disabled after restoring a saved workspace', () => {
  const muted = reduce(initialWorkspace(), { type: 'update-appearance', changes: { appSounds: false } });
  assert.equal(parseWorkspace(JSON.stringify(muted))?.appearance?.appSounds, false);
  const enabled = reduce(muted, { type: 'update-appearance', changes: { appSounds: true } });
  assert.equal(parseWorkspace(JSON.stringify(enabled))?.appearance?.appSounds, true);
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
  assert.deepEqual(allDashboards(state).filter(item => item.folderId === null || item.folderId === 'screener').map(item => item.id), ['tracker', 'd1', 'd2', 'd3']);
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

test('migrates legacy watchlists to Universe and Favorites without discarding user settings', () => {
  const state = initialWorkspace();
  const [home, folder] = state.folders;
  const [dashboard] = folder.dashboards;
  const universe = DEFAULT_MARKET.lists[0];
  const legacy = {
    ...DEFAULT_MARKET, hasUniverseDefaults: undefined, hasEmptyMarketDefaults: undefined, notes: { ORBX: 'Nota salva' },
    folders: DEFAULT_MARKET.folders.filter(item => item.name !== 'Favorites'),
    lists: [
      { id: 'screen', name: 'SCREENER', folderId: 'universe', symbols: ['ORBX', 'NRTX', 'LUMA', 'VYRA', 'QORA', 'VELX'] },
      { ...universe, name: 'Fav', favorite: true, symbols: ['ORBX', 'NRTX'] },
    ],
  };
  function restore(marketData: NonNullable<Workspace['looseDashboards'][number]['marketData']>) {
    const saved = { ...state, folders: [home, { ...folder, dashboards: [{ ...dashboard, marketData }] }, ...state.folders.slice(2)] };
    return parseWorkspace(JSON.stringify(saved))!;
  }
  const restoredWorkspace = restore(legacy);
  const migrated = restoredWorkspace.folders[1].dashboards[0].marketData!;
  assert.deepEqual(migrated.folders.map(item => item.name), ['Favorites', 'Universe', 'My watchlists']);
  assert.deepEqual(migrated.lists.map(item => item.name), DEFAULT_MARKET.lists.map(item => item.name));
  assert.deepEqual(migrated.lists[0].symbols, ['ORBX', 'NRTX']);
  assert.equal(restoredWorkspace.journalNotebook?.entries.ORBX.text, legacy.notes.ORBX);
  assert.deepEqual(migrated.notes, {});
  const customized = { ...legacy, hasEmptyMarketDefaults: true as const, lists: [
    { ...universe, name: 'Favorites', symbols: ['AAPL'] },
    { id: 'universe-sp500', name: 'S&P500', folderId: 'universe', symbols: [] },
    { id: 'universe-nasdaq', name: 'Nasdaq', folderId: 'universe', symbols: ['MSFT'] },
    { id: 'universe-dow-jones', name: 'Dow Jones', folderId: 'universe', symbols: [] },
  ] };
  const restored = restore(customized).folders[1].dashboards[0].marketData!;
  assert.deepEqual(restored.lists[0], { ...universe, symbols: ['AAPL'] });
  assert.deepEqual(restored.lists.find(item => item.name === 'Nasdaq')?.symbols, ['MSFT']);
  assert.ok(!restored.lists.some(item => item.name === 'S&P500' || item.name === 'Dow Jones'));
  assert.equal(JSON.stringify(restore(restored).folders[1].dashboards[0].marketData), JSON.stringify(restored));
});

test('adds the four Journal dashboards to older workspaces while preserving a custom Trades page', () => {
  const { journalSetup: _setup, ...old } = initialWorkspace();
  const custom = { id: 'existing-trades', name: 'Trades', bookmarked: true, panels: [] };
  old.folders = old.folders.map(folder => folder.name === 'Journal' ? { ...folder, dashboards: [custom] } : folder);
  const restored = parseWorkspace(JSON.stringify(old))!;
  const journal = restored.folders.find(folder => folder.name === 'Journal')!;
  assert.deepEqual(journal.dashboards.map(dashboard => dashboard.name), ['Dashboard', 'Trades', 'Notebook', 'Model Books']);
  assert.deepEqual(journal.dashboards[1], custom);
  assert.equal(journal.dashboards[0].panels?.[0].kind, 'journal-exposure');
  assert.equal(journal.dashboards[2].panels?.[0].kind, 'journal-notebook');
  assert.equal(initialWorkspace().folders.find(folder => folder.name === 'Journal')?.dashboards[1].panels?.[0].kind, 'journal-trades');
  const removed = reduce(restored, { type: 'delete-dashboard', id: custom.id, folderId: journal.id });
  assert.equal(parseWorkspace(JSON.stringify(removed))?.folders.find(folder => folder.name === 'Journal')?.dashboards.some(
    dashboard => dashboard.name === 'Trades'), false);
});

test('saves Journal trades globally and rejects conflicting edits and invalid exits', () => {
  const state = initialWorkspace();
  const trade = { id: 'trade-1', ticker: 'EXAMPLE', side: 'short' as const, shares: 12, entryDate: '2026-03-04', entryPrice: 100, fees: 1 };
  const added = reduce(state, { type: 'add-journal-trade', trade });
  assert.equal(reduce(added, { type: 'add-journal-trade', trade }), added);
  const invalid = { ...trade, exit: { date: '2026-03-03', price: 95 } };
  assert.equal(reduce(added, { type: 'edit-journal-trade', previous: trade, trade: invalid }), added);
  const closed = { ...trade, exit: { date: '2026-03-05', price: 95 } };
  const edited = reduce(added, { type: 'edit-journal-trade', previous: trade, trade: closed });
  assert.deepEqual(parseWorkspace(JSON.stringify(edited))?.journalTrades, [closed]);
  assert.equal(reduce(edited, { type: 'edit-journal-trade', previous: trade, trade }), edited);
  assert.deepEqual(reduce(edited, { type: 'remove-journal-trade', id: trade.id }).journalTrades, []);
});

test('upgrades the first Journal layout and keeps legacy Notebook entries', () => {
  const prior = initialWorkspace();
  const bootstrap = prior.folders.find(folder => folder.name === 'Journal')!;
  const old = { ...prior, journalSetup: true as const, folders: prior.folders.map(folder => folder !== bootstrap ? folder : {
    ...folder, dashboards: folder.dashboards.map(dashboard => {
      const id = dashboard.id + ':panel';
      switch (dashboard.name) {
        case 'Dashboard': return { ...dashboard, panels: [{ id, kind: 'open-positions', w: 22, h: 12, x: 0, y: 0 }] };
        case 'Notebook': return { ...dashboard, marketData: { ...DEFAULT_MARKET, noteBook: {
          entries: { recap: { title: 'Weekend recap', text: 'Keep my note' } }, folders: [],
        } }, panels: [{ id, kind: 'notes', w: 24, h: 24, x: 0, y: 0 }] };
        case 'Model Books': return { ...dashboard, panels: [] };
        default: return dashboard;
      }
    }),
  }) };
  const migrated = parseWorkspace(JSON.stringify(old))!;
  const pages = migrated.folders.find(folder => folder.name === 'Journal')!.dashboards;
  assert.equal(pages[0].panels?.length, 6);
  assert.equal(pages[0].preferences?.verticalScroll, undefined);
  assert.equal(pages[2].panels?.[0].kind, 'journal-notebook');
  assert.equal(pages[3].panels?.[0].kind, 'journal-model-books');
  assert.equal(migrated.journalNotebook?.entries.recap.text, 'Keep my note');
  assert.deepEqual(parseWorkspace(JSON.stringify(migrated)), migrated);
});

test('persists Notebook and Model Books independently and updates trade reviews without changing execution data', () => {
  const trade = { id: 'one', ticker: 'DEMO', side: 'long' as const, shares: 10, entryDate: '2026-03-04', entryPrice: 100, fees: 1 };
  let state = reduce(initialWorkspace(), { type: 'add-journal-trade', trade });
  state = reduce(state, { type: 'review-journal-trade', id: trade.id,
    review: { before: 'Entry above base', after: '', playbook: 'Breakout', emotion: '', tags: ['Setup'], reviewed: false } });
  assert.equal(state.journalTrades?.[0].shares, 10);
  assert.equal(state.journalTrades?.[0].review?.playbook, 'Breakout');
  state = reduce(state, { type: 'update-journal-notebook', update: () => ({ entries: {
    first: { title: 'Routine', text: 'Review every week', template: true, favorite: true, tags: ['Routine'] },
  }, folders: [] }) });
  state = reduce(state, { type: 'update-journal-model-books', update: () => [{ id: 'book', title: 'My Setups', description: '', examples: [] }] });
  const restored = parseWorkspace(JSON.stringify(state))!;
  assert.equal(restored.journalNotebook?.entries.first.template, true);
  assert.equal(restored.journalModelBooks?.[0].title, 'My Setups');
  assert.equal(parseWorkspace(JSON.stringify({ ...state, journalModelBooks: [null] })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...state, journalNotebook: { entries: {}, folders: [null] } })), null);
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
  const custom = reduce(old, { type: 'set-dashboard-panels', folderId: base.id, id: restored.id,
    panels: [{ id: 'my-notes', kind: 'notes', x: 0, y: 0, w: 18, h: 12 }] });
  const retained = parseWorkspace(JSON.stringify(custom))!.folders.find(folder => folder.name === 'Journal')!.dashboards[0];
  assert.deepEqual(retained.panels?.map(panel => panel.kind), ['notes']);
  assert.equal(retained.preferences?.verticalScroll, true);
  const range = { from: '2026-03-01', to: '2026-03-31' };
  const ranged = reduce(migrated, { type: 'set-journal-date-range', range });
  assert.deepEqual(parseWorkspace(JSON.stringify(ranged))?.journalDateRange, range);
  assert.equal(reduce(ranged, { type: 'set-journal-date-range', range: { from: range.to, to: range.from } }), ranged);
});

test('updates saved chart defaults and preserves explicitly different colors', () => {
  const appearance = { ...DEFAULT_CHART.appearance, up: '#86EDAA', down: '#123456',
    advanced: { borderDown: '#ff989c', wickUp: '#abcdef', priceStrokeColor: '#86edaa' } };
  const state = screener();
  state.folders.find(folder => folder.id === 'screener')!.dashboards[0].panels = [{
    id: 'chart', kind: 'chart', x: 0, y: 0, w: 12, h: 12, chartSettings: { ...DEFAULT_CHART, appearance },
  }];
  state.chartLibrary = { ...DEFAULT_CHART_LIBRARY, templates: [{
    id: 'legacy', name: 'Legacy', settings: { ...DEFAULT_CHART, appearance },
  }] };
  const restored = parseWorkspace(JSON.stringify(state))!;
  const dashboard = allDashboards(restored).find(item => item.id === 'd1');
  const expected = { ...appearance, up: '#43a047', advanced: { borderDown: '#c62828', wickUp: '#abcdef', priceStrokeColor: '#43a047' } };
  assert.deepEqual(dashboard?.panels?.[0].chartSettings?.appearance, expected);
  assert.deepEqual(restored.chartLibrary?.templates[0].settings.appearance, expected);
});


test('moves saved captures into the existing note body when restoring a workspace', () => {
  const state = initialWorkspace();
  const image = 'data:image/png;base64,AAAA';
  state.journalNotebook = { entries: { recap: {
    title: 'Market recap', text: 'Original', html: '<b>Original</b>',
    rightText: 'Other column', twoColumns: true, sheet: { A1: 'Keep this cell' },
    updatedOn: '2026-12-18', manualDate: true,
    clips: [
      { id: 'legacy-text', source: 'Chart', text: '<b>Literal</b>\nNext line & value', images: [] },
      { id: 'legacy-image', source: 'X', text: '', images: [image] },
    ],
  } }, folders: [] };
  const migrated = parseWorkspace(JSON.stringify(state))!;
  const note = migrated.journalNotebook!.entries.recap;
  assert.equal(note.text, 'Original\n<b>Literal</b>\nNext line & value');
  assert.match(note.html!, /^<b>Original<\/b>/);
  assert.ok(note.html?.includes('&lt;b&gt;Literal&lt;/b&gt;'));
  assert.ok(note.html?.includes('<img src="' + image + '">'));
  assert.equal(note.rightText, 'Other column');
  assert.deepEqual(note.sheet, { A1: 'Keep this cell' });
  assert.equal(note.updatedOn, '2026-12-18');
  assert.equal(Object.hasOwn(note, 'clips'), false);
  assert.deepEqual(parseWorkspace(JSON.stringify(migrated))?.journalNotebook, migrated.journalNotebook);
});

test('merges old dashboard notes with Notebook without replacing notes that share an ID', () => {
  const state = initialWorkspace();
  state.journalNotebook = { entries: { ABC: { title: 'Notebook note', text: 'Journal' } }, folders: [
    { id: 'parent', name: 'Personal' }, { id: 'child', name: 'Ideas', parentId: 'parent' },
  ] };
  state.looseDashboards.push({ id: 'legacy-notes', name: 'Legacy', bookmarked: false, marketData: {
    ...DEFAULT_MARKET, notes: { XYZ: 'An older note' }, noteBook: {
      folders: [{ id: 'parent', name: 'Research' }, { id: 'child', name: 'Ideas', parentId: 'parent' }],
      entries: { ABC: { title: 'Dashboard note', text: 'Market', folderId: 'child' } },
    },
  } });
  const restored = parseWorkspace(JSON.stringify(state))!;
  assert.equal(restored.journalNotebook?.entries.ABC.title, 'Notebook note');
  assert.equal(restored.journalNotebook?.entries['ABC-migrated-2'].ticker, 'ABC');
  assert.equal(restored.journalNotebook?.entries['ABC-migrated-2'].folderId, 'child-migrated-2');
  assert.equal(restored.journalNotebook?.entries.XYZ.text, 'An older note');
  assert.equal(restored.journalNotebook?.folders.find(folder => folder.id === 'child')?.parentId, 'parent');
  assert.equal(restored.journalNotebook?.folders.find(folder => folder.id === 'child-migrated-2')?.parentId, 'parent-migrated-2');
  assert.equal(restored.looseDashboards[0].marketData?.noteBook, undefined);
  assert.deepEqual(parseWorkspace(JSON.stringify(restored))?.journalNotebook, restored.journalNotebook);
});
