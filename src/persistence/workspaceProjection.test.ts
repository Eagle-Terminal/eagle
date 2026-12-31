import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CHART, newBuilderIndicator, newIndicator } from '../chart/chartSettings.ts';
import { HISTORY_SEARCH } from '../chart/historyUniverse.ts';
import { BASE_OPTIONS, BASE_STYLE } from '../chart/engine/drawings/tools.ts';
import { DEFAULT_MARKET, watchlistState } from '../dashboard/marketData.ts';
import { DEFAULT_WIDGETS } from '../dashboard/widgetPreferences.ts';
import { initialWorkspace, MARKETS_DASHBOARD_ID, parseWorkspace, type Workspace } from '../workspace.ts';
import { hydrateWorkspace, LocalDependencyError, projectWorkspace } from './workspaceProjection.ts';
import { stableJson } from './workspaceProtocol.ts';

function example() {
  const state = initialWorkspace();
  const data = structuredClone(DEFAULT_MARKET);
  data.lists.push({ id: 'my-list', name: 'Momentum', folderId: 'my-watchlists', symbols: ['AAPL'],
    columns: [{ id: 'Ticker', width: 140 }], screen: { condition: 'PRICE > 100' } });
  data.listId = 'my-list';
  data.flags = { AAPL: 'red' };
  data.screener = { kind: 'list', id: 'my-list', direction: 'up' };
  const settings = structuredClone(DEFAULT_CHART);
  settings.drawingBook = { AAPL: [{ type: 'horizontalLine', id: 'line', style: BASE_STYLE, options: BASE_OPTIONS,
    points: [{ time: 1600000000, price: 180 }], text: 'Support', locked: true, hidden: false }] };
  state.looseDashboards.push({
    id: 'd1', name: 'My dashboard', bookmarked: true, flag: 'blue', theme: 'light',
    marketData: data, chartSync: { crosshair: true }, panels: [
      { id: 'a', kind: 'chart', x: 0, y: 0, w: 12, h: 12, chartSettings: settings, chartView: {
        '1D': { symbol: 'AAPL', interval: '1D', follow: true, bars: 120, offset: 10, from: 1600000000, to: 1700000000 },
      } },
      { id: 'w', kind: 'watchlist', x: 12, y: 0, w: 12, h: 12, watchlist: watchlistState(data) },
    ],
  });
  const { appearance, type, indicators } = settings;
  state.chartLibrary = { favorites: ['action:add'], favoriteSlots: { 'action:add': 2 },
    templates: [{ id: 'one', name: 'My style', settings: { type, appearance, indicators } }] };
  state.assetAlerts = [{ id: 'threshold', symbol: 'AAPL', direction: 'above', price: 100 }];
  state.favoriteFlags = ['red', 'blue'];
  state.dashboardDefaults = { verticalScroll: true };
  state.toolbarWidgets = DEFAULT_WIDGETS;
  state.brandDivider = true;
  state.topbarDividers = [{ dashboardId: 'd1', side: 'left' }];
  return state;
}

const json = (state: Workspace) => JSON.parse(JSON.stringify(state));

test('initial documents are deterministic and ignore local navigation, appearance and market refreshes', () => {
  const local = initialWorkspace();
  const docs = projectWorkspace(local);
  local.activeDashboardId = MARKETS_DASHBOARD_ID;
  local.settingsSection = 'profile';
  local.appearance = { theme: 'light', scale: 1 };
  local.folders[1].dashboards[0].marketData = { ...DEFAULT_MARKET, notes: { AAPL: 'private' }, watchMetrics: { AAPL: { PRICE: 123 } } };
  assert.deepEqual(projectWorkspace(local), docs);
  assert.deepEqual(projectWorkspace(initialWorkspace()), docs);
  assert.deepEqual(hydrateWorkspace(local, docs), parseWorkspace(JSON.stringify(local)));
});

test('layout, charts, watchlists, screener and preferences survive a JSONB round trip as separate documents', () => {
  const source = example();
  const docs = projectWorkspace(source);
  const target = hydrateWorkspace(initialWorkspace(), JSON.parse(stableJson(docs)));
  assert.deepEqual(json(target), json(parseWorkspace(JSON.stringify(source))!));
  assert.ok(docs['account.market']);
  assert.equal(docs['market.d1'].lists, undefined);
  assert.equal(docs['watchlist.2.d1.w'].lists, undefined);
  assert.deepEqual(projectWorkspace(target), docs);
  source.looseDashboards[0].panels![0].chartSettings!.timeframe = '1W';
  const after = projectWorkspace(source);
  assert.deepEqual(Object.keys(after).filter(key => stableJson(after[key]) !== stableJson(docs[key])), ['chart.2.d1.a']);
});

function withPrivateData() {
  const local = example();
  const page = local.looseDashboards[0];
  const data = page.marketData!;
  data.priceBars = { AAPL: { daily: [{ time: 1600000000, close: 34567 }] } };
  data.watchMetrics = { AAPL: { PRICE: 34567 } };
  data.notes = { AAPL: 'private market note' };
  data.noteBook = { entries: { first: { title: 'private', text: 'private note' } }, folders: [] };
  data.customWatchMetrics = { PRIVATE: 'PRICE * 34567' };
  data.customWatchMetricOwners = { PRIVATE: 'private-metric' };
  data.lists[0].history = { '2025-03-01': ['OLD'] };
  page.panels![1].watchlist = watchlistState(data);
  local.catalogApps = [{ kind: 'custom:private', name: 'private panel', section: 'TOOLS', source: 'private script' }];
  page.panels!.push({ id: 'private-panel', kind: 'custom:private', x: 24, y: 0, w: 8, h: 8 });
  const indicator = newBuilderIndicator({ id: 'private-project', name: 'private study' }, 'private-study');
  page.panels![0].chartSettings!.indicators.splice(1, 0, indicator);
  local.chartLibrary!.favorites.push('indicator:builder:private-project');
  local.chartLibrary!.favoriteSlots!['indicator:builder:private-project'] = 1;
  const { id, kind, ...saved } = indicator;
  local.chartLibrary!.builderDefaults = { 'private-project': saved };
  local.assetAlerts![0].note = 'private alert';
  local.profile = { name: 'private name' };
  local.journalNotebook = { entries: { x: { title: 'private', text: 'private journal' } }, folders: [] };
  local.openPositions = [{ id: 'private position', ticker: 'AAPL', side: 'long', shares: 12, averagePrice: 34567 }];
  return local;
}

test('private data stays local when layouts move between folders and shared settings change', () => {
  const local = withPrivateData();
  const before = projectWorkspace(local);
  assert.doesNotMatch(JSON.stringify(before), /private|34567|"OLD"/i);
  assert.deepEqual(before, projectWorkspace(example()));
  const other = example();
  const page = other.looseDashboards.pop()!;
  page.panels![0].chartSettings!.timeframe = '1W';
  page.marketData!.flags = { MSFT: 'yellow' };
  other.folders[2].dashboards.push(page);
  const incoming = projectWorkspace(other);
  const restored = hydrateWorkspace(local, incoming);
  const expected = json(local);
  const moved = expected.looseDashboards.pop();
  moved.panels[0].chartSettings.timeframe = '1W';
  moved.marketData.flags = { MSFT: 'yellow' };
  moved.panels[1].watchlist.flags = moved.marketData.flags;
  expected.folders[2].dashboards.push(moved);
  assert.deepEqual(json(restored), json(parseWorkspace(JSON.stringify(expected))!));
  assert.deepEqual(projectWorkspace(restored), incoming);
  assert.deepEqual(projectWorkspace(local), before);
});

test('remote deletion cannot orphan notes, custom panels, Builder indicators, metrics or alert notes', () => {
  const removed = projectWorkspace(initialWorkspace());
  const historical = example();
  historical.looseDashboards[0].marketData!.lists[0].history = { '2026-03-13': ['ABC'] };
  assert.throws(() => hydrateWorkspace(historical, removed), LocalDependencyError);
  const privateData = withPrivateData();
  for (const key of ['notes', 'noteBook', 'customWatchMetrics'] as const) {
    const local = example();
    Object.assign(local.looseDashboards[0].marketData!, { [key]: privateData.looseDashboards[0].marketData![key] });
    assert.throws(() => hydrateWorkspace(local, removed), LocalDependencyError);
  }
  for (const key of ['chart.2.d1.a', 'chartLibrary', 'watchlist.2.d1.w', 'alerts']) {
    const docs = projectWorkspace(example());
    delete docs[key];
    assert.throws(() => hydrateWorkspace(privateData, docs), LocalDependencyError);
  }
  const local = example();
  local.looseDashboards[0].panels!.push(privateData.looseDashboards[0].panels![2]);
  assert.throws(() => hydrateWorkspace(local, removed), LocalDependencyError);
  assert.deepEqual(hydrateWorkspace(example(), removed), initialWorkspace());
});

test('rejects unknown fields, malformed values, missing links and orphan documents', () => {
  const source = example();
  const docs = projectWorkspace(source);
  const check = (change: (docs: any) => void) => {
    const copy = structuredClone(docs);
    change(copy);
    assert.throws(() => hydrateWorkspace(source, copy));
  };
  check(copy => delete copy['dashboard.d1']);
  check(copy => copy['dashboard.d1'].panels[0].w = 300);
  check(copy => copy['chart.2.d1.a'].chartSettings.appearance.secret = 'unknown');
  check(copy => copy['account.market'].lists[0].secret = true);
  check(copy => copy['market.d1'].notes = { AAPL: 'hidden' });
  check(copy => copy['watchlist.2.d1.w'].customWatchMetrics = { SPY: 'PRICE' });
  check(copy => copy.navigation.version = 2);
  check(copy => copy.preferences.profile = { name: 'hidden' });
  check(copy => copy['dashboard.ghost'] = { id: 'ghost' });
  check(copy => copy['chart.2.d1.a'].chartView['1D'].bars = -1);
  check(copy => copy.alerts.assetAlerts[0].note = 'untrusted');
  check(copy => copy.navigation.looseDashboards.push('d1'));
  assert.deepEqual(projectWorkspace(source), docs);
});

test('synced company columns and sort order survive offline reload without copying company snapshots', () => {
  const local = example();
  const data = local.looseDashboards[0].marketData!;
  data.companies = { AAPL: { sector: 'private feed', theme: 'private theme' } };
  data.lists[0].columns = [{ id: 'Sector' }, { id: 'Theme' }];
  data.lists[0].sort = { id: 'Sector', direction: 'alphabetical' };
  data.columnTemplates = [{ name: 'Rotation', columns: [{ id: 'Theme' }] }];
  const docs = projectWorkspace(local);
  assert.doesNotMatch(JSON.stringify(docs), /private/);
  const target = hydrateWorkspace(initialWorkspace(), docs);
  const reloaded = parseWorkspace(JSON.stringify(target))!;
  const market = reloaded.looseDashboards[0].marketData!;
  assert.equal(market.companies, undefined);
  assert.deepEqual(market.lists[0], data.lists[0]);
  assert.deepEqual(market.columnTemplates, data.columnTemplates);
  assert.deepEqual(projectWorkspace(reloaded), docs);
});

test('full Eagle watchlist uses terminal tickers across devices and excludes quotes', () => {
  const state = example();
  const page = state.looseDashboards[0];
  const data = page.marketData!;
  const symbols = HISTORY_SEARCH.map(({ ticker }) => ticker);
  data.lists.at(-1)!.symbols = symbols;
  data.watchMetrics = { AAPL: { PRICE: 12345 } };
  page.panels![1].watchlist = watchlistState(data);
  const docs = projectWorkspace(state);
  assert.doesNotMatch(JSON.stringify(docs), /watchMetrics/);
  const received = hydrateWorkspace(initialWorkspace(), JSON.parse(stableJson(docs))).looseDashboards[0];
  assert.deepEqual(received.marketData!.lists.at(-1)!.symbols, symbols);
  assert.deepEqual(received.panels![1].watchlist!.lists.at(-1)!.symbols, symbols);
});

test('native studies, drawing templates, metrics profiles and structured screener rules round trip', () => {
  const local = example();
  const lib = local.chartLibrary!;
  const { id, kind, ...defaults } = newIndicator('rsline', 'rs');
  lib.indicatorDefaults = { rsline: defaults };
  lib.templates[0].settings.indicators.push({ ...newIndicator('rsline', 'rs-pane'), abovePrice: true, paneRatio: 1.8 });
  lib.favorites.push('group:first');
  lib.favoriteSlots!['group:first'] = 3;
  lib.favoriteGroups = [{ id: 'group:first', label: '📊', members: ['action:add'] }];
  lib.drawingTemplates = { text: [{ name: 'Annotation', style: BASE_STYLE, options: BASE_OPTIONS }] };
  lib.drawingFavorites = { AAPL: ['line'] };
  const page = local.looseDashboards[0];
  const data = page.marketData!;
  data.metricsProfiles = [{ id: 'g', name: 'Growth', metricsAnnual: true, metricLayout: [['EPS'], ['Sales']],
    metricsResultHeights: { above: 200 }, metricDividerStyles: { 'separator:results-above': { orientation: 'vertical', length: 20 } } }];
  data.activeMetricsProfile = 'g';
  data.metricsClassTemplates = { Stocks: 'g' };
  data.metricsCompanyProfile = { visible: true, tabs: ['History'] };
  data.customIndexes = [{ id: 'basket', name: 'Personal basket', base: 100, symbols: ['AAPL', 'MSFT'] }];
  data.lists.at(-1)!.screen = { source: { id: 'favorites', kind: 'list' },
    rules: [{ field: 'metric:PRICE', operator: '>', mode: 'value', value: '100' }] };
  data.lists[0].charts = { favoriteRanges: ['1 month'], style: 'Line' };
  page.panels![1].watchlist = watchlistState(data);
  const docs = projectWorkspace(local);
  assert.deepEqual(json(hydrateWorkspace(initialWorkspace(), docs)), json(parseWorkspace(JSON.stringify(local))!));
});
