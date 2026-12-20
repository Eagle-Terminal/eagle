import { useCallback, useEffect, useMemo, useRef } from 'react';
import { usePanelQuotes } from '../builder/usePanelQuotes.ts';
import { historyPilot, useHistorySeries } from '../chart/historyPilot.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import type { DashboardPanel } from '../workspace.ts';
import type { MarketData } from './marketData.ts';
import { applyPanelPrices, panelPriceSymbols } from './panelMarketData.ts';
import { applyWatchQuotes, pricePlan, type WatchPriceMode } from './watchPricePlan.ts';

const empty: string[] = [];
function useStableList(values: readonly string[]) {
  const prior = useRef(values);
  if (prior.current !== values && (prior.current.length !== values.length ||
      values.some((value, i) => value !== prior.current[i]))) prior.current = values;
  return prior.current;
}

export function useWatchPrices(saved: MarketData, table: readonly string[], series: readonly string[] = empty,
  mode: WatchPriceMode = 'dashboard') {
  const symbols = useStableList(table);
  const required = useStableList(series);
  const formulas = useStableList(typeof mode === 'string' ? empty : mode);
  const source = typeof mode === 'string' ? mode : formulas;
  const plan = useMemo(() => pricePlan(saved, symbols, required, source), [saved, symbols, required, source]);
  const quotes = usePanelQuotes(plan.demand);
  // Keep the 200-day average and the previous session intact even if a large watchlist fills the chart cache.
  const { bars, failedSymbols, incompleteSymbols, retry: refresh } = useHistorySeries(plan.canonical, '1D', 4, 260);
  const failures = useStableList(failedSymbols);
  const incomplete = useStableList(incompleteSymbols);
  const hasSeries = plan.canonical.length > 0;
  useEffect(() => {
    if (!hasSeries) return;
    const timer = setInterval(refresh, 15 * 60_000);
    return () => clearInterval(timer);
  }, [hasSeries, refresh]);
  const retry = useCallback(() => {
    if (hasSeries) refresh();
    if (plan.demand) quotes.retry();
  }, [hasSeries, refresh, plan.demand, quotes.retry]);

  const priced = useMemo(() => applyWatchQuotes(saved, plan.fields, quotes.data), [saved, plan.fields, quotes.data]);
  const unavailable = useMemo(() => new Set([...failures, ...incomplete]), [failures, incomplete]);
  const market = useMemo(() => plan.tickers.length ? applyPanelPrices(priced, plan.tickers, bars, unavailable) : priced,
    [priced, plan.tickers, bars, unavailable]);
  const watchMarket = useMemo(() => {
    if (!unavailable.size) return market;
    // Keep the full history for charts. For the Watchlist start from the saved inputs
    // so an older head neither supplies a current price nor replaces a manual value.
    const current = plan.tickers.filter(ticker => !unavailable.has(historySymbolFor(ticker)!));
    return applyPanelPrices(priced, current, bars);
  }, [unavailable, market, plan.tickers, priced, bars]);
  const history = useMemo(() => {
    const quoteDates: Record<string, string> = {};
    for (const row of quotes.data?.rows ?? []) quoteDates[historySymbolFor(row.symbol)!] = row.asOf;
    const failed = new Set(unavailable);
    for (const ticker of quotes.missing) failed.add(historySymbolFor(ticker) ?? ticker);
    for (const symbol of plan.canonical) if (bars[symbol]?.length === 0) failed.add(symbol);
    const loading = quotes.loading || plan.canonical.some(symbol => !bars[symbol] && !failed.has(symbol));
    return { bars, quoteDates, loading, incompleteSymbols: incomplete, error: failed.size > 0, failedSymbols: [...failed], retry };
  }, [bars, plan.canonical, quotes.data, quotes.loading, quotes.missing, unavailable, incomplete, retry]);
  return useMemo(() => ({ market, watchMarket, history }), [market, watchMarket, history]);
}

export function usePanelMarketData(saved: MarketData, panels: readonly DashboardPanel[], today: string) {
  const scopes = useMemo(() => historyPilot ? panelPriceSymbols(saved, panels, today) : new Map<string, string[]>(),
    [saved, panels, today]);
  const [table, series] = useMemo(() => {
    const table = new Set<string>(), series = new Set<string>();
    for (const panel of panels) {
      const group = panel.kind === 'watchlist' ? table : series;
      for (const ticker of scopes.get(panel.id) ?? []) group.add(ticker);
    }
    return [[...table], [...series]];
  }, [panels, scopes]);
  const prices = useWatchPrices(saved, table, series);
  return useMemo(() => ({ ...prices, scopes }), [prices, scopes]);
}
