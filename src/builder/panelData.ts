import { useMemo } from 'react';
import { HISTORY_SEARCH, historySymbolFor, isCryptoSymbol, type HistoryTimeframe } from '../chart/historyUniverse.ts';
import { emptyBars, historyPilot, pineLiveDaily, useChartHistory, useTimeframeRange } from '../chart/historyPilot.ts';
import { builderPineMarket, type BuilderPineMarket } from '../chart/builderPineMarket.ts';
import { weeklyMode, weeklyUniverse } from './program/universe.ts';
import type { Prices } from './program/panelMessages.ts';

export const periods: Record<string, HistoryTimeframe> = { D: '1D', W: '1W', '5': '5m', '15': '15m', '60': '1h' };
export const symbols = HISTORY_SEARCH.map(entry => entry.ticker);
export const panelChoices = symbols.flatMap(symbol => Object.keys(periods).map(period => ({ symbol, period })));
const recent = { end: null, bars: 300 };

// Use the same calendar, history cache and session coverage as the native chart.
// An absent symbol never implies a default asset.
export function useBuilderHistory(symbol: string, period: string, enabled: boolean, needDaily = false) {
  const ticker = historySymbolFor(symbol);
  const target = historyPilot && enabled ? ticker : undefined;
  const timeframe = periods[period];
  const utc = isCryptoSymbol(ticker);
  const history = useTimeframeRange(target, timeframe, recent, false, utc ? 'continuous' : 'regular');
  const extra = useChartHistory(needDaily && /m$|h$/.test(timeframe) ? target : undefined, '1D');
  const { bars, live, daily, loading, error, retry } = history;
  const market = useMemo<BuilderPineMarket | undefined>(() => {
    if (!target || !bars?.length) return;
    const auxiliary = extra.bars && live ? pineLiveDaily(bars, extra.bars, recent, live) : extra.bars;
    return { symbol, timeframe, utc, extended: false, bars, daily: daily ?? auxiliary ?? emptyBars,
      liveThrough: live?.through };
  }, [target, symbol, timeframe, utc, bars, daily, extra.bars, live]);
  const message = !enabled || market ? '' : !symbol ? 'Choose a symbol to load market data.' :
    loading ? 'Loading market data…' : 'No market data available for ' + symbol + '.';
  return { market, message, loading, error, retry };
}

export function emptyPanelData(symbol = '', period = 'D'): Prices {
  return { source: 'local', symbol, period, bars: [], feeds: [] };
}

export function panelData(input: BuilderPineMarket, period: string, code: string): Prices {
  const { symbol } = input;
  const { bars, market } = builderPineMarket(input);
  const feeds = [{ symbol, period, bars }];
  if (period !== 'D' && input.daily.length) {
    feeds.push({ symbol, period: 'D', bars: builderPineMarket({ ...input, timeframe: '1D', bars: input.daily }).bars });
  }
  const universe = weeklyMode(code) ? weeklyUniverse(feeds, market.liveThrough) : undefined;
  return { symbol, period, bars, feeds, universe, source: 'local', liveThrough: market.liveThrough };
}
