import { timeframeStart } from '../chart/barAggregation.ts';
import type { Bar } from '../chart/barAggregation.ts';
import { atr } from '../chart/calc/atr.ts';
import { adrPercent } from '../chart/calc/indicators.ts';
import { sma } from '../chart/calc/ma.ts';
import { HISTORY_SEARCH, historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import type { DashboardPanel } from '../workspace.ts';
import { bubbleSources, chartSourceSymbols, defaultBubbleSource } from './bubbleChart.ts';
import type { IndexComposition } from './grotection.ts';
import { defaultGrotection } from './grotection.ts';
import { heatMapSymbols, heatMapView } from './heatMap.ts';
import { UNIVERSE_WATCHLIST_ID, watchSymbolsFor } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { priceBarDate } from './marketHistory.ts';
import type { PriceBar } from './marketHistory.ts';
import { defaultPerformanceView } from './performanceChart.ts';
import { defaultPositionSize, positionSizeInputs } from './positionSize.ts';

export function panelPriceSymbols(data: MarketData, panels: readonly DashboardPanel[], today: string, indices?: IndexComposition) {
  const sources = bubbleSources(data, true);
  const result = new Map<string, string[]>();
  const selected = data.symbol ?? null;
  for (const panel of panels) {
    let symbols: string[];
    switch (panel.kind) {
      case 'chart': {
        if (!data.comparisonSymbols?.length) continue;
        const primary = panel.color && panel.color !== 'yellow' ? data.linkSymbols?.[panel.color] : selected;
        symbols = primary ? [primary, ...data.comparisonSymbols] : [];
        break;
      }
      case 'alerts':
      case 'ai-terminal':
        symbols = selected ? [selected] : [];
        break;
      case 'naaim-exposure':
        symbols = ['SPY', 'QQQ'].filter(ticker => !Object.keys(data.priceHistory?.[ticker] ?? {}).length);
        break;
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
      case 'grotection': {
        const { source } = panel.grotection ?? defaultGrotection;
        symbols = source.kind === 'index' ? indices?.[source.id]?.symbols ?? []
          : watchSymbolsFor(data, { kind: 'list', id: source.id }, true);
        break;
      }
      case 'reports':
        symbols = (panel.reportSources ?? []).flatMap(source => watchSymbolsFor(data, source, true));
        break;
      case 'top-movers':
      case 'market-brief':
      case 'market-breadth':
      case 'new-highs-lows':
      case 'stage-analysis':
      case 'industry-ranks':
        symbols = HISTORY_SEARCH.filter(item => !isCryptoSymbol(historySymbolFor(item.ticker))).map(item => item.ticker);
        break;
      case 'theme-tracker':
        symbols = (data.themeWatchlists ?? [UNIVERSE_WATCHLIST_ID]).flatMap(id => watchSymbolsFor(data, { kind: 'list', id }, true));
        break;
      case 'watchlist': {
        if (data.watchDate && data.watchDate < today) continue;
        const list = data.lists.find(item => item.id === (data.listId ?? UNIVERSE_WATCHLIST_ID)) ??
          data.lists.find(item => item.id === UNIVERSE_WATCHLIST_ID) ?? data.lists[0];
        if (list?.view === 'charts') continue;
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

const DAILY_QUOTE_KEYS = ['PRICE', 'OPEN', 'HIGH', 'LOW', 'VOLUME', 'PREVIOUS_CLOSE', 'PCT_D', 'PCT_WTD', 'ATR', 'ADR', 'MA200', 'RUN_RATE_50D'];

function quoteFromDaily(bars: Bar[], crypto: boolean) {
  const last = bars.at(-1)!;
  const previous = bars.at(-2);
  const week = timeframeStart(last.time, '1W', crypto);
  const prevWeek = bars.findLast(bar => bar.time < week);
  const volume50 = bars.length >= 51 ? bars.slice(-51, -1).reduce((sum, bar) => sum + bar.volume, 0) / 50 : 0;
  const values = {
    RUN_RATE_50D: volume50 > 0 ? 100 * last.volume / volume50 : undefined,
    PRICE: last.close, OPEN: last.open, HIGH: last.high, LOW: last.low, VOLUME: last.volume,
    PREVIOUS_CLOSE: previous?.close,
    PCT_D: previous ? (last.close / previous.close - 1) * 100 : undefined,
    PCT_WTD: prevWeek ? (last.close / prevWeek.close - 1) * 100 : undefined,
    ATR: atr(bars, 14).at(-1), ADR: adrPercent(bars, 20).at(-1),
    MA200: sma(bars.map(bar => bar.close), 200).at(-1),
  };
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, number] =>
    typeof entry[1] === 'number' && Number.isFinite(entry[1])));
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
export function applyPanelPrices(data: MarketData, symbols: readonly string[], history: Readonly<Partial<Record<string, Bar[]>>>, authoritative = false) {
  const priceBars = { ...data.priceBars };
  const priceHistory = { ...data.priceHistory };
  const watchMetrics = { ...data.watchMetrics };
  let changed = false;
  for (const symbol of symbols) {
    const canonical = historySymbolFor(symbol);
    if (!canonical) continue;
    const daily = history[canonical];
    if (!daily?.length) {
      if (authoritative) { delete priceBars[symbol]; delete priceHistory[symbol]; if (watchMetrics[symbol]) { const kept = { ...watchMetrics[symbol] }; for (const key of DAILY_QUOTE_KEYS) delete kept[key]; watchMetrics[symbol] = kept; } changed = true; }
      continue;
    }
    const saved = priceBars[symbol]?.daily;
    let combined: PriceBar[] = daily;
    if (!authoritative && saved?.length) {
      const byDate = new Map<string, PriceBar>(saved.map(bar => [priceBarDate(bar), bar]));
      for (const bar of daily) byDate.set(priceBarDate(bar), bar);
      combined = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, bar]) => bar);
    }
    const incoming = snapshot(daily, canonical);
    priceBars[symbol] = { ...priceBars[symbol], daily: combined };
    priceHistory[symbol] = !authoritative && priceHistory[symbol] ? { ...priceHistory[symbol], ...incoming.closes } : incoming.closes;
    // Imported or current-session quotes can be fresher than the last settled daily bar.
    const existing = { ...watchMetrics[symbol] };
    if (authoritative) for (const key of DAILY_QUOTE_KEYS) delete existing[key];
    watchMetrics[symbol] = authoritative ? { ...existing, ...incoming.quote } : { ...incoming.quote, ...existing };
    changed = true;
  }
  return changed ? { ...data, priceBars, priceHistory, watchMetrics } : data;
}
