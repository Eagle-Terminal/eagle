import assert from 'node:assert/strict';
import { it } from 'node:test';
import { initialWorkspace, workspaceReducer } from '../workspace.ts';
import { DEFAULT_MARKET } from './marketData.ts';
import { amountIn, calculateKelly, calculatePosition, defaultPositionSize } from './positionSize.ts';
import type { PositionSizeSettings } from './positionSize.ts';

const long: PositionSizeSettings = {
  linked: false, calculated: true, fraction: 'Quarter',
  account: 100_000, entry: 50, stop: 46.5, target: 60,
  risk: { unit: 'percent', value: 1 }, cap: { unit: 'percent', value: 25 },
};

it('rounds down to whole shares and uses that quantity for value and risk', () => {
  assert.deepEqual(calculatePosition({ ...long, stop: 47 }),
    { shares: 333, value: 16_650, risk: 999, multiple: 10 / 3 });
  assert.deepEqual(calculatePosition(long), { shares: 285, value: 14_250, risk: 997.5, multiple: 10 / 3.5 });
  assert.deepEqual(calculatePosition({ ...long, cap: { unit: 'dollars', value: 10_000 }, target: undefined }),
    { shares: 200, value: 10_000, risk: 700, multiple: undefined });
  assert.equal(amountIn(long.risk, 'dollars', 200_000), 2_000);
  assert.equal(amountIn({ unit: 'dollars', value: 1_000 }, 'percent', 200_000), 0.5);
  for (const changes of [{ entry: 0 }, { stop: 50 }, { stop: 60 }, { target: 49 }, { cap: { unit: 'percent', value: 101 } }] as const) {
    assert.ok('error' in calculatePosition({ ...long, ...changes }));
  }
});

it('applies the fractional Kelly percentage before converting to dollars', () => {
  const settings = { ...long, winRate: 50, averageWin: 300, averageLoss: 100 };
  const result = calculateKelly(settings)!;
  assert.equal(result.full.toFixed(2), '33.33');
  assert.equal(result.percent, 8.33);
  assert.ok(Math.abs(result.dollars! - 8_330) < 1e-8);
  const half = calculateKelly({ ...settings, fraction: 'Half' })!;
  assert.equal(half.percent, 16.67);
  assert.ok(Math.abs(half.dollars! - 16_670) < 1e-8);
  const negative = calculateKelly({ ...settings, winRate: 10 })!;
  assert.ok(negative.full < 0);
  assert.equal(negative.percent, 0);
  assert.equal(calculateKelly({ ...settings, averageLoss: 0 }), undefined);
});

it('follows dashboard quotes when linked and preserves input during layout updates', () => {
  const panel = { id: 'calculator', kind: 'position-size', x: 0, y: 0, w: 8, h: 10 };
  const initial = initialWorkspace();
  const dashboard = { id: 'calculator-test', name: 'Calculator test', bookmarked: false, panels: [panel] };
  const location = { folderId: null, id: dashboard.id };
  let state = { ...initial, looseDashboards: [...initial.looseDashboards, dashboard] };
  const saved = () => state.looseDashboards.find(item => item.id === dashboard.id)!.panels![0];
  const market = { ...DEFAULT_MARKET, symbol: 'ORBX', watchMetrics: { ORBX: { PRICE: 50 }, NRTX: { PRICE: 70 } } };
  state = workspaceReducer(state, { ...location, type: 'update-market-data', update: () => market });
  assert.deepEqual(saved().positionSize, defaultPositionSize(market));
  state = workspaceReducer(state, { ...location, type: 'update-position-size', panelId: panel.id, changes: { account: 100_000 } });
  state = workspaceReducer(state, { ...location, type: 'set-dashboard-panels', panels: [{ ...panel, w: 12 }] });
  assert.equal(saved().positionSize?.account, 100_000);
  state = workspaceReducer(state, { ...location, type: 'update-market-data', update: data => ({ ...data, symbol: 'NRTX' }) });
  assert.equal(saved().positionSize?.entry, 70);
  state = workspaceReducer(state, { ...location, type: 'update-position-size', panelId: panel.id, changes: { linked: false } });
  state = workspaceReducer(state, { ...location, type: 'update-market-data', update: data => ({ ...data, symbol: 'ORBX' }) });
  assert.equal(saved().positionSize?.symbol, 'NRTX');
  state = workspaceReducer(state, { ...location, type: 'update-position-size', panelId: panel.id, changes: { linked: true } });
  assert.equal(saved().positionSize?.entry, 50);
  state = workspaceReducer(state, { ...location, type: 'update-market-data', update: data => ({ ...data, symbol: 'VELX' }) });
  assert.equal(saved().positionSize?.symbol, 'VELX');
  assert.equal(saved().positionSize?.entry, undefined);
});

it('updates the linked calculator when a chart selects a new dashboard symbol', () => {
  const initial = initialWorkspace();
  const marketData = { ...DEFAULT_MARKET, symbol: 'ORBX', watchMetrics: { ORBX: { PRICE: 50 }, NRTX: { PRICE: 70 } } };
  const panel = { x: 0, y: 0, w: 8, h: 10 };
  const dashboard = { id: 'chart-test', name: 'Chart test', bookmarked: false, marketData, panels: [
    { ...panel, id: 'chart', kind: 'chart' },
    { ...panel, id: 'calculator', kind: 'position-size', x: 8, positionSize: defaultPositionSize(marketData) },
    { ...panel, id: 'manual', kind: 'position-size', x: 16, positionSize: { ...defaultPositionSize(marketData), linked: false } },
  ] };
  const location = { folderId: null, id: dashboard.id };
  let state = { ...initial, looseDashboards: [...initial.looseDashboards, dashboard] };
  const saved = () => state.looseDashboards.find(item => item.id === dashboard.id)!;
  state = workspaceReducer(state, { ...location, type: 'update-chart-settings', panelId: 'chart', symbol: 'NRTX', update: settings => settings });
  assert.equal(saved().marketData?.symbol, 'NRTX');
  assert.equal(saved().panels?.[1].positionSize?.entry, 70);
  assert.equal(saved().panels?.[2].positionSize?.entry, 50);
  state = workspaceReducer(state, { ...location, type: 'update-chart-settings', panelId: 'chart', symbol: 'VELX', update: settings => settings });
  assert.equal(saved().panels?.[1].positionSize?.symbol, 'VELX');
  assert.equal(saved().panels?.[1].positionSize?.entry, undefined);
  assert.equal(saved().panels?.[2].positionSize?.symbol, 'ORBX');
});
