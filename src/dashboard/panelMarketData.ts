import type { Bar } from '../chart/barAggregation.ts';
import { quoteFromDaily } from './watchPriceFields.ts';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { metricIdFromFormula } from '../metrics/formulaKey.ts';
import type { DashboardPanel } from '../workspace.ts';
import { bubbleSources, chartSourceSymbols, defaultBubbleSource } from './bubbleChart.ts';
import { defaultGrotection } from './grotection.ts';
import { heatMapSymbols, heatMapView } from './heatMap.ts';
import { hasWatchScreenRules, watchSymbolsFor } from './marketData.ts';
import { activeWatchlist } from './watchPricePlan.ts';
import type { MarketData } from './marketData.ts';
import { priceBarDate } from './marketHistory.ts';
import type { PriceBar } from './marketHistory.ts';
import { defaultPerformanceView } from './performanceChart.ts';
import { defaultPositionSize, positionSizeInputs } from './positionSize.ts';

export function panelPriceSymbols(data: MarketData, panels: readonly DashboardPanel[], today: string) {
  const sources = bubbleSources(data, true);
  const result = new Map<string, string[]>();
  const selected = data.symbol ?? null;
  for (const panel of panels) {
    let symbols: string[];
    switch (panel.kind) {
      case 'position-size-calculator':
        symbols = [positionSizeInputs(panel.positionSize ?? defaultPositionSize, selected).ticker];
        break;
      case 'heat-map':
        symbols = heatMapSymbols(data, heatMapView(data, panel.heatMap, true).source, true);
        break;
      case 'bubble-chart':
      case 'performance-chart': {
        const choice = panel.kind === 'bubble-chart' ? panel.bubbleChart?.source :
          panel.performanceChart?.view.source ?? defaultPerformanceView(sources).source;
        const source = sources.find(item => item.key === choice) ?? defaultBubbleSource(sources);
        symbols = [...chartSourceSymbols(data, source, true)];
        break;
      }
      case 'custom-index': {
        const index = data.customIndexes?.find(item => item.id === panel.customIndexId) ?? data.customIndexes?.[0];
        symbols = index ? [...index.symbols, ...(index.benchmark ? [index.benchmark] : [])] : [];
        break;
      }
      case 'grotection':
        symbols = data.lists.find(item => item.id === (panel.grotection ?? defaultGrotection).source.id)?.symbols ?? [];
        break;
      case 'watchlist': {
        if (data.watchDate && data.watchDate < today) continue;
        const list = activeWatchlist(data);
        if (!data.screener && !hasWatchScreenRules(list?.screen) &&
          !list?.columns?.some(column => column.formula || column.booleanFormula ||
            (column.metricKey && metricIdFromFormula(column.metricKey)))) continue;
        const source = data.screener ?? (list && { kind: 'list' as const, id: list.id });
        symbols = source ? watchSymbolsFor(data, source, true) : [];
        break;
      }
      default: continue;
    }
    result.set(panel.id, [...new Set(symbols.filter(Boolean))]);
  }
  return result;
}

const dailySnapshots = new WeakMap<Bar[], { closes: Record<string, number>; quote: Record<string, number> }>();

function snapshot(daily: Bar[], canonical: string) {
  const cached = dailySnapshots.get(daily);
  if (cached) return cached;
  const result = {
    closes: Object.fromEntries(daily.map(bar => [priceBarDate(bar), bar.close])),
    quote: quoteFromDaily(daily, isCryptoSymbol(canonical)),
  };
  dailySnapshots.set(daily, result);
  return result;
}

/** Project the shared server history into the existing panel data contracts, without writing it into workspace storage. */
export function applyPanelPrices(data: MarketData, symbols: readonly string[], history: Readonly<Partial<Record<string, Bar[]>>>,
  incomplete?: ReadonlySet<string>) {
  const priceBars = { ...data.priceBars };
  const priceHistory = { ...data.priceHistory };
  const watchMetrics = { ...data.watchMetrics };
  let changed = false;
  for (const symbol of symbols) {
    const canonical = historySymbolFor(symbol);
    if (!canonical) continue;
    const daily = history[canonical];
    if (!daily?.length) continue;
    const saved = priceBars[symbol]?.daily;
    let combined: PriceBar[] = daily;
    if (saved?.length) {
      const byDate = new Map<string, PriceBar>(saved.map(bar => [priceBarDate(bar), bar]));
      for (const bar of daily) byDate.set(priceBarDate(bar), bar);
      combined = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, bar]) => bar);
    }
    const incoming = snapshot(daily, canonical);
    priceBars[symbol] = { ...priceBars[symbol], daily: combined };
    priceHistory[symbol] = priceHistory[symbol] ? { ...priceHistory[symbol], ...incoming.closes } : incoming.closes;
    // Imported or current-session quotes can be fresher than the last settled daily bar.
    if (!incomplete?.has(canonical)) {
      watchMetrics[symbol] = watchMetrics[symbol] ? { ...incoming.quote, ...watchMetrics[symbol] } : incoming.quote;
    }
    changed = true;
  }
  return changed ? { ...data, priceBars, priceHistory, watchMetrics } : data;
}
