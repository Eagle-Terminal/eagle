import { useEffect, useMemo } from 'react';
import { historyPilot, useHistorySeries } from '../chart/historyPilot.ts';
import { historySymbolFor } from '../chart/historyUniverse.ts';
import type { DashboardPanel } from '../workspace.ts';
import type { MarketData } from './marketData.ts';
import { applyPanelPrices, panelPriceSymbols } from './panelMarketData.ts';

export function usePanelMarketData(saved: MarketData, panels: readonly DashboardPanel[], today: string) {
  const scopes = useMemo(() => historyPilot ? panelPriceSymbols(saved, panels, today) : new Map<string, string[]>(),
    [saved, panels, today]);
  const symbols = useMemo(() => [...new Set([...scopes.values()].flat())], [scopes]);
  const canonical = useMemo(() => [...new Set(symbols.flatMap(ticker => {
    const found = historySymbolFor(ticker);
    return found ? [found] : [];
  }))], [symbols]);
  // Keep the 200-day average and the previous session intact even if a large watchlist fills the chart cache.
  const history = useHistorySeries(canonical, '1D', 4, 260);
  const refresh = history.retry;
  const hasSymbols = canonical.length > 0;
  useEffect(() => {
    if (!hasSymbols) return;
    const timer = setInterval(refresh, 15 * 60_000);
    return () => clearInterval(timer);
  }, [hasSymbols, refresh]);
  const market = useMemo(() => applyPanelPrices(saved, symbols, history.bars), [saved, symbols, history.bars]);
  return { market, scopes, history };
}
