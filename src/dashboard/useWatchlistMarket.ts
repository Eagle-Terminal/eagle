import { useMemo } from 'react';
import { historyPilot, useHistorySeries } from '../chart/historyPilot.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import { catalogDemand, useMetricSnapshots } from '../metrics/useMetrics.ts';
import { metricIdFromFormula } from '../metrics/formulaKey.ts';
import { UNIVERSE_WATCHLIST_ID, watchLocalDate, watchSymbolsFor,
  type MarketData, type WatchList, type WatchScreen, type WatchSource } from './marketData.ts';
import { applyPanelPrices } from './panelMarketData.ts';

export function activeWatchlist(data: MarketData) {
  return data.lists.find(item => item.id === (data.listId ?? UNIVERSE_WATCHLIST_ID)) ??
    data.lists.find(item => item.id === UNIVERSE_WATCHLIST_ID) ?? data.lists[0];
}

function watchDemand(data: MarketData, target: WatchSource | undefined, list: WatchList | undefined) {
  const formulas: (string | undefined)[] = [];
  for (const column of list?.columns ?? []) {
    if (column.metricKey && !column.formula && metricIdFromFormula(column.metricKey)) formulas.push(column.metricKey);
    formulas.push(column.formula, column.booleanFormula);
  }
  const visited = new Set<string>();
  while (target) {
    const items = target.kind === 'list' ? data.lists : data.folders;
    const key = target.kind + ':' + target.id;
    if (visited.has(key)) break;
    visited.add(key);
    const screen: WatchScreen | undefined = items.find(item => item.id === target?.id)?.screen;
    formulas.push(screen?.condition);
    for (const rule of screen?.rules ?? []) {
      if (rule.field?.startsWith('metric:')) formulas.push(rule.field.slice(7));
      if (rule.mode === 'code' || rule.mode === 'calculation' || rule.mode === 'metric') formulas.push(rule.value);
    }
    target = screen?.source;
  }
  return catalogDemand(formulas, data.customWatchMetrics);
}

// One set of catalog results feeds the native table and any linked panels.
// A preview needs inputs only for the active screen, never for every saved list.
export function useWatchlistMarket(data: MarketData, mode?: 'dashboard' | 'preview') {
  const list = activeWatchlist(data);
  const historical = data.watchDate && data.watchDate < watchLocalDate();
  const enabled = mode && !historical && list?.view !== 'charts' &&
    (mode === 'dashboard' || data.screener || list?.screen);
  const target = enabled ? data.screener ?? (list && { kind: 'list' as const, id: list.id }) : undefined;
  const demand = target ? watchDemand(data, target, mode === 'dashboard' ? list : undefined) : false;
  const symbols = useMemo(() => target && (demand || mode === 'preview') ?
    watchSymbolsFor(data, target, true).sort() : [], [data.lists, data.folders, target?.kind, target?.id, demand, mode]);
  const snapshots = useMetricSnapshots(demand ? symbols : [], demand);
  const tickers = mode === 'preview' && historyPilot ? symbols.flatMap(s => historySymbolFor(s) ?? []) : [];
  const history = useHistorySeries(tickers, '1D', 4, 260);
  return useMemo(() => {
    const priced = mode === 'preview' && symbols.length ? applyPanelPrices(data, symbols, history.bars) : data;
    if (!Object.keys(snapshots).length) return priced;
    const resolvedMetrics = { ...priced.resolvedMetrics };
    for (const [symbol, snapshot] of Object.entries(snapshots)) {
      resolvedMetrics[symbol] = { ...resolvedMetrics[symbol], ...snapshot.values };
    }
    return { ...priced, resolvedMetrics };
  }, [data, snapshots, mode, symbols, history.bars]);
}
