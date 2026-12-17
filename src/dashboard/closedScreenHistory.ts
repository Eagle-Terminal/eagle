import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { screenResultFor, watchSourceItem, watchSourceKey, watchSymbolsFor, UNIVERSE_WATCHLIST_ID } from './marketData.ts';
import type { MarketData, WatchSource } from './marketData.ts';
import type { DashboardPanel } from '../workspace.ts';

function sourceSignature(data: MarketData, source: WatchSource) {
  const visited = new Set<string>(), chain: unknown[] = [];
  let next: WatchSource | undefined = source;
  while (next) {
    const key = watchSourceKey(next);
    if (visited.has(key)) break;
    visited.add(key);
    const item = watchSourceItem(data, next);
    chain.push([key, item?.screen]);
    next = item?.screen?.source;
  }
  return JSON.stringify([chain, watchSymbolsFor(data, source, true), data.customWatchMetrics]);
}

export function recordClosedScreenHistory(current: MarketData, projection: MarketData, panels: readonly DashboardPanel[]): MarketData {
  const coverage = projection.dailyCoverage;
  if (!coverage?.settled || !coverage.cutoff) return current;
  const candidates = new Set(panels.flatMap(panel => {
    if (panel.kind === 'reports') return (panel.reportSources ?? []).filter(source => source.kind === 'list').map(source => source.id);
    if (panel.kind !== 'watchlist') return [];
    const source = projection.screener ?? { kind: 'list' as const, id: projection.listId ?? UNIVERSE_WATCHLIST_ID };
    return source.kind === 'list' ? [source.id] : [];
  }));
  const available = new Set(coverage.available);
  const lists = current.lists.map(list => {
    if (!list.screen || !candidates.has(list.id)) return list;
    const source = { kind: 'list' as const, id: list.id };
    if (sourceSignature(current, source) !== sourceSignature(projection, source)) return list;
    const members = watchSymbolsFor(projection, source, true);
    if (!members.length || members.some(symbol => !available.has(symbol))) return list;
    const dates = new Set(members.map(symbol => isCryptoSymbol(historySymbolFor(symbol)) ? coverage.cutoff!.crypto : coverage.cutoff!.us));
    if (dates.size !== 1) return list;
    const date = [...dates][0];
    const result = screenResultFor(projection, source);
    if (result.unavailable || result.total !== members.length) return list;
    const previous = list.history?.[date];
    if (previous?.length === result.matches.length && previous.every((symbol, i) => symbol === result.matches[i])) return list;
    return { ...list, history: { ...list.history, [date]: [...result.matches] } };
  });
  return lists.every((list, i) => list === current.lists[i]) ? current : { ...current, lists };
}
