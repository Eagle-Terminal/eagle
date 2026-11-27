import test from 'node:test';
import assert from 'node:assert/strict';
import { allDashboards, dashboardIsPinned, initialWorkspace, parseWorkspace, visibleDashboards, visibleStandardPages, workspaceReducer as reduce } from './workspace.ts';
import type { Workspace } from './workspace.ts';

function screener(): Workspace {
  let state = reduce(initialWorkspace(), { type: 'create-folder', id: 'screener', name: 'Screener' });
  for (let index = 1; index <= 3; index++) state = reduce(state, { type: 'create-dashboard', folderId: 'screener', id: `d${index}`, name: `Dashboard ${index}` });
  return state;
}

test('Home and Markets can be unpinned without losing access or changing the page', () => {
  let state = initialWorkspace();
  state = reduce(state, { type: 'toggle-standard', id: 'home' });
  state = reduce(state, { type: 'toggle-standard', id: 'markets' });
  assert.deepEqual(state.bookmarks, { home: false, markets: false });
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.deepEqual(state.view, { kind: 'standard', id: 'markets' });
  assert.equal(state.bookmarks.markets, false);
  assert.deepEqual(visibleStandardPages(state), ['markets']);
});

test('an unpinned standard page appears while active and is replaced by the next unpinned standard page', () => {
  let state = { ...initialWorkspace(), bookmarks: { home: false, markets: false } };
  state = reduce(state, { type: 'select-standard', id: 'home' });
  assert.deepEqual(visibleStandardPages(state), ['home']);
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.deepEqual(visibleStandardPages(state), ['markets']);
  assert.deepEqual(state.bookmarks, { home: false, markets: false });
});

test('pinning keeps a standard page visible when a dashboard is opened', () => {
  let state = { ...initialWorkspace(), bookmarks: { home: false, markets: false } };
  state = reduce(state, { type: 'toggle-standard', id: 'home' });
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.deepEqual(visibleStandardPages(state), ['markets']);
  state = reduce(state, { type: 'create-folder', id: 'screener', name: 'Screener' });
  assert.deepEqual(visibleStandardPages(state), ['home']);
  state = reduce(state, { type: 'create-dashboard', folderId: 'screener', id: 'tracker', name: 'Tracker' });
  assert.deepEqual(visibleStandardPages(state), ['home']);
  state = reduce(state, { type: 'toggle-standard', id: 'home' });
  assert.deepEqual(visibleStandardPages(state), []);
});

test('a dashboard can be created without a folder and listed alongside dashboards from folders', () => {
  let state = screener();
  state = reduce(state, { type: 'select-folder', id: null });
  state = reduce(state, { type: 'create-dashboard', folderId: null, id: 'tracker', name: 'Theme Tracker' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(state.looseDashboards, [{ id: 'tracker', name: 'Theme Tracker', bookmarked: false }]);
  assert.deepEqual(allDashboards(state).map(item => item.id), ['tracker', 'd1', 'd2', 'd3']);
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
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'tracker' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
  state = reduce(state, { type: 'select-dashboard', id: 'd2' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d2', 'tracker']);
  const folderOnly = allDashboards(state).find(item => item.id === 'd1')!;
  assert.equal(dashboardIsPinned(folderOnly, 'general'), false);
  assert.equal(dashboardIsPinned(folderOnly, 'folder'), true);
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd2', 'tracker']);
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(visibleDashboards(state), []);
});

test('only the currently open unpinned dashboard appears alongside pinned dashboards', () => {
  let state = screener();
  state = reduce(state, { type: 'select-folder', id: null });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd1' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd3']);
  state = reduce(state, { type: 'select-dashboard', id: 'd2' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1', 'd2']);
  state = reduce(state, { type: 'select-standard', id: 'home' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
  assert.deepEqual(visibleStandardPages(state), ['home', 'markets']);
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
  state = reduce(state, { type: 'select-dashboard', id: 'd1' });
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'd1' });
});

test('switching to pinned Home or Markets keeps the selected folder and its tabs', () => {
  let state = screener();
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd1' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd2' });

  state = reduce(state, { type: 'select-standard', id: 'home' });
  assert.equal(state.activeFolderId, 'screener');
  assert.deepEqual(visibleStandardPages(state), ['home', 'markets']);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);

  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.equal(state.activeFolderId, 'screener');
  assert.deepEqual(visibleStandardPages(state), ['home', 'markets']);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
  state = reduce(state, { type: 'select-dashboard', id: 'd1' });
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'd1' });
  assert.equal(state.activeFolderId, 'screener');

  state = reduce(state, { type: 'toggle-standard', id: 'markets' });
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(visibleStandardPages(state), ['markets']);
  assert.deepEqual(visibleDashboards(state), []);

  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(visibleStandardPages(state), ['home']);
  assert.deepEqual(visibleDashboards(state).map(item => item.id), ['d1']);
});

test('without pinned dashboard tabs, selecting Home or Markets shows just that page', () => {
  let state = initialWorkspace();
  assert.deepEqual(visibleStandardPages(state), ['home']);
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.deepEqual(visibleStandardPages(state), ['markets']);
});

test('deleting the selected folder releases its dashboards and preserves IDs, general pins and the open page', () => {
  let state = screener();
  state = reduce(state, { type: 'create-dashboard', folderId: null, id: 'loose', name: 'dashboard 3' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd2' });
  state = reduce(state, { type: 'toggle-dashboard-separator', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'select-dashboard', id: 'd3' });
  state = reduce(state, { type: 'delete-folder', id: 'screener' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(state.folders, []);
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'd3' });
  assert.deepEqual(state.looseDashboards.map(item => item.id), ['loose', 'd1', 'd2', 'd3']);
  assert.deepEqual(state.looseDashboards[3], { id: 'd3', name: 'Dashboard 3 (2)', bookmarked: true, separatorAfter: true });
  assert.equal(state.looseDashboards[2].bookmarked, false);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
});

test('moving the open dashboard out of its folder preserves its general pin, separator, and page', () => {
  let state = screener();
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'toggle-dashboard-separator', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'move-dashboard', folderId: 'screener', destinationId: null, id: 'd3' });
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'd3' });
  assert.deepEqual(state.looseDashboards, [{ id: 'd3', name: 'Dashboard 3', bookmarked: true, separatorAfter: true }]);
  assert.equal(state.folders[0].dashboards.length, 2);
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
});

test('renaming a folder preserves both types of pin and rejects a name used by another folder', () => {
  let state = screener();
  state = reduce(state, { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'toggle-dashboard', scope: 'general', folderId: 'screener', id: 'd3' });
  state = reduce(state, { type: 'create-folder', id: 'other', name: 'Research' });
  assert.equal(reduce(state, { type: 'rename-folder', id: 'screener', name: ' research ' }), state);
  const dashboards = state.folders[0].dashboards;
  state = reduce(state, { type: 'rename-folder', id: 'screener', name: ' Ideas ' });
  assert.equal(state.folders[0].name, 'Ideas');
  assert.equal(state.folders[0].dashboards, dashboards);
});

test('names are trimmed, duplicate names are refused within their scope, and folders keep separate dashboards', () => {
  let state = reduce(initialWorkspace(), { type: 'create-folder', id: 'one', name: ' Screener ' });
  assert.equal(state.folders[0].name, 'Screener');
  assert.equal(reduce(state, { type: 'create-folder', id: 'duplicate', name: 'screener' }), state);
  assert.equal(reduce(state, { type: 'create-folder', id: 'blank', name: '   ' }), state);
  state = reduce(state, { type: 'create-dashboard', folderId: 'one', id: 'first', name: 'Overview' });
  assert.equal(reduce(state, { type: 'create-dashboard', folderId: 'one', id: 'duplicate', name: 'overview' }), state);
  state = reduce(state, { type: 'create-folder', id: 'two', name: 'Other' });
  state = reduce(state, { type: 'create-dashboard', folderId: 'two', id: 'second', name: 'Overview' });
  assert.equal(state.folders[1].dashboards[0].name, 'Overview');
});

test('saved state restores folder selection, active dashboard and bookmarks exactly', () => {
  const state = reduce(screener(), { type: 'toggle-dashboard', scope: 'folder', folderId: 'screener', id: 'd1' });
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
  const { lastStandardPage: _, ...oldState } = state;
  assert.deepEqual(parseWorkspace(JSON.stringify(oldState)), oldState);
});

test('a legacy folder page becomes a list filter with the last standard page open', () => {
  const { looseDashboards: _, ...oldState } = screener();
  const legacy = { ...oldState, lastStandardPage: 'markets', view: { kind: 'folder', id: 'screener' } };
  assert.deepEqual(parseWorkspace(JSON.stringify(legacy)), {
    ...oldState, looseDashboards: [], lastStandardPage: 'markets', view: { kind: 'standard', id: 'markets' },
  });
});

test('invalid saved data is rejected, including missing dashboard references', () => {
  assert.equal(parseWorkspace('{broken'), null);
  assert.equal(parseWorkspace('null'), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), activeFolderId: 'missing' })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), view: { kind: 'dashboard', id: 'missing' } })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), bookmarks: { home: 'true', markets: true } })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), folders: [null] })), null);
});
