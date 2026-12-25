import { useMemo } from 'react';
import { historyPilot } from '../chart/historyPilot.ts';
import { catalogDemand, useMetricSnapshots } from '../metrics/useMetrics.ts';
import { watchLocalDate, watchSymbolsFor, type MarketData } from './marketData.ts';
import { useWatchPrices } from './usePanelMarketData.ts';
import { activeWatchlist, watchInputs } from './watchPricePlan.ts';
import { watchPriceField } from './watchPriceFields.ts';

export { activeWatchlist } from './watchPricePlan.ts';

// One set of catalog results feeds the native table and any linked panels.
// A preview needs inputs only for the active screen, never for every saved list.
export function useWatchlistMarket(data: MarketData, mode?: 'dashboard' | 'preview', visible = true) {
  const list = activeWatchlist(data);
  const historical = data.watchDate && data.watchDate < watchLocalDate();
  const enabled = mode && !historical && list?.view !== 'charts' &&
    (mode === 'dashboard' || data.screener || list?.screen);
  const target = enabled ? data.screener ?? (list && { kind: 'list' as const, id: list.id }) : undefined;
  const demand = target ? catalogDemand(watchInputs(data, mode === 'preview').formulas, data.customWatchMetrics, historyPilot) : false;
  const symbols = useMemo(() => target && (demand || mode === 'preview') ?
    watchSymbolsFor(data, target, true).sort() : [], [data.lists, data.folders, target?.kind, target?.id, demand, mode]);
  const { watchMarket: priced } = useWatchPrices(data, mode === 'preview' && historyPilot ? symbols : [], [], 'preview');
  return useWatchMetrics(priced, symbols, demand, !visible ? '' : mode === 'preview' ? 'screener' : undefined);
}

export function useWatchMetrics(priced: MarketData, symbols: readonly string[], demand: ReturnType<typeof catalogDemand>, panel = priced.screener ? 'screener' : 'watchlist') {
  const snapshots = useMetricSnapshots(demand ? symbols : [], demand, historyPilot, panel);
  return useMemo(() => {
    if (!Object.keys(snapshots).length) return priced;
    const resolvedMetrics = { ...priced.resolvedMetrics };
    for (const [symbol, snapshot] of Object.entries(snapshots)) {
      const values = snapshot.withClose?.(watchPriceField(priced, symbol, 'PRICE')) ?? snapshot.values;
      const row = { ...resolvedMetrics[symbol], ...values };
      if (snapshot.withClose && row['LAB-10103'] == null) {
        const wtd = watchPriceField(priced, symbol, 'PCT_WTD');
        if (wtd !== undefined) row['LAB-10103'] = wtd;
      }
      resolvedMetrics[symbol] = row;
    }
    return { ...priced, resolvedMetrics };
  }, [priced, snapshots]);
}
