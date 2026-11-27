import test from 'node:test';
import assert from 'node:assert/strict';
import { initialWorkspace, parseWorkspace, pinnedDashboards, visibleStandardPages, workspaceReducer as reduce } from './workspace.ts';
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

test('pinning keeps a standard page visible when another page or a folder is opened', () => {
  let state = { ...initialWorkspace(), bookmarks: { home: false, markets: false } };
  state = reduce(state, { type: 'toggle-standard', id: 'home' });
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  assert.deepEqual(visibleStandardPages(state), ['home', 'markets']);
  state = reduce(state, { type: 'create-folder', id: 'screener', name: 'Screener' });
  assert.deepEqual(visibleStandardPages(state), ['home']);
  state = reduce(state, { type: 'toggle-standard', id: 'home' });
  assert.deepEqual(visibleStandardPages(state), []);
});

test('a second click deselects the folder, removes its tabs and restores the last standard page', () => {
  let state = reduce(initialWorkspace(), { type: 'select-standard', id: 'markets' });
  state = reduce(state, { type: 'create-folder', id: 'screener', name: 'Screener' });
  state = reduce(state, { type: 'create-dashboard', folderId: 'screener', id: 'tracker', name: 'Tracker' });
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(pinnedDashboards(state), []);
  assert.deepEqual(state.view, { kind: 'standard', id: 'markets' });
  assert.equal(state.folders[0].dashboards.length, 1);
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'tracker' });
  assert.deepEqual(pinnedDashboards(state).map(item => item.id), ['tracker']);
});

test('deselecting a folder does not change a standard page that is already in use', () => {
  let state = screener();
  state = reduce(state, { type: 'select-standard', id: 'markets' });
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.equal(state.activeFolderId, null);
  assert.deepEqual(state.view, { kind: 'standard', id: 'markets' });
});

test('selecting another folder replaces its pinned dashboards and immediately selects the first pinned dashboard', () => {
  let state = screener();
  state = reduce(state, { type: 'create-folder', id: 'home2', name: 'HOME 2' });
  state = reduce(state, { type: 'create-dashboard', folderId: 'home2', id: 'tracker', name: 'Theme Tracker' });
  assert.deepEqual(pinnedDashboards(state).map(item => item.name), ['Theme Tracker']);
  state = reduce(state, { type: 'toggle-dashboard', folderId: 'screener', id: 'd1' });
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.equal(state.activeFolderId, 'screener');
  assert.deepEqual(pinnedDashboards(state).map(item => item.id), ['d2', 'd3']);
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'd2' });
  assert.equal(state.folders[0].dashboards.length, 3);
});

test('live bookmark changes only affect the pinned tabs, preserving the current dashboard and all folder contents', () => {
  let state = screener();
  state = reduce(state, { type: 'toggle-dashboard', folderId: 'screener', id: 'd3' });
  assert.deepEqual(pinnedDashboards(state).map(item => item.id), ['d1', 'd2']);
  assert.deepEqual(state.view, { kind: 'dashboard', id: 'd3' });
  assert.equal(state.folders[0].dashboards.length, 3);
  state = reduce(state, { type: 'select-dashboard', folderId: 'screener', id: 'd3' });
  assert.equal(state.folders[0].dashboards[2].bookmarked, false);
  state = reduce(state, { type: 'toggle-dashboard', folderId: 'screener', id: 'd3' });
  assert.deepEqual(pinnedDashboards(state).map(item => item.id), ['d1', 'd2', 'd3']);
});

test('a folder without bookmarks is still selected and never shows tabs from the previous folder', () => {
  let state = screener();
  state = reduce(state, { type: 'create-folder', id: 'empty', name: 'Empty' });
  assert.deepEqual(pinnedDashboards(state), []);
  assert.deepEqual(state.view, { kind: 'folder', id: 'empty' });
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  for (const id of ['d1', 'd2', 'd3']) state = reduce(state, { type: 'toggle-dashboard', folderId: 'screener', id });
  state = reduce(state, { type: 'select-folder', id: 'empty' });
  state = reduce(state, { type: 'select-folder', id: 'screener' });
  assert.deepEqual(pinnedDashboards(state), []);
  assert.deepEqual(state.view, { kind: 'folder', id: 'screener' });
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
  const state = reduce(screener(), { type: 'toggle-dashboard', folderId: 'screener', id: 'd1' });
  assert.deepEqual(parseWorkspace(JSON.stringify(state)), state);
  const { lastStandardPage: _, ...oldState } = state;
  assert.deepEqual(parseWorkspace(JSON.stringify(oldState)), oldState);
});

test('invalid saved data is rejected, including cross-folder page references', () => {
  assert.equal(parseWorkspace('{broken'), null);
  assert.equal(parseWorkspace('null'), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), activeFolderId: 'missing' })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), view: { kind: 'dashboard', id: 'missing' } })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), bookmarks: { home: 'true', markets: true } })), null);
  assert.equal(parseWorkspace(JSON.stringify({ ...screener(), folders: [null] })), null);
});
