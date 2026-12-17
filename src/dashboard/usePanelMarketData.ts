import { useEffect, useMemo } from 'react';
import { historyPilot, useHistorySeries } from '../chart/historyPilot.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import type { DashboardPanel } from '../workspace.ts';
import type { MarketData } from './marketData.ts';
import { applyPanelPrices, panelPriceSymbols } from './panelMarketData.ts';
import { validIndexComposition } from './grotection.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { applyCompanyReference, validCompanyReference } from './companyReference.ts';
import { useMarketSnapshot } from './useMarketSnapshot.ts';
import { screenRequirements } from './screenRequirements.ts';
import { useDailyMetricDetails, useMetricSnapshots } from '../metrics/useMetrics.ts';
import { metricById } from '../metrics/catalog.ts';

export function usePanelMarketData(saved: MarketData, panels: readonly DashboardPanel[], today: string) {
  const composition = usePanelFeed(historyPilot && panels.some(panel => panel.kind === 'grotection')
    ? '/api/market-reference?feed=indices' : undefined, validIndexComposition, 6 * 3600_000);
  const indices = composition.status === 'ready' ? composition.data?.data : undefined;
  const scopes = useMemo(() => historyPilot ? panelPriceSymbols(saved, panels, today, indices) : new Map<string, string[]>(),
    [saved, panels, today, indices]);
  const requirements = useMemo(() => screenRequirements(saved, panels, today), [saved, panels, today]);
  // Sorting or changing a panel option does not change the price request when its membership is unchanged.
  const symbolList = useMemo(() => [...new Set([...scopes.values()].flat())].join(','), [scopes]);
  const symbols = useMemo(() => symbolList ? symbolList.split(',') : [], [symbolList]);
  const canonical = useMemo(() => [...new Set(symbols.flatMap(ticker => {
    const found = historySymbolFor(ticker);
    return found ? [found] : [];
  }).concat(requirements.metricIds.length ? ['SPY'] : []))], [symbols, requirements.metricIds.length]);
  const extended = useMemo(() => panels.flatMap(panel =>
    panel.kind === 'grotection' && panel.grotection?.rows.some(row => row.test.period > 240)
      ? (scopes.get(panel.id) ?? []).flatMap(ticker => historySymbolFor(ticker) ?? []) : []), [panels, scopes]);
  const daily = useMarketSnapshot(canonical, requirements.metricIds,
    requirements.metricSymbols.flatMap(symbol => historySymbolFor(symbol) ?? []), extended);
  // A legacy/on-demand installation can still serve an ordinary small watchlist. Never fan out a market universe.
  const unavailable = !daily.loading && !Object.keys(daily.bars).length && (daily.error || daily.failedSymbols.length > 0);
  const legacy = unavailable && canonical.length <= 32;
  const fallback = useHistorySeries(legacy ? canonical : [], '1D', 4, extended.length ? 420 : 260);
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
  // A freshly started service publishes batches progressively. Don't leave early readers empty until the next 15-minute tick.
  const warming = !daily.loading && !daily.error && daily.failedSymbols.length > canonical.length / 4;
  useEffect(() => {
    if (!warming || !hasSymbols) return;
    const timer = setTimeout(refresh, 30_000);
    return () => clearTimeout(timer);
  }, [warming, hasSymbols, refresh, daily.rows]);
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
  // Use the existing chart cache for the small collections needing more than a year.
  const deepSymbols = useMemo(() => [...new Set(panels.flatMap(panel => {
    if (!historyPilot) return [];
    if (panel.kind === 'naaim-exposure') return ['SPY', 'QQQ'];
    if (panel.kind !== 'custom-index') return [];
    const scope = scopes.get(panel.id) ?? [];
    return scope.length <= 32 ? scope.flatMap(ticker => historySymbolFor(ticker) ?? []) : [];
  }))], [panels, scopes]);
  const benchmarks = useHistorySeries(deepSymbols, '1D', 2, 750);
  const bars = legacy ? fallback.bars : daily.bars;
  const wholeCatalog = panels.some(panel => panel.kind === 'ai-terminal' || panel.kind === 'top-movers');
  const needsCompanies = wholeCatalog || panels.some(panel => [
    'bubble-chart', 'heat-map', 'performance-chart', 'industry-ranks', 'theme-tracker', 'watchlist', 'new-highs-lows', 'stage-analysis',
  ].includes(panel.kind));
  const reference = usePanelFeed(historyPilot && needsCompanies ? '/api/market-reference?feed=companies' : undefined,
    validCompanyReference, 15 * 60_000);
  const priced = useMemo(() => applyCompanyReference(applyPanelPrices(saved, symbols, bars, !legacy && historyPilot),
    reference.status === 'ready' ? reference.data : undefined, wholeCatalog ? undefined : symbols),
    [saved, symbols, bars, legacy, reference.data, reference.status, wholeCatalog]);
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
  // A chart response may have a different cutoff. Never mix those bars into rankings or a screener.
  const longPrices = useMemo(() => {
    const tickers = symbols.filter(ticker => deepSymbols.includes(historySymbolFor(ticker) ?? ''));
    return tickers.length ? applyPanelPrices(market, tickers, benchmarks.bars).priceHistory : market.priceHistory;
  }, [symbols, deepSymbols, benchmarks.bars, market]);
  return { market, calculatorMarket, scopes, history, indices, longPrices };
}
