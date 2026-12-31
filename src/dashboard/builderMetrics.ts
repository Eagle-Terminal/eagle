import type { Project } from '../builder/scripts.ts';
import { metricIdFromFormula } from '../metrics/formulaKey.ts';
import { panelFields } from '../metrics/metricSections.ts';
import { allDashboards, workspaceReducer, type LocatedDashboard, type Workspace } from '../workspace.ts';
import { baseWatchMetrics, validWatchMetricName, type MarketData, type WatchColumn, type WatchlistState, type WatchScreen } from './marketData.ts';
import { compileWatchFormula, MAX_WATCH_DEPTH, MAX_WATCH_FORMULA_LENGTH, rewriteWatchField, watchFieldNames } from './watchFormula.ts';
import { isPriceField } from './watchPriceFields.ts';

// Legacy snapshots can still have local bindings. A live workspace has one
// set of formulas and references, even when many panels use the same list.
function* metricTargets(dashboards: LocatedDashboard[]) {
  for (const dashboard of dashboards) {
    yield { dashboard, data: dashboard.marketData, watchlistPanelId: undefined };
    for (const panel of dashboard.panels ?? []) {
      if (panel.kind === 'watchlist' && panel.watchlist)
        yield { dashboard, data: panel.watchlist, watchlistPanelId: panel.id };
    }
  }
}

function matchesMetric(data: WatchlistState | undefined, item: Project) {
  const name = item.name.toUpperCase();
  return data?.customWatchMetricOwners?.[name] === item.id &&
    data.customWatchMetrics?.[name] === item.source.trim();
}

export function ownsMetric(dashboard: LocatedDashboard, item: Project) {
  for (const { data } of metricTargets([dashboard])) if (matchesMetric(data, item)) return true;
  return false;
}

function assertFormula(source: string) {
  if (source.trim().length > MAX_WATCH_FORMULA_LENGTH || !compileWatchFormula(source)) {
    throw new Error('Use a valid formula with up to 240 characters, such as PRICE / MA200.');
  }
}

export function validBuilderMetricName(name: string) {
  return validWatchMetricName(name) && !['RETURN', 'VALUE'].includes(name) &&
    !metricIdFromFormula(name) && !isPriceField(name);
}

export function builtInField(name: string) {
  return isPriceField(name) || baseWatchMetrics.some(key => key === name) || panelFields.has(name);
}

export function assertPublicationMetric(source: string) {
  assertFormula(source);
  for (const name of watchFieldNames(source)) {
    if (!builtInField(name)) throw new Error('Public metrics must use built-in fields. Replace ' + name + ' with its formula.');
  }
}

// Traverse typed references separately from formulas. Only metric: fields refer
// to scripts. An indicator, company, watchlist or arbitrary label may share a name.
function changeReferences(data: MarketData, from: string, to?: string): MarketData {
  function name() {
    if (!to) throw new Error(from + ' is used by a Screener, watchlist column or template. Remove the reference first.');
    return to;
  }
  function formula(source?: string) {
    if (!source || !watchFieldNames(source).has(from)) return source;
    const updated = rewriteWatchField(source, from, name());
    if (updated.length > MAX_WATCH_FORMULA_LENGTH) throw new Error('The renamed field makes a saved formula longer than 240 characters.');
    return updated;
  }
  function screen(value: WatchScreen): WatchScreen {
    if (!value.rules) return { ...value, condition: formula(value.condition)! };
    return { ...value, rules: value.rules.map(rule => {
      if (!rule.field) return { ...rule, value: formula(rule.value)! };
      return { ...rule, field: rule.field === 'metric:' + from ? `metric:${name()}` as const : rule.field,
        value: rule.mode === 'metric' ? (rule.value === 'metric:' + from ? 'metric:' + name() : rule.value)
          : rule.mode === 'value' ? rule.value : formula(rule.value)! };
    }) };
  }
  function column(value: WatchColumn): WatchColumn {
    if (!value.formula && !value.booleanFormula) return value;
    return { ...value, formula: formula(value.formula), booleanFormula: formula(value.booleanFormula),
      label: value.formula?.trim().toUpperCase() === from && value.label?.toUpperCase() === from ? name() : value.label };
  }
  return { ...data,
    lists: data.lists.map(list => ({ ...list, columns: list.columns?.map(column), screen: list.screen && screen(list.screen) })),
    folders: data.folders.map(folder => folder.screen ? { ...folder, screen: screen(folder.screen) } : folder),
    columnTemplates: data.columnTemplates?.map(template => ({ ...template, columns: template.columns.map(column) })),
  };
}

export function prepareMetricChange(state: Workspace, previous: Project | undefined, item: Project, deleting: boolean, rest: Project[]) {
  const active = state.activeDashboardId;
  const from = previous?.name.toUpperCase();
  const field = item.name.toUpperCase();
  const rename = from && from !== field;
  if (!deleting) {
    if (!allDashboards(state).some(dashboard => dashboard.id === active)) throw new Error('Open Builder from a dashboard to save a metric.');
    if (!validBuilderMetricName(field)) {
      throw new Error('Use a unique field name, such as PRICE_RATIO, with up to 32 characters.');
    }
    assertFormula(item.source);
  }

  // Resolve by field name only in formulas, by project ID everywhere else.
  // Compute one mutation for the current workspace and all compatible undo records.
  const rewritten = new Map<string, Project>();
  const targets = [...metricTargets(allDashboards(state))];
  const projects = rest.map(project => {
    if (!from || !rename && !deleting || project.type !== 'Metric' || project.id === item.id ||
        !watchFieldNames(project.source).has(from)) return project;
    // Field names are local to a dashboard. A private script can use a namesake
    // of an installed field elsewhere. Keep the guard for unresolved references.
    const uses = targets.filter(({ data }) => matchesMetric(data, project));
    if (uses.length && uses.every(({ data }) =>
      Object.hasOwn(data?.customWatchMetrics ?? {}, from) &&
      data?.customWatchMetricOwners?.[from] !== item.id)) return project;
    if (deleting) throw new Error(from + ' is used by ' + project.name + '. Update that formula before deleting it.');
    const source = rewriteWatchField(project.source, from, field);
    assertFormula(source);
    rewritten.set(project.id, project);
    return { ...project, source };
  });
  const scripts = new Map(projects.filter(p => p.type === 'Metric').map(p => [p.name.toUpperCase(), p]));

  function reconcile(snapshot: Workspace) {
    const dashboards = allDashboards(snapshot);
    const targets = snapshot.accountMarket
      ? metricTargets([dashboards.find(page => page.id === active) ?? dashboards[0]])
      : metricTargets(dashboards);
    for (const { dashboard, data: current, watchlistPanelId } of targets) {
      const linked = previous && matchesMetric(current, previous);
      const owners = { ...current?.customWatchMetricOwners };
      const formulas = { ...current?.customWatchMetrics };
      const isTarget = !deleting && dashboard.id === active && watchlistPanelId === undefined;
      if (!linked && Object.values(owners).includes(item.id)) throw new Error('This metric has changed in the Screener.');
      const updatedFields = Object.keys(owners).filter(key => rewritten.has(owners[key]));
      if (!linked && !isTarget && !updatedFields.length) continue;

      const conflict = (name: string) => new Error('Another metric already uses this field name (' + name + ') in ' + dashboard.name + '.');
      // Only a same-name save may adopt an unowned legacy formula. A matching
      // expression on a different dashboard is not proof of ownership.
      const legacy = isTarget && previous && !item.id.startsWith('library-') &&
        from === field && !owners[from] && formulas[from] === previous.source.trim();
      if ((linked || legacy) && from) {
        delete formulas[from];
        delete owners[from];
      }
      const updateReferences = linked && from && (rename || deleting);
      if (updateReferences) {
        for (const [name, formula] of Object.entries(formulas)) {
          if (!watchFieldNames(formula).has(from)) continue;
          if (deleting) throw new Error(from + ' is used by ' + name + '. Update that formula before deleting it.');
          if (owners[name] && !updatedFields.includes(name)) throw new Error('A dependent metric has changed in the Screener.');
          if (!owners[name]) {
            formulas[name] = rewriteWatchField(formula, from, field);
            assertFormula(formulas[name]);
          }
        }
      }
      for (const name of updatedFields) {
        const before = rewritten.get(owners[name])!;
        if (!matchesMetric(current, before) || !updateReferences && from && Object.hasOwn(formulas, from)) throw conflict(name);
        formulas[name] = scripts.get(name)!.source.trim();
      }

      if (!deleting) {
        // Install transitive dependencies without replacing an existing local formula.
        const existingFields = new Set(Object.values(dashboard.marketData?.watchMetrics ?? {}).flatMap(Object.keys));
        const activeNames = new Set<string>();
        const depths = new Map<string, number>();
        function install(name: string): number {
          const cached = depths.get(name);
          if (cached !== undefined) return cached;
          const script = scripts.get(name);
          if (script) {
            if (existingFields.has(name) || Object.hasOwn(formulas, name) &&
                (owners[name] !== script.id || formulas[name] !== script.source.trim())) throw conflict(name);
            formulas[name] = script.source.trim();
            owners[name] = script.id;
          }
          if (!Object.hasOwn(formulas, name)) {
            if (builtInField(name)) return 0;
            if (existingFields.has(name)) throw new Error('Field ' + name + ' exists only in this browser. Use a built-in field or save a Builder metric first.');
            throw new Error('Unknown field ' + name + '. Save its metric first or check the field name.');
          }
          if (!owners[name]) throw new Error('Save ' + name + ' as a Builder metric or inline its formula before saving.');
          if (activeNames.has(name)) throw new Error('Circular metric reference involving ' + name + '.');
          if (activeNames.size >= MAX_WATCH_DEPTH) throw new Error('Too many nested metric references.');
          activeNames.add(name);
          const levels = [...watchFieldNames(formulas[name])].map(install);
          activeNames.delete(name);
          const depth = 1 + Math.max(0, ...levels);
          if (depth > MAX_WATCH_DEPTH) throw new Error('Too many nested metric references.');
          depths.set(name, depth);
          return depth;
        }
        install(field);
        for (const name of updatedFields) install(name);
        if (Object.keys(formulas).length > 50) throw new Error('An account supports up to 50 saved metrics.');

        // A deeper base can invalidate existing consumers even when the new
        // formula by itself is valid. Only follow paths through the changed field.
        const consumers = new Map<string, string[]>();
        for (const [name, source] of Object.entries(formulas)) {
          for (const ref of watchFieldNames(source)) {
            const names = consumers.get(ref) ?? [];
            names.push(name);
            consumers.set(ref, names);
          }
        }
        const checked = new Map<string, number>();
        function checkDependents(name: string, depth: number) {
          if (depth > MAX_WATCH_DEPTH) throw new Error('Too many nested metric references.');
          if ((checked.get(name) ?? 0) >= depth) return;
          checked.set(name, depth);
          for (const next of consumers.get(name) ?? []) checkDependents(next, depth + 1);
        }
        checkDependents(field, depths.get(field)!);
      }

      const updated = workspaceReducer(snapshot, {
        type: 'update-market-data', id: dashboard.id, folderId: dashboard.folderId, watchlistPanelId, update: data => ({
          ...(updateReferences ? changeReferences(data, from, deleting ? undefined : field) : data),
          customWatchMetrics: formulas, customWatchMetricOwners: owners,
        }),
      });
      if (updated === snapshot) throw new Error('The dashboard could not save this metric.');
      snapshot = updated;
      if (snapshot.accountMarket) break;
    }
    return snapshot;
  }
  return { state: reconcile(state), value: JSON.stringify(projects), reconcile, rewritten };
}
