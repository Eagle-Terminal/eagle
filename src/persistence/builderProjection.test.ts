import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLibrary } from '../builder/library/libraryStore.ts';
import { DEFAULT_CHART, newBuilderIndicator } from '../chart/chartSettings.ts';
import { DEFAULT_MARKET, watchlistState } from '../dashboard/marketData.ts';
import { initialWorkspace } from '../workspace.ts';
import { hydrateBuilder, MissingBuilderOwnerError, projectBuilder, validateBuilder, validateBuilderActivation, type BuilderState } from './builderProjection.ts';
import { stableJson } from './workspaceProtocol.ts';
import { projectWorkspace } from './workspaceProjection.ts';
import { prepareProjectChange } from '../dashboard/builderStorage.ts';
import { libraryKey, serializeLibrary } from '../builder/library/libraryStore.ts';
import { accountLocal } from '../accountStorage.ts';
import '../../test/dom.mjs';

function fresh(): BuilderState {
  const state = initialWorkspace();
  const chartSettings = structuredClone(DEFAULT_CHART);
  const { appearance, type, indicators } = chartSettings;
  state.looseDashboards.push({
    id: 'my-page', name: 'Research', bookmarked: true, marketData: structuredClone(DEFAULT_MARKET),
    panels: [
      { id: 'chart', kind: 'chart', x: 0, y: 0, w: 12, h: 12, chartSettings },
      { id: 'list', kind: 'watchlist', x: 12, y: 0, w: 12, h: 12, watchlist: watchlistState(DEFAULT_MARKET) },
    ],
  });
  state.chartLibrary = { favorites: ['action:add'], favoriteSlots: { 'action:add': 2 },
    templates: [{ id: 'one', name: 'Style', settings: { type, appearance, indicators: [...indicators] } }] };
  return { state, projects: [], library: emptyLibrary() };
}

function sample() {
  const result = fresh();
  const { projects, library, state } = result;
  const source = 'function Panel() { return <div>Private text</div>; }';
  projects.push(
    { id: 'a', name: 'Custom', type: 'Panel', section: 'TOOLS', source },
    { id: 'b', name: 'Study', type: 'Indicator', section: 'CORE', source: 'indicator("Study")\nplot(close)' },
    { id: 'c', name: 'RATIO', type: 'Metric', section: 'RESEARCH', source: 'PRICE / MA200' },
  );
  library.installations.push({ id: 'library-pub', publicationId: 'pub', version: '1.0.0', section: 'TOOLS',
    type: 'Metric', name: 'DOUBLE_FIELD', source: 'PRICE * 2' });
  library.comments.push({ id: 'x', publicationId: 'pub', text: 'Not shared', author: 'Not shared', created: 5 });
  state.catalogApps = [{ kind: 'custom:a', name: 'Custom', section: 'TOOLS', source, engine: 'jsx' }];
  state.catalogPreferences = { favorites: ['custom:a'], closed: ['CORE'], sections: { 'custom:a': 'CORE' },
    order: { CORE: ['custom:a'] } };
  const page = state.looseDashboards[0];
  const metrics = { customWatchMetricOwners: { RATIO: 'c', DOUBLE_FIELD: 'library-pub' },
    customWatchMetrics: { RATIO: 'PRICE / MA200', DOUBLE_FIELD: 'PRICE * 2' } };
  Object.assign(page.marketData!, metrics);
  Object.assign(page.panels![1].watchlist!, metrics);
  const indicator = newBuilderIndicator(projects[1], 'instance');
  page.panels![0].chartSettings!.indicators.splice(1, 0, indicator);
  page.panels!.splice(1, 0, { id: 'panel', kind: 'custom:a', x: 24, y: 0, w: 6, h: 12, color: 'blue' });
  const chart = state.chartLibrary!;
  chart.templates[0].settings.indicators.push(indicator);
  chart.favorites.push('indicator:builder:b');
  chart.favoriteSlots!['indicator:builder:b'] = 1;
  const { kind, id, ...defaults } = indicator;
  chart.builderDefaults = { b: defaults };
  return result;
}

test('private Builder sync round trips through JSONB with one copy of each executable, including links', () => {
  const source = sample();
  const local = fresh();
  const page = local.state.looseDashboards[0];
  page.marketData!.notes.TEST = 'my local note';
  page.marketData!.customWatchMetrics = { OTHER: 'PRICE * 4' };
  const shared = projectWorkspace(local.state);
  const docs = projectBuilder(source);
  validateBuilder(docs);
  assert.equal(stableJson(docs).split('Private text').length, 2);
  assert.ok(!stableJson(docs).includes('Not shared'));
  const restored = hydrateBuilder(local, JSON.parse(stableJson(docs)));
  assert.deepEqual(restored.projects, source.projects);
  assert.deepEqual(restored.library.installations, source.library.installations);
  assert.deepEqual(restored.library.comments, []);
  assert.equal(restored.library.actor, local.library.actor);
  assert.deepEqual(restored.state.catalogPreferences, source.state.catalogPreferences);
  assert.deepEqual(restored.state.catalogApps, source.state.catalogApps);
  assert.deepEqual(restored.state.chartLibrary, source.state.chartLibrary);
  const data = restored.state.looseDashboards[0].marketData!;
  assert.equal(data.notes.TEST, 'my local note');
  assert.equal(data.customWatchMetrics!.OTHER, 'PRICE * 4');
  assert.equal(data.customWatchMetrics!.DOUBLE_FIELD, 'PRICE * 2');
  assert.deepEqual(projectWorkspace(restored.state), shared);
  assert.deepEqual(projectBuilder(restored), docs);
  assert.deepEqual(projectBuilder(local), { 'builder.meta': { version: 1 } });
});

test('update one private script and remove all links without changing native layouts or local formulas', () => {
  const source = sample();
  const original = projectBuilder(source);
  source.projects[0].source += ' ';
  source.state.catalogApps![0].source = source.projects[0].source;
  const next = projectBuilder(source);
  assert.deepEqual(Object.keys(next).filter(key => stableJson(next[key]) !== stableJson(original[key])), ['builder.projects.a']);
  const before = projectWorkspace(source.state);
  const cleared = hydrateBuilder(source, projectBuilder(fresh()));
  assert.deepEqual(projectBuilder(cleared), { 'builder.meta': { version: 1 } });
  assert.deepEqual(projectWorkspace(cleared.state), before);
  assert.deepEqual(cleared.library.comments, source.library.comments);
  assert.equal(source.projects.length, 3);
});

test('invalid scripts, damaged orders, forged activations and cross-scope documents are rejected', () => {
  const docs = projectBuilder(sample());
  for (const extra of [
    { 'builder.meta': { version: 2 } }, { 'journal.meta': { version: 1 } },
    { 'builder.order.projects': { ids: ['a', 'b'] } },
    { 'builder.installations.library-pub': { ...docs['builder.installations.library-pub'], source: 'RATIO * 2' } },
    { 'builder.apps.a': { ...docs['builder.apps.a'], source: 'forged' } },
    { 'builder.projects.a': { ...docs['builder.projects.a'], token: 'private' } },
    { 'builder.links.my-page': { ...docs['builder.links.my-page'], token: 'private' } },
    { 'builder.chart': { ...docs['builder.chart'], token: 'private' } },
  ]) {
    assert.throws(() => hydrateBuilder(fresh(), { ...docs, ...extra }));
    assert.throws(() => validateBuilder({ ...docs, ...extra }));
  }
});

test('dashboard dependencies and legacy names cannot be silently replaced', () => {
  const docs = projectBuilder(sample());
  const local = fresh();
  local.state.looseDashboards[0].marketData!.customWatchMetrics = { RATIO: 'PRICE' };
  assert.throws(() => hydrateBuilder(local, docs), MissingBuilderOwnerError);
  const blank = fresh();
  blank.state.looseDashboards = [];
  assert.throws(() => hydrateBuilder(blank, docs), MissingBuilderOwnerError);
});

test('restoring legacy text keeps it inactive, and new executable versions require validation', async () => {
  const input = fresh();
  input.state.catalogApps = [{ kind: 'custom:legacy', name: 'Legacy', section: 'TOOLS', source: 'plain text' }];
  const restored = hydrateBuilder(fresh(), projectBuilder(input));
  assert.equal(restored.state.catalogApps![0].engine, undefined);
  await validateBuilderActivation(fresh(), restored);
  const incoming = sample();
  await validateBuilderActivation(incoming, incoming);
  await assert.rejects(validateBuilderActivation(fresh(), incoming));
});

test('unchanged scripts retain editor baselines and local-only metadata across incoming updates', () => {
  const input = sample();
  const { type, name, section, source, id } = input.projects[0];
  input.projects[0] = { source, section, name, id, type, pinned: true, baseline: 'Local editor' };
  const before = JSON.stringify(input.projects[0]);
  const docs = projectBuilder(input);
  assert.ok(!stableJson(docs).includes('Local editor'));
  docs['builder.projects.c'].source = 'PRICE / 10';
  const hydrated = hydrateBuilder(input, docs);
  assert.equal(JSON.stringify(hydrated.projects[0]), before);
  assert.equal(hydrated.state.looseDashboards[0].marketData!.customWatchMetrics!.RATIO, 'PRICE / 10');
});

test('incomplete or recursive metric bindings cannot replace saved formulas', () => {
  const docs = projectBuilder(sample());
  docs['builder.projects.c'].source = 'RATIO + 1';
  assert.throws(() => hydrateBuilder(fresh(), docs));
});

test('a remote metric never borrows a local formula by name', () => {
  const origin = sample();
  const docs = projectBuilder(origin);
  const expression = 'LEGACY * 2';
  origin.projects[2].source = expression;
  for (const data of [origin.state.looseDashboards[0].marketData!, origin.state.looseDashboards[0].panels![2].watchlist!]) {
    Object.assign(data.customWatchMetrics!, { LEGACY: 'PRICE * 3', RATIO: expression });
  }
  assert.throws(() => projectBuilder(origin), /LEGACY/);
  const local = fresh().state;
  local.activeDashboardId = 'my-page';
  local.looseDashboards[0].marketData!.customWatchMetrics = { LEGACY: 'PRICE * 3' };
  assert.throws(() => prepareProjectChange(local, undefined, origin.projects[2]), /LEGACY/);
  docs['builder.projects.c'].source = expression;
  assert.throws(() => validateBuilder(docs), /LEGACY/);
  const destination = fresh();
  assert.throws(() => hydrateBuilder(destination, docs), /LEGACY/);
  destination.state.looseDashboards[0].marketData!.customWatchMetrics = { LEGACY: 'PRICE * 8' };
  assert.throws(() => hydrateBuilder(destination, docs), /LEGACY/);
  const good = sample();
  good.state.looseDashboards[0].marketData!.watchMetrics = { AAPL: { PRICE: 10 } };
  good.projects[2].source = 'DOUBLE_FIELD * 2';
  for (const data of [good.state.looseDashboards[0].marketData!, good.state.looseDashboards[0].panels![2].watchlist!])
    data.customWatchMetrics!.RATIO = good.projects[2].source;
  const linked = projectBuilder(good);
  validateBuilder(linked);
  assert.deepEqual(projectBuilder(hydrateBuilder(fresh(), linked)), linked);
});

test('private Save checks installed script aliases inside the same lock', () => {
  const library = emptyLibrary();
  const indicator = { ...sample().projects[1], name: 'Alpha' };
  library.installations.push({ ...indicator, id: 'library-pub', publicationId: 'pub', version: '1.0.0' });
  accountLocal.setItem(libraryKey, serializeLibrary(library));
  try {
    assert.throws(() => prepareProjectChange(initialWorkspace(), undefined, { ...indicator, name: 'alpha' },
      undefined, { type: 'Indicator', source: indicator.source }), /library installation/);
  } finally { accountLocal.removeItem(libraryKey); }
});
