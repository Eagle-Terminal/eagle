import { useMemo } from 'react';
import { historyPilot, useChartRange, useHistorySeries } from '../chart/historyPilot.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import { journalPrices } from './journalLibrary.ts';
import type { MarketHistory } from './marketHistory.ts';
import { useMarketSnapshot } from './useMarketSnapshot.ts';

// Fetch only the symbol being reviewed. Keep manually supplied history and never save the response as a position.
export function useJournalPrices(history: MarketHistory | undefined, symbol: string, entry?: string, exit?: string) {
  const canonical = historyPilot ? historySymbolFor(symbol) : undefined;
  const end = exit ? Math.min(Math.floor(Date.now() / 86400000) * 86400000, Date.parse(exit) + 22 * 86400000) : Date.now();
  const bars = entry ? Math.min(10000, Math.max(240, Math.ceil((end - Date.parse(entry)) / 86400000) + 45)) : 120;
  const range = useChartRange(canonical, '1D', canonical ? { end: exit ? Math.floor(end / 1000) : null, bars } : undefined);
  return useMemo(() => journalPrices(range.bars?.length ? {
    priceHistory: history?.priceHistory,
    priceBars: { [symbol]: { daily: [...range.bars, ...history?.priceBars?.[symbol]?.daily ?? []] } },
  } : history, symbol), [range.bars, history, symbol]);
}

export function usePositionBars(tickers: string[]) {
  const members = historyPilot ? [...new Set(tickers.flatMap(symbol => historySymbolFor(symbol) ?? []))] : [];
  const daily = useMarketSnapshot(members, []);
  const fallback = useHistorySeries(daily.error && members.length <= 32 ? daily.failedSymbols : [], '1D', 4, 260);
  return Object.fromEntries(tickers.flatMap(ticker => {
    const symbol = historySymbolFor(ticker);
    const bars = symbol ? daily.bars[symbol] ?? fallback.bars[symbol] : undefined;
    return bars?.length ? [[ticker, { daily: bars }] as const] : [];
  }));
}
