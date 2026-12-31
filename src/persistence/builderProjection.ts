import { readProjects, type Project } from '../builder/scripts.ts';
import { emptyLibrary, readLibrary, type LibraryInstallation, type LocalLibrary } from '../builder/library/libraryStore.ts';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY, validChartSettings, type ChartLibrary, type Indicator, type IndicatorDefaults, type TemplateSettings } from '../chart/chartSettings.ts';
import { assertPublicationMetric, builtInField, validBuilderMetricName } from '../dashboard/builderMetrics.ts';
import { MAX_PANEL_SOURCE, type CatalogEntry } from '../dashboard/catalog.ts';
import { DEFAULT_MARKET, type WatchlistState, type MarketData } from '../dashboard/marketData.ts';
import { compileWatchFormula, MAX_WATCH_DEPTH, MAX_WATCH_FORMULA_LENGTH, watchFieldNames } from '../dashboard/watchFormula.ts';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { accountMarket, withAccountMarket } from '../dashboard/accountMarket.ts';
import { allDashboards, initialWorkspace, MAX_NAME_LENGTH, parseWorkspace, type Dashboard, type DashboardPanel, type Workspace } from '../workspace.ts';
import { isWorkspaceKey, stableJson, type WorkspaceDocuments } from './workspaceProtocol.ts';

export type BuilderState = { state: Workspace; projects: Project[]; library: LocalLibrary };
export class MissingBuilderOwnerError extends Error {
  constructor() {
    super('Sync or restore the workspace before restoring these Builder links.');
    this.name = 'MissingBuilderOwnerError';
  }
}

type Files = Map<string, Project>;
type Doc = Record<string, unknown>;
type Placed<T> = { index: number; value: T };
type Links = {
  dashboardId: string;
  panels: Placed<DashboardPanel>[];
  charts: { id: string; indicators: Placed<Indicator>[] }[];
  metrics: string[];
  lists: { id: string; metrics: string[] }[];
};
type ChartLinks = {
  favorites: Placed<string>[];
  groups?: Record<string, string>;
  slots: Record<string, number>;
  defaults: Record<string, IndicatorDefaults>;
  templates: { id: string; indicators: Placed<Indicator>[] }[];
};

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid Builder documents.');
}

function owner(condition: unknown): asserts condition {
  if (!condition) throw new MissingBuilderOwnerError();
}

function key(group: string, id: string) {
  check(typeof id === 'string' && id.trim() && !['__proto__', 'constructor', 'prototype'].includes(id));
  const prefix = 'builder.' + group + '.';
  const raw = prefix + id.replace(/[^A-Za-z0-9.:-]/g, c => '_' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  if (raw.length <= 200) return raw;
  // Only an index. Every document and order must agree on the exact ID.
  let hash = 0;
  for (let n = 0; n < id.length; n++) hash = (Math.imul(hash, 31) + id.charCodeAt(n)) >>> 0;
  return prefix + '__' + hash.toString(36);
}

function script({ id, type, name, section, source }: Project): Project {
  check(typeof id === 'string' && id.length <= 256 && typeof name === 'string' && name.trim() && name.length <= MAX_NAME_LENGTH);
  check(typeof source === 'string' && source.length <= MAX_PANEL_SOURCE);
  if (type === 'Metric') {
    check(validBuilderMetricName(name.toUpperCase()) && source.trim().length <= MAX_WATCH_FORMULA_LENGTH && compileWatchFormula(source));
  }
  return { id, type, name, section, source };
}

function filesFor(projects: Project[], installations: LibraryInstallation[]): Files {
  readProjects(JSON.stringify(projects));
  readLibrary(JSON.stringify({ ...emptyLibrary(), installations }));
  const files: Files = new Map();
  const names = new Set<string>();
  for (const item of [...projects, ...installations]) {
    const name = item.type + ':' + item.name.trim().toUpperCase();
    if (names.has(name)) {
      const error = new Error('Two scripts share a name. Rename the private script before syncing.');
      error.name = 'DuplicateBuilderName';
      throw error;
    }
    check(!files.has(item.id));
    names.add(name);
    files.set(item.id, item);
  }
  for (const item of installations) if (item.type === 'Metric') assertPublicationMetric(item.source);
  return files;
}

function placed<T>(items: T[], match: (value: T) => boolean, copy: (value: T) => T): Placed<T>[] {
  return items.flatMap((item, index) => match(item) ? [{ index, value: copy(item) }] : []);
}

function insert<T>(items: T[], match: (value: T) => boolean, incoming: Placed<T>[]) {
  const result = items.filter(item => !match(item));
  let previous = -1;
  for (const { index, value } of incoming) {
    check(Number.isSafeInteger(index) && index > previous && match(value));
    owner(index <= result.length);
    result.splice(index, 0, value);
    previous = index;
  }
  return result;
}

const panelKind = (item: DashboardPanel) => item.kind.startsWith('custom:');
const study = (item: Indicator) => item.kind === 'builder';
const favorite = (key: string) => key.startsWith('indicator:builder:');
const studyId = (key: string) => key.slice('indicator:builder:'.length);

function panel(item: DashboardPanel): DashboardPanel {
  const { id, kind, x, y, w, h, wing, size, large, color } = item;
  return { id, kind, x, y, w, h, wing: wing && { of: wing.of, side: wing.side, at: wing.at }, size, large, color };
}

// Select only the settings of the Builder indicator. Its executable source
// exists once, in the associated saved project or installation.
function settings(item: IndicatorDefaults, files: Files): IndicatorDefaults {
  const { period, color, width, behindPrice, colorByBar, abovePrice, paneRatio, builder, outputs, visibleOn, visibility } = item;
  check(builder && files.get(builder.id)?.type === 'Indicator');
  const { id, name, inputs, overrideColor, overrideWidth } = builder;
  const { legendValues, dataBox, hideInputs, lineStyle, precision, axisBadges } = outputs ?? {};
  return { period, color, width, behindPrice, colorByBar, abovePrice, paneRatio, visibleOn,
    builder: { id, name, inputs, overrideColor, overrideWidth },
    outputs: outputs && { legendValues, dataBox, hideInputs, lineStyle, precision, axisBadges },
    visibility: visibility && Object.fromEntries(Object.entries(visibility).map(([unit, { on, from, to }]) =>
      [unit, { on, from, to }])) as Indicator['visibility'] };
}

function studies(value: TemplateSettings, files: Files) {
  return placed(value.indicators, study, item => ({ id: item.id, kind: item.kind, ...settings(item, files) }));
}

// Legacy formulas without a matching owner belong to this browser only.
// Never infer that a same-name field belongs to a downloaded script.
function checkMetricBindings(ids: string[], files: Files, data?: WatchlistState & Pick<MarketData, 'watchMetrics'>) {
  const bound = new Map<string, Project>();
  const localFields = new Set(Object.values(data?.watchMetrics ?? {}).flatMap(Object.keys));
  for (const id of ids) {
    const file = files.get(id);
    check(file?.type === 'Metric');
    bound.set(file.name.toUpperCase(), file);
  }
  // Every referenced custom field must travel in this exact set of ID-based
  // bindings. Never resolve a downloaded expression against local names.
  for (const [field, file] of bound) {
    for (const name of [field, ...watchFieldNames(file.source)]) {
      if (bound.has(name) ? localFields.has(name) :
          !builtInField(name) || Object.hasOwn(data?.customWatchMetrics ?? {}, name)) {
        const error = new Error('Save ' + name + ' as a Builder metric or inline its formula before syncing.');
        error.name = 'MetricDependencyError';
        throw error;
      }
    }
  }
}

function metricIds(data: WatchlistState | undefined, files: Files) {
  const ids = Object.entries(data?.customWatchMetricOwners ?? {}).flatMap(([name, id]) => {
    const file = files.get(id);
    return file?.type === 'Metric' && file.name.toUpperCase() === name &&
      data?.customWatchMetrics?.[name] === file.source.trim() ? [id] : [];
  }).sort();
  if (ids.length) checkMetricBindings(ids, files, data);
  return ids;
}

function links(page: Dashboard, files: Files, installed: Set<string>, shared: boolean): Links | undefined {
  const items = page.panels ?? [];
  const panels = placed(items, panelKind, panel);
  for (const { value } of panels) check(installed.has(value.kind));
  const charts: Links['charts'] = [], lists: Links['lists'] = [];
  for (const item of items) {
    const indicators = item.chartSettings && studies(item.chartSettings, files);
    if (indicators?.length) charts.push({ id: item.id, indicators });
    const metrics = shared ? [] : metricIds(item.watchlist, files);
    if (metrics.length) lists.push({ id: item.id, metrics });
  }
  const metrics = shared ? [] : metricIds(page.marketData, files);
  if (panels.length || charts.length || lists.length || metrics.length)
    return { dashboardId: page.id, panels, charts, lists, metrics };
}

function chartLinks(value: ChartLibrary, files: Files): ChartLinks | undefined {
  const favorites = placed(value.favorites, favorite, item => item);
  const slots = Object.fromEntries(Object.entries(value.favoriteSlots ?? {}).filter(([key]) => favorite(key)));
  for (const { value: key } of favorites) check(files.get(studyId(key))?.type === 'Indicator');
  const defaults = Object.fromEntries(Object.entries(value.builderDefaults ?? {}).map(([id, item]) => [id, settings(item, files)]));
  const templates = value.templates.flatMap(item => {
    const indicators = studies(item.settings, files);
    return indicators.length ? [{ id: item.id, indicators }] : [];
  });
  const groups = Object.fromEntries((value.favoriteGroups ?? []).flatMap(group =>
    group.members.filter(favorite).map(key => [key, group.id])));
  if (favorites.length || templates.length || Object.keys(defaults).length)
    return { favorites, slots, defaults, templates, ...(Object.keys(groups).length ? { groups } : {}) };
}

export function projectBuilder({ state, projects, library }: BuilderState): WorkspaceDocuments {
  const docs: WorkspaceDocuments = { 'builder.meta': { version: 1 } };
  const files = filesFor(projects, library.installations);
  function put(group: string, id: string, value: Doc) {
    const name = key(group, id);
    check(isWorkspaceKey(name) && !Object.hasOwn(docs, name));
    docs[name] = value;
  }
  function order(group: string, ids: string[]) {
    if (ids.length) put('order', group, { ids });
  }
  order('projects', projects.map(item => item.id));
  for (const file of projects) put('projects', file.id, script(file));
  order('installations', library.installations.map(item => item.id));
  for (const item of library.installations) {
    put('installations', item.id, { ...script(item), publicationId: item.publicationId, version: item.version });
  }
  const installed = new Set<string>();
  const apps = state.catalogApps ?? [];
  order('apps', apps.map(app => app.kind.slice(7)));
  for (const { kind, name, section, source, engine } of apps) {
    const id = kind.slice(7);
    check(kind === 'custom:' + id);
    if (engine) {
      const file = files.get(id);
      check(engine === 'jsx' && file?.type === 'Panel' && file.name === name && file.source === source && source.trim());
    }
    installed.add(kind);
    put('apps', id, engine ? { kind, section, engine } : { kind, name, section, source });
  }
  if (state.catalogPreferences) {
    const { closed, favorites, sections, order } = state.catalogPreferences;
    docs['builder.preferences'] = { closed, favorites, sections, order };
  }
  if (state.accountMarket) {
    const ids = metricIds(state.accountMarket, files);
    if (ids.length) docs['builder.metrics'] = { ids };
  }
  for (const page of allDashboards(state)) {
    const value = links(page, files, installed, !!state.accountMarket);
    if (value) put('links', page.id, value);
  }
  const chart = state.chartLibrary && chartLinks(state.chartLibrary, files);
  if (chart) docs['builder.chart'] = chart;
  // Omit optional undefined fields and isolate the result from future edits.
  return JSON.parse(JSON.stringify(docs));
}

// Decode collections by order, not by JSONB key order. Never coerce an
// incomplete index or a malformed file into an empty collection.
function decode(docs: WorkspaceDocuments) {
  function collection<T extends Doc>(group: string) {
    const ids = docs['builder.order.' + group]?.ids ?? [];
    check(Array.isArray(ids) && new Set(ids).size === ids.length);
    return ids.map(id => {
      const file = docs[key(group, id)];
      check(file && (group === 'apps' ? file.kind === 'custom:' + id : file.id === id));
      return file as T;
    });
  }
  const projects = collection<Project>('projects').map(script);
  const installations = collection<LibraryInstallation>('installations').map(item =>
    ({ ...script(item), publicationId: item.publicationId, version: item.version }));
  const files = filesFor(projects, installations);
  const apps = collection<CatalogEntry>('apps').map(({ kind, section, engine, name, source }): CatalogEntry => {
    if (!engine) return { kind, section, name, source };
    const file = files.get(kind.slice(7));
    check(engine === 'jsx' && file?.type === 'Panel');
    return { kind, section, engine, name: file.name, source: file.source };
  });
  const preferences = docs['builder.preferences'] as Workspace['catalogPreferences'];
  const pages = new Map<string, Links>();
  const chart = docs['builder.chart'] as ChartLinks | undefined;
  for (const [name, doc] of Object.entries(docs)) {
    if (!name.startsWith('builder.links.')) continue;
    const value = doc as Links;
    check(name === key('links', value.dashboardId) && Array.isArray(value.panels) &&
      Array.isArray(value.charts) && Array.isArray(value.lists) && Array.isArray(value.metrics));
    pages.set(value.dashboardId, value);
  }
  const accountIds = docs['builder.metrics']?.ids as string[] | undefined;
  if (accountIds !== undefined) {
    check(Array.isArray(accountIds) && accountIds.length > 0 &&
      [...pages.values()].every(page => !page.metrics.length && !page.lists.length));
  }
  return { projects, installations, files, apps, preferences, pages, chart, accountIds };
}

export function assertBuilderOwners(state: Workspace, docs: WorkspaceDocuments) {
  requireOwners(state, decode(docs));
}

function requireOwners(state: Workspace, { pages, chart }: ReturnType<typeof decode>) {
  const dashboards = new Map(allDashboards(state).map(page => [page.id, page]));
  for (const [id, page] of pages) {
    const dashboard = dashboards.get(id);
    owner(dashboard);
    const panels = new Map(dashboard.panels?.map(item => [item.id, item]));
    for (const item of page.charts) owner(panels.get(item.id)?.chartSettings);
    for (const item of page.lists) owner(panels.get(item.id)?.watchlist);
    for (const { value } of page.panels) if (value.wing) owner(panels.get(value.wing.of)?.kind === 'chart');
  }
  for (const item of chart?.templates ?? []) owner(state.chartLibrary?.templates.some(template => template.id === item.id));
}

function restoreMetrics<T extends WatchlistState>(data: T, ids: string[], old: Files, files: Files): T {
  const replacing = new Set(metricIds(data, old));
  if (!ids.length && !replacing.size) return data;
  const formulas = { ...data.customWatchMetrics };
  const owners = { ...data.customWatchMetricOwners };
  for (const [name, id] of Object.entries(owners)) {
    if (replacing.has(id) && old.get(id)?.name.toUpperCase() === name) {
      delete owners[name];
      delete formulas[name];
    }
  }
  for (const id of ids) {
    const file = files.get(id);
    check(file?.type === 'Metric');
    const name = file.name.toUpperCase();
    // A name collision must not cause a legacy formula to be adopted.
    owner(!Object.hasOwn(formulas, name));
    owners[name] = file.id;
    formulas[name] = file.source.trim();
  }
  const seen = new Set<string>();
  const depths = new Map<string, number>();
  function depth(name: string): number {
    if (!Object.hasOwn(formulas, name)) return 0;
    const known = depths.get(name);
    if (known !== undefined) return known;
    check(!seen.has(name) && seen.size < MAX_WATCH_DEPTH);
    seen.add(name);
    const result = 1 + Math.max(0, ...[...watchFieldNames(formulas[name])].map(depth));
    check(result <= MAX_WATCH_DEPTH);
    seen.delete(name);
    depths.set(name, result);
    return result;
  }
  for (const name of Object.keys(formulas)) depth(name);
  return { ...data, customWatchMetrics: formulas, customWatchMetricOwners: owners };
}

function restoreStudies<T extends TemplateSettings>(input: T, additions: Placed<Indicator>[] = []): T {
  if (!additions.length && !input.indicators.some(study)) return input;
  const indicators = insert(input.indicators, study, additions);
  check(new Set(indicators.map(item => item.id)).size === indicators.length);
  return { ...input, indicators };
}

function restorePage(page: Dashboard, value: Links | undefined, old: Files, files: Files): Dashboard {
  const result = { ...page };
  if (page.marketData || value?.metrics.length) {
    result.marketData = restoreMetrics(page.marketData ?? DEFAULT_MARKET, value?.metrics ?? [], old, files);
  }
  if (page.panels || value?.panels.length) {
    const studies = new Map(value?.charts.map(item => [item.id, item.indicators]));
    const lists = new Map(value?.lists.map(item => [item.id, item.metrics]));
    result.panels = insert(page.panels ?? [], panelKind, value?.panels ?? []).map(item => {
      if (item.chartSettings) return { ...item, chartSettings: restoreStudies(item.chartSettings, studies.get(item.id)) };
      if (item.watchlist) return { ...item, watchlist: restoreMetrics(item.watchlist, lists.get(item.id) ?? [], old, files) };
      return item;
    });
  }
  return result;
}

function restoreChart(local: ChartLibrary, chart?: ChartLinks): ChartLibrary {
  const favorites = insert(local.favorites, favorite, chart?.favorites ?? []);
  const templates = new Map(chart?.templates.map(t => [t.id, t.indicators]));
  const result: ChartLibrary = { ...local, favorites,
    templates: local.templates.map(item => ({ ...item, settings: restoreStudies(item.settings, templates.get(item.id)) })) };
  if (local.favoriteSlots || chart && Object.keys(chart.slots).length) {
    result.favoriteSlots = Object.fromEntries(favorites.map((id, i) => [id, favorite(id) ?
      chart?.slots[id] ?? i : local.favoriteSlots?.[id] ?? i]));
    owner(new Set(Object.values(result.favoriteSlots)).size === favorites.length);
  }
  if (local.favoriteGroups) {
    result.favoriteGroups = local.favoriteGroups.map(group => {
      const members = group.members.filter(key => !favorite(key));
      for (const key of favorites) {
        if (chart?.groups?.[key] === group.id) members.push(key);
      }
      return { ...group, members };
    });
  }
  delete result.builderDefaults;
  if (chart && Object.keys(chart.defaults).length) result.builderDefaults = chart.defaults;
  return result;
}

export function recoverBuilderFiles(local: BuilderState, docs: WorkspaceDocuments, projectsLost: boolean, libraryLost: boolean) {
  if (!projectsLost && !libraryLost) return;
  const confirmed = decode(docs);
  return { ...local, projects: projectsLost ? confirmed.projects : local.projects,
    library: libraryLost ? { ...local.library, installations: confirmed.installations } : local.library };
}

export function hydrateBuilder(local: BuilderState, docs: WorkspaceDocuments): BuilderState {
  const old = filesFor(local.projects, local.library.installations);
  const parsed = decode(docs);
  const { projects, installations, files, apps, preferences, pages, chart } = parsed;
  requireOwners(local.state, parsed);
  let state = { ...local.state };
  if (apps.length) state.catalogApps = apps;
  else delete state.catalogApps;
  if (preferences) state.catalogPreferences = preferences;
  else delete state.catalogPreferences;
  const update = (item: Dashboard) => restorePage(item, pages.get(item.id), old, files);
  state.looseDashboards = state.looseDashboards.map(update);
  state.folders = state.folders.map(folder => ({ ...folder, dashboards: folder.dashboards.map(update) }));
  if (state.chartLibrary || chart) state.chartLibrary = restoreChart(state.chartLibrary ?? DEFAULT_CHART_LIBRARY, chart);
  const legacyIds = [...pages.values()].flatMap(page => [...page.metrics, ...page.lists.flatMap(list => list.metrics)]);
  const ids = parsed.accountIds ?? [...new Set(legacyIds)].sort();
  if (state.accountMarket || parsed.accountIds) {
    const data = state.accountMarket ?? allDashboards(local.state).find(page => page.marketData)?.marketData ?? DEFAULT_MARKET;
    const updated = restoreMetrics(data, ids, old, files);
    state = withAccountMarket(state, accountMarket(updated));
  }
  const restored = parseWorkspace(serializeWorkspace(state));
  check(restored);
  // Save performs a byte-order comparison with the open editor's baseline.
  // Preserve unchanged records, including local-only metadata and key order.
  const previous = new Map(local.projects.map(item => [item.id, item]));
  const result = { state: restored, projects: projects.map(item => {
    const saved = previous.get(item.id);
    return saved && stableJson(script(saved)) === stableJson(item) ? saved : item;
  }), library: { ...local.library, installations } };
  const projected = projectBuilder(result);
  if (legacyIds.length && !parsed.accountIds) {
    // Older Builder documents stored the same metric links on individual panels.
    // Validate the legacy links before comparing the upgraded account binding.
    validateBuilder(docs);
    check(stableJson(projected['builder.metrics']) === stableJson({ ids }));
    for (const [id, page] of pages) {
      const keyName = key('links', id);
      if (page.panels.length || page.charts.length) projected[keyName] = { ...projected[keyName], lists: page.lists, metrics: page.metrics };
      else projected[keyName] = docs[keyName];
    }
    delete projected['builder.metrics'];
  }
  check(stableJson(projected) === stableJson(docs));
  return result;
}

// A pending write can outlive a dashboard that the user later removed.
// Validate it without requiring that dashboard to exist on this browser.
export function validateBuilder(docs: WorkspaceDocuments) {
  const { projects, installations, apps, preferences, pages, chart, files, accountIds } = decode(docs);
  const state = initialWorkspace();
  state.catalogApps = apps;
  state.catalogPreferences = preferences;
  check(parseWorkspace(serializeWorkspace(state)));
  const expected = projectBuilder({ state, projects, library: { ...emptyLibrary(), installations } });
  const installed = new Set(apps.map(item => item.kind));
  function placements<T>(list: Placed<T>[], clean: (item: T) => T) {
    let previous = -1;
    return list.map(({ index, value }) => {
      check(Number.isSafeInteger(index) && index > previous);
      previous = index;
      return { index, value: clean(value) };
    });
  }
  function indicators({ id, indicators }: { id: string; indicators: Placed<Indicator>[] }) {
    check(typeof id === 'string' && id && indicators.length);
    check(validChartSettings({ ...DEFAULT_CHART, indicators: indicators.map(item => item.value) }));
    return { id, indicators: placements<Indicator>(indicators, item => ({ id: item.id, kind: 'builder', ...settings(item, files) })) };
  }
  function metrics(ids: string[]) {
    check(Array.isArray(ids) && ids.length <= 50 && new Set(ids).size === ids.length);
    checkMetricBindings(ids, files);
    return [...ids].sort();
  }
  if (accountIds) expected['builder.metrics'] = { ids: metrics(accountIds) };
  for (const [id, page] of pages) {
    const panels = placements(page.panels, item => {
      check(installed.has(item.kind));
      return panel(item);
    });
    const lists = page.lists.map(item => {
      check(typeof item.id === 'string' && item.id && item.metrics.length);
      return { id: item.id, metrics: metrics(item.metrics) };
    });
    check(panels.length || lists.length || page.charts.length || page.metrics.length);
    expected[key('links', id)] = { dashboardId: id, panels, lists, metrics: metrics(page.metrics), charts: page.charts.map(indicators) };
  }
  if (chart) {
    const favorites = placements(chart.favorites, value => {
      check(favorite(value) && files.get(studyId(value))?.type === 'Indicator');
      return value;
    });
    const defaults = Object.fromEntries(Object.entries(chart.defaults).map(([id, item]) => {
      check(item.builder?.id === id && validChartSettings({ ...DEFAULT_CHART, indicators: [{ ...item, id, kind: 'builder' }] }));
      return [id, settings(item, files)];
    }));
    for (const [id, slot] of Object.entries(chart.slots)) {
      check(favorites.some(item => item.value === id) && Number.isSafeInteger(slot) && slot >= 0);
    }
    for (const [id, group] of Object.entries(chart.groups ?? {})) {
      check(favorites.some(item => item.value === id) && typeof group === 'string' && group.startsWith('group:'));
    }
    expected['builder.chart'] = { favorites, slots: chart.slots, defaults, templates: chart.templates.map(indicators),
      ...(chart.groups ? { groups: chart.groups } : {}) };
  }
  check(stableJson(expected) === stableJson(docs));
}

// Structural checks never run user code. Before committing downloaded changes,
// use the same validation (including the disposable worker) as Save and Install.
export async function validateBuilderActivation(local: BuilderState, next: BuilderState) {
  const old = filesFor(local.projects, local.library.installations);
  const active = new Set(local.state.catalogApps?.filter(item => item.engine === 'jsx').map(item => item.kind.slice(7)));
  const enabled = new Set(next.state.catalogApps?.filter(item => item.engine === 'jsx').map(item => item.kind.slice(7)));
  for (const file of [...next.projects, ...next.library.installations]) {
    const previous = old.get(file.id);
    if (file.type === 'Panel' && !enabled.has(file.id)) continue;
    if (previous?.type === file.type && previous.source === file.source && (file.type !== 'Panel' || active.has(file.id))) continue;
    const { validateSave } = await import('../builder/validateSave.ts');
    await validateSave(file);
  }
}
