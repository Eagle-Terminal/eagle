import { useEffect, useMemo } from 'react';
import { historyPilot, useHistorySeries } from '../chart/historyPilot.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import type { DashboardPanel } from '../workspace.ts';
import type { MarketData } from './marketData.ts';
import { applyPanelPrices, panelPriceSymbols } from './panelMarketData.ts';
import { useMarketSnapshot } from './useMarketSnapshot.ts';
import { screenRequirements } from './screenRequirements.ts';
import { useDailyMetricDetails, useMetricSnapshots } from '../metrics/useMetrics.ts';
import { metricById } from '../metrics/catalog.ts';

export function usePanelMarketData(saved: MarketData, panels: readonly DashboardPanel[], today: string) {
  const scopes = useMemo(() => historyPilot ? panelPriceSymbols(saved, panels, today) : new Map<string, string[]>(),
    [saved, panels, today]);
  const requirements = useMemo(() => screenRequirements(saved, panels, today), [saved, panels, today]);
  const symbols = useMemo(() => [...new Set([...scopes.values()].flat())], [scopes]);
  const canonical = useMemo(() => [...new Set(symbols.flatMap(ticker => {
    const found = historySymbolFor(ticker);
    return found ? [found] : [];
  }).concat(requirements.metricIds.length ? ['SPY'] : []))], [symbols, requirements.metricIds.length]);
  const daily = useMarketSnapshot(canonical, requirements.metricIds, requirements.metricSymbols.flatMap(symbol => historySymbolFor(symbol) ?? []));
  // A legacy/on-demand installation can still serve an ordinary small watchlist. Never fan out a market universe.
  const unavailable = daily.error && !Object.keys(daily.rows).length;
  const legacy = unavailable && canonical.length <= 32;
  const fallback = useHistorySeries(legacy ? canonical : [], '1D', 4, 260);
  // An explicitly selected calculator symbol must remain usable beside a broad market panel.
  // Keep the on-demand quotes out of universe/screen calculations and cap this separate scope.
  const calculatorSymbols = useMemo(() => [...new Set(panels.filter(panel => panel.kind === 'position-size-calculator')
    .flatMap(panel => scopes.get(panel.id) ?? []))], [panels, scopes]);
  const quoteSymbols = useMemo(() => [...new Set(calculatorSymbols.flatMap(ticker => historySymbolFor(ticker) ?? []))], [calculatorSymbols]);
  const quoteFallback = useHistorySeries(unavailable && !legacy && quoteSymbols.length <= 32 ? quoteSymbols : [], '1D', 4, 260);
  const refresh = daily.retry;
  const hasSymbols = canonical.length > 0;
  useEffect(() => {
    if (!hasSymbols) return;
    const timer = setInterval(refresh, 15 * 60_000);
    return () => clearInterval(timer);
  }, [hasSymbols, refresh]);
  // Fundamentals and intraday still have their original provider contracts. The same combined screen scope
  // is used by Reports and Watchlist. Daily-only calculations do not launch individual provider requests.
  const extraIds = requirements.metricIds.filter((id, index) => {
    const metric = metricById.get(id);
    return index >= 64 || !metric || metric.domain !== 'Preço, volume e técnicos';
  });
  const needsProfile = extraIds.some(id => metricById.get(id)?.domain !== 'Preço, volume e técnicos');
  const validInputs = useMemo(() => Object.fromEntries(Object.entries(daily.rows).filter(([, row]) =>
    row.state === 'ready' || row.state === 'short')), [daily.rows]);
  const details = useDailyMetricDetails(historyPilot && !legacy ? requirements.metricSymbols : [], extraIds, validInputs, needsProfile);
  const legacyDetails = useMetricSnapshots((legacy || !historyPilot) ? requirements.metricSymbols : [], true);
  const bars = legacy ? fallback.bars : daily.bars;
  const priced = useMemo(() => applyPanelPrices(saved, symbols, bars, !legacy && historyPilot),
    [saved, symbols, bars, legacy]);
  const market = useMemo(() => {
    const resolved = { ...saved.resolvedMetrics };
    for (const symbol of requirements.metricSymbols) {
      const canonical = historySymbolFor(symbol);
      resolved[symbol] = { ...legacyDetails[symbol]?.values, ...details[symbol], ...canonical && daily.metrics[canonical] };
    }
    return { ...priced, resolvedMetrics: resolved,
      dailyCoverage: historyPilot && !legacy ? { requested: symbols, available: symbols.filter(s => !!bars[historySymbolFor(s) ?? '']),
        settled: !daily.loading, cutoff: daily.cutoff } : undefined };
  }, [saved.resolvedMetrics, priced, symbols, bars, legacy, requirements.metricSymbols, legacyDetails, details, daily.metrics, daily.loading, daily.cutoff]);
  const history = legacy ? { ...fallback, shortSymbols: [] as string[], cutoff: undefined } : { bars, error: daily.error, failedSymbols: daily.failedSymbols, retry: refresh,
    shortSymbols: Object.values(daily.rows).filter(row => row.state === 'short').map(row => row.symbol), cutoff: daily.cutoff };
  const calculatorMarket = useMemo(() => unavailable && !legacy && Object.keys(quoteFallback.bars).length
    ? applyPanelPrices(market, calculatorSymbols, quoteFallback.bars) : market,
    [market, unavailable, legacy, calculatorSymbols, quoteFallback.bars]);
  return { market, calculatorMarket, scopes, history };
}
