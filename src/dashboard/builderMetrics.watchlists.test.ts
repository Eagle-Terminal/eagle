import '../../test/dom.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { accountLocal, clearAccountStorageScope, setAccountStorageScope } from '../accountStorage.ts';
import { emptyLibrary } from '../builder/library/libraryStore.ts';
import { projectKey, readProjects } from '../builder/scripts.ts';
import { DEFAULT_CHART } from '../chart/chartSettings.ts';
import { exportLocalBackup, inspectLocalBackup, restoreLocalBackup } from '../persistence/backup.ts';
import { hydrateBuilder, projectBuilder } from '../persistence/builderProjection.ts';
import { initialWorkspace, parseWorkspace, workspaceReducer } from '../workspace.ts';
import { prepareProjectChange, projectUsage } from './builderStorage.ts';
import { watchColumnValue } from './marketData.ts';

const owner = { project: 'https://test.invalid', actorId: 'owner' };
const workspaceKey = 'eagle.workspace.v1';
beforeEach(() => setAccountStorageScope(owner.project, owner.actorId));
afterEach(() => { clearAccountStorageScope(); localStorage.clear(); });

function setup() {
  let state = initialWorkspace();
  state.looseDashboards.push({ id: 'desk', name: 'Desk', bookmarked: true, panels: [
    { id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8, chartSettings: structuredClone(DEFAULT_CHART) },
  ] });
  state.activeDashboardId = 'desk';
  function save(id: string, name: string, source: string, deleting = false) {
    const previous = readProjects().find(item => item.id === id);
    const item = { type: 'Metric', id, section: 'TOOLS', source, name } as const;
    const change = prepareProjectChange(state, previous, item, deleting ? projectUsage(state, item) : undefined);
    state = change.state;
    accountLocal.setItem(projectKey, change.value);
  }
  save('m', 'RATIO', 'PRICE * 2');
  state = workspaceReducer(state, { type: 'add-wing', id: 'desk', folderId: null, panelId: 'wing',
    chartId: 'chart', kind: 'watchlist' });
  const page = () => state.looseDashboards.find(d => d.id === 'desk')!;
  const wing = () => page().panels!.find(panel => panel.id === 'wing')!.watchlist!;
  const snapshot = () => ({ state, projects: readProjects(), library: emptyLibrary() });
  return { page, wing, save, snapshot };
}

test('a Builder edit updates an existing chart wing and survives sync and backup restore', async () => {
  const { page, wing, save, snapshot } = setup();
  const other = snapshot();
  save('m', 'RATIO', 'PRICE * 7');
  for (const data of [page().marketData!, wing()]) {
    assert.equal(watchColumnValue({ ...page().marketData!, ...data, watchMetrics: { AAPL: { PRICE: 10 } } },
      { id: 'price', formula: 'RATIO' }, 'AAPL'), 70);
  }
  const current = snapshot();
  const remote = hydrateBuilder(other, projectBuilder(current));
  assert.equal(remote.state.looseDashboards.find(d => d.id === 'desk')!.panels![1].watchlist!.customWatchMetrics!.RATIO, 'PRICE * 7');
  accountLocal.setItem(workspaceKey, JSON.stringify(current.state));
  const json = await exportLocalBackup(owner);
  localStorage.clear();
  assert.ok(inspectLocalBackup(owner, json).canRestore);
  await restoreLocalBackup(owner, json);
  const restored = parseWorkspace(accountLocal.getItem(workspaceKey)!);
  assert.ok(restored);
  assert.deepEqual(projectBuilder({ ...current, state: restored, projects: readProjects() }), projectBuilder(current));
});

test('rename rewrites dependent formulas in a wing and delete protects their references', () => {
  const { page, wing, save } = setup();
  wing().customWatchMetrics = { ...wing().customWatchMetrics, OTHER: 'RATIO + 3' };
  save('m', 'NEXT_RATIO', 'PRICE * 2');
  assert.deepEqual(wing().customWatchMetrics, { NEXT_RATIO: 'PRICE * 2', OTHER: 'NEXT_RATIO + 3' });
  assert.deepEqual(wing().customWatchMetricOwners, { NEXT_RATIO: 'm' });
  assert.throws(() => save('m', 'NEXT_RATIO', 'PRICE * 2', true), /used by OTHER/);
  assert.equal(page().marketData?.customWatchMetrics?.NEXT_RATIO, 'PRICE * 2');
  delete wing().customWatchMetrics!.OTHER;
  save('m', 'NEXT_RATIO', 'PRICE * 2', true);
  assert.deepEqual(wing().customWatchMetrics, {});
  assert.deepEqual(wing().customWatchMetricOwners, {});
  assert.deepEqual(page().marketData?.customWatchMetrics, {});
});

test('unowned namesakes in an independent watchlist remain local', () => {
  const { wing, save } = setup();
  wing().customWatchMetricOwners = {};
  wing().customWatchMetrics = { RATIO: 'PRICE * 8' };
  save('m', 'RATIO', 'PRICE * 7');
  save('m', 'RENAMED', 'PRICE * 7');
  save('m', 'RENAMED', 'PRICE * 7', true);
  assert.deepEqual(wing().customWatchMetrics, { RATIO: 'PRICE * 8' });
});
