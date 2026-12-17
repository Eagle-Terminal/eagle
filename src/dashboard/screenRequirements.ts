import { bubbleSources, defaultBubbleSource } from './bubbleChart.ts';
import { heatMapView } from './heatMap.ts';
import { defaultPerformanceView } from './performanceChart.ts';
import { defaultGrotection } from './grotection.ts';
import { metricIdFromFormula } from '../metrics/formulaKey.ts';
import type { MarketData, WatchSource } from './marketData.ts';
import { UNIVERSE_WATCHLIST_ID, watchSourceItem, watchSourceKey, watchSymbolsFor } from './marketData.ts';
import type { DashboardPanel } from '../workspace.ts';

function collectFormula(formula: string | undefined, data: MarketData, result: Set<string>, active = new Set<string>()) {
  for (const token of formula?.toUpperCase().match(/[A-Z_][A-Z_\d]*/g) ?? []) {
    if (active.has(token) || active.size >= 20) continue;
    if (Object.hasOwn(data.customWatchMetrics ?? {}, token)) {
      active.add(token); collectFormula(data.customWatchMetrics?.[token], data, result, active); active.delete(token);
    } else {
      const id = metricIdFromFormula(token);
      if (id) result.add(id);
    }
  }
}
export function screenMetricIds(data: MarketData, source: WatchSource | undefined, ids = new Set<string>()) {
  const visited = new Set<string>();
  while (source) {
    const key = watchSourceKey(source);
    if (visited.has(key)) break;
    visited.add(key);
    const screen = watchSourceItem(data, source)?.screen;
    collectFormula(screen?.condition, data, ids);
    for (const rule of screen?.rules ?? []) {
      if (rule.field?.startsWith('metric:')) collectFormula(rule.field.slice(7), data, ids);
      if (rule.mode !== 'value') collectFormula(rule.value, data, ids);
    }
    source = screen?.source;
  }
  return ids;
}

export function screenRequirements(data: MarketData, panels: readonly DashboardPanel[], today: string) {
  const metricIds = new Set<string>(), metricSymbols = new Set<string>();
  const sources: { source: WatchSource; columns: boolean }[] = [];
  if (panels.some(panel => panel.kind === 'watchlist') && !(data.watchDate && data.watchDate < today)) {
    const list = data.lists.find(item => item.id === data.listId) ?? data.lists.find(item => item.id === UNIVERSE_WATCHLIST_ID) ?? data.lists[0];
    const source = data.screener ?? (list && { kind: 'list' as const, id: list.id });
    if (source) sources.push({ source, columns: true });
  }
  const charts = bubbleSources(data, true);
  for (const panel of panels) {
    if (panel.kind === 'reports') {
      for (const source of panel.reportSources ?? []) sources.push({ source, columns: false });
    } else if (panel.kind === 'theme-tracker') {
      for (const id of data.themeWatchlists ?? [UNIVERSE_WATCHLIST_ID]) sources.push({ source: { id, kind: 'list' }, columns: false });
    } else if (panel.kind === 'grotection') {
      const source = (panel.grotection ?? defaultGrotection).source;
      if (source.kind === 'list') sources.push({ source: { id: source.id, kind: 'list' }, columns: false });
    } else if (panel.kind === 'heat-map') {
      const source = heatMapView(data, panel.heatMap, true).source;
      if (source && source.kind !== 'overview') sources.push({ source, columns: false });
    } else if (panel.kind === 'bubble-chart' || panel.kind === 'performance-chart') {
      const key = panel.kind === 'bubble-chart' ? panel.bubbleChart?.source :
        panel.performanceChart?.view.source ?? defaultPerformanceView(charts).source;
      const source = charts.find(item => item.key === key) ?? defaultBubbleSource(charts);
      if (source) sources.push({ source, columns: false });
    }
  }
  for (const { source, columns } of sources) {
    const ids = screenMetricIds(data, source);
    if (columns) {
      const list = data.lists.find(item => item.id === data.listId) ?? data.lists.find(item => item.id === UNIVERSE_WATCHLIST_ID) ?? data.lists[0];
      for (const column of list?.columns ?? []) {
        collectFormula(column.metricKey, data, ids); collectFormula(column.formula, data, ids); collectFormula(column.booleanFormula, data, ids);
      }
    }
    if (!ids.size) continue;
    for (const id of ids) metricIds.add(id);
    for (const symbol of watchSymbolsFor(data, source, true)) metricSymbols.add(symbol);
  }
  return { metricIds: [...metricIds].sort(), metricSymbols: [...metricSymbols].sort() };
}
