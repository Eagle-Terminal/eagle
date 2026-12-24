import assert from 'node:assert/strict';
import test from 'node:test';
import { initialWorkspace, workspaceReducer } from '../workspace.ts';
import { hydrateWorkspace, projectWorkspace } from './workspaceProjection.ts';
import { mergeNavigation } from './workspaceNavigation.ts';

const folder = (id: string, dashboards: string[] = [], name = id) => ({ id, name, dashboards });
const nav = (looseDashboards: string[] = [], folders: ReturnType<typeof folder>[] = []) =>
  ({ version: 1, looseDashboards, folders });

test('Chrome and Edge create dashboards from the same base and both survive hydration', () => {
  const state = initialWorkspace();
  const base = projectWorkspace(state);
  const create = (id: string) => projectWorkspace(workspaceReducer(state, {
    type: 'create-dashboard', folderId: null, id, name: id,
  }));
  const chrome = create('Chrome'), edge = create('Edge');
  const navigation = mergeNavigation(base.navigation, chrome.navigation, edge.navigation);
  assert.ok(navigation);
  const restored = hydrateWorkspace(state, { ...chrome, ...edge, navigation });
  assert.deepEqual(restored.looseDashboards.slice(-2).map(d => d.name), ['Chrome', 'Edge']);
});

test('same-gap inserts preserve both orders, common additions occur once and clients converge', () => {
  const base = nav(['old', 'last'], [folder('Research', ['prior'])]);
  const a = nav(['ahead', 'old', 'z', 'a', 'common', 'last'], [
    folder('Research', ['prior', 'second']), folder('Growth', ['company']),
  ]);
  const b = nav(['old', 'd', 'common', 'last', 'tail'], [
    folder('Macro'), folder('Research', ['first', 'prior']),
  ]);
  const expected = nav(['ahead', 'old', 'd', 'z', 'a', 'common', 'last', 'tail'], [
    folder('Macro'), folder('Research', ['first', 'prior', 'second']), folder('Growth', ['company']),
  ]);
  const before = structuredClone([base, a, b]);
  assert.deepEqual(mergeNavigation(base, a, b), expected);
  assert.deepEqual(mergeNavigation(base, b, a), expected);
  assert.deepEqual(mergeNavigation(base, expected, a), expected);
  assert.deepEqual(mergeNavigation(base, expected, b), expected);
  assert.deepEqual([base, a, b], before);
});

test('deletions, moves, renames and reordering are never treated as additions', () => {
  const base = nav(['one', 'two'], [folder('Desk', ['three'])]);
  const a = nav(['one', 'two', 'new'], base.folders);
  for (const b of [
    nav(['one'], base.folders), nav(['two', 'one'], base.folders),
    nav(['one', 'two', 'three'], [folder('Desk')]),
    nav(base.looseDashboards, [folder('Desk', ['three'], 'Other')]),
    nav(base.looseDashboards), nav(['new', 'one', 'two'], base.folders),
  ]) {
    assert.equal(mergeNavigation(base, a, b), undefined);
    assert.equal(mergeNavigation(base, b, a), undefined);
  }
  assert.equal(mergeNavigation(base, nav(['two', 'one'], base.folders), nav(['two', 'one', 'x'], base.folders)), undefined);
});

test('conflicting identities and duplicate folder names require a choice', () => {
  const a = nav(['one'], [folder('a', ['inside'], 'Research')]);
  for (const b of [
    nav(['inside']), nav([], [folder('b', ['inside'])]), nav([], [folder('one')]),
    nav(['a']), nav([], [folder('b', [], 'RESEARCH')]), nav([], [folder('a', [], 'Finance')]),
    nav(['two', 'two']), nav(['two'], [folder('b', ['two'])]),
  ]) assert.equal(mergeNavigation(nav(), a, b), undefined);
});

test('malformed or unsupported documents are never silently truncated', () => {
  for (const b of [
    {}, { ...nav(), version: 2 }, { ...nav(), extra: true }, nav(['']),
    { ...nav(), folders: [null] }, { ...nav(), looseDashboards: [2] },
    { ...nav(), folders: [{ ...folder('a'), extension: true }] },
  ]) assert.equal(mergeNavigation(nav(), nav(), b), undefined);
});
