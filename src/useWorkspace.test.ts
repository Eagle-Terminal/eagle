import { render } from '../test/render.mjs';
import { act, createElement } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { applyWorkspaceAction, readWorkspace, useWorkspace } from './useWorkspace.ts';
import { allDashboards, initialWorkspace, MARKETS_DASHBOARD_ID } from './workspace.ts';

const storageKey = 'eagle.workspace.v1';
const createFolder = { type: 'create-folder', id: 'ideas', name: 'Ideias' } as const;

function mockStorage(t: TestContext, saved: string | null, blockWrites = false) {
  const entries = new Map(saved === null ? [] : [[storageKey, saved]]);
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: t.mock.fn((key: string, value: string) => {
      if (blockWrites) throw new Error('Storage quota exceeded');
      entries.set(key, value);
    }),
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return storage;
}

for (const [description, saved] of [
  ['malformed JSON', '{invalid'],
  ['a newer format', JSON.stringify({ ...initialWorkspace(), version: 5 })],
]) {
  test(`an edit preserves saved data with ${description}`, t => {
    const storage = mockStorage(t, saved);
    const loaded = readWorkspace();
    assert.match(loaded.warning, /still in storage/);

    const result = applyWorkspaceAction(loaded, createFolder);

    assert.equal(result.state.activeFolderId, 'ideas');
    assert.equal(result.warning, loaded.warning);
    assert.equal(storage.setItem.mock.callCount(), 0);
    assert.equal(storage.getItem(storageKey), saved);
  });
}

test('signed-in accounts keep separate browser workspaces', t => {
  const anonymous = JSON.stringify(initialWorkspace());
  const storage = mockStorage(t, anonymous);
  const first = 'eagle.workspace.account.first';
  const second = 'eagle.workspace.account.second';
  applyWorkspaceAction(readWorkspace(undefined, first), createFolder, first);
  assert.equal(readWorkspace(undefined, first).state.folders.some(folder => folder.id === 'ideas'), true);
  assert.equal(readWorkspace(undefined, second).state.folders.some(folder => folder.id === 'ideas'), false);
  assert.equal(storage.getItem(storageKey), anonymous);
});

test('an edit is saved when storage is available', t => {
  const storage = mockStorage(t, null);
  const result = applyWorkspaceAction(readWorkspace(), createFolder);

  assert.equal(result.warning, '');
  assert.equal(storage.setItem.mock.callCount(), 1);
  assert.equal(storage.getItem(storageKey), JSON.stringify(result.state));
  assert.deepEqual(readWorkspace().state, result.state);
});

test('saving from another tab keeps its open page and preserves the last page opened for reload', t => {
  mockStorage(t, null);
  const background = applyWorkspaceAction(readWorkspace(), { type: 'select-dashboard', id: MARKETS_DASHBOARD_ID });
  applyWorkspaceAction(readWorkspace(), { type: 'open-settings', section: 'profile' });

  const refreshed = readWorkspace(background);
  assert.equal(refreshed.state.settingsSection, undefined);
  const edited = applyWorkspaceAction(refreshed, { type: 'update-profile', changes: { name: 'Jane Doe' } });
  assert.equal(edited.state.settingsSection, undefined);
  assert.equal(readWorkspace().state.settingsSection, 'profile');
  assert.equal(readWorkspace().state.profile?.name, 'Jane Doe');
});

test('a write failure keeps the warning and the saved data while edits continue in the tab', t => {
  const saved = JSON.stringify(initialWorkspace());
  const storage = mockStorage(t, saved, true);
  const result = applyWorkspaceAction(readWorkspace(), createFolder);
  assert.match(result.warning, /could not be saved/);
  assert.equal(result.state.activeFolderId, 'ideas');

  const next = applyWorkspaceAction(result, { type: 'rename-folder', id: 'ideas', name: 'Radar' });

  assert.equal(next.state.folders.find(folder => folder.id === 'ideas')?.name, 'Radar');
  assert.equal(next.warning, result.warning);
  assert.equal(storage.setItem.mock.callCount(), 1);
  assert.equal(storage.getItem(storageKey), saved);
});

test('undo removes the separator and keeps the chart views just saved', async t => {
  const state = initialWorkspace();
  const dashboard = allDashboards(state).find(item => item.id === MARKETS_DASHBOARD_ID)!;
  const { id, folderId } = dashboard;
  const chart = { id: 'prices', kind: 'chart', x: 0, y: 0, w: 12, h: 12 };
  const notes = { id: 'notes', kind: 'notes', x: 12, y: 0, w: 12, h: 12 };
  const separator = { id: 'line', kind: 'separator', overlay: true as const, separatorOrientation: 'vertical' as const, x: 12, y: 0, w: 1, h: 12 };
  const location = { id, folderId };
  mockStorage(t, JSON.stringify(state));
  let workspace!: ReturnType<typeof useWorkspace>;
  function Panel() {
    workspace = useWorkspace();
    return null;
  }
  const page = await render(createElement(Panel));
  t.after(() => page.unmount());
  const apply = (action: Parameters<typeof workspace.apply>[0]) => act(async () => { assert.equal(await workspace.apply(action), true, action.type); });
  await apply({ ...location, type: 'set-dashboard-panels', panels: [chart, notes] });
  await apply({ ...location, type: 'set-dashboard-preference', key: 'joined', value: true, scope: 'page' });
  await apply({ ...location, type: 'set-dashboard-panels', panels: [chart, notes, separator] });
  const panels = () => allDashboards(workspace.state).find(item => item.id === id)!.panels!;
  assert.ok(panels().some(panel => panel.id === 'line'));
  const daily = { symbol: 'SPY', interval: '1D' as const, follow: true, bars: 120, offset: 7, from: 1_650_000_000, to: 1_710_000_000, scale: 'manual' as const, priceLow: 400, priceHigh: 600 };
  const hourly = { ...daily, interval: '1h' as const, offset: 4 };
  for (const view of [daily, hourly]) {
    await apply({ ...location, type: 'set-chart-view', panelId: chart.id, view });
  }
  await act(async () => { assert.equal(await workspace.undo(), true); });
  assert.ok(!panels().some(panel => panel.id === 'line'));
  const views = { '1D': daily, '1h': hourly };
  assert.deepEqual(panels().find(panel => panel.id === chart.id)?.chartView, views);
  const restored = allDashboards(readWorkspace().state).find(item => item.id === id)!;
  assert.deepEqual(restored.panels!.find(panel => panel.id === chart.id)?.chartView, views);
});
