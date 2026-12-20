import { useMemo } from 'react';
import { historySymbolFor, isCryptoSymbol } from '../chart/historyUniverse.ts';
import { emptyBars, historyPilot, pineLiveDaily, useChartHistory, useTimeframeRange } from '../chart/historyPilot.ts';
import { builderPineMarket, type BuilderPineMarket } from '../chart/builderPineMarket.ts';
import { exchangeInstant } from '../chart/barAggregation.ts';
import { weeklyMode, weeklyUniverse } from './program/universe.ts';
import type { Prices } from './program/panelMessages.ts';
import { periods } from './program/panelChoices.ts';
export { panelChoices, periods, symbols } from './program/panelChoices.ts';

const recent = { end: null, bars: 300 };
type PanelMarket = BuilderPineMarket & { incomplete?: boolean; dailyIncomplete?: boolean };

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
  const market = useMemo<PanelMarket | undefined>(() => {
    if (!target || !bars?.length) return;
    const auxiliary = extra.bars && live ? pineLiveDaily(bars, extra.bars, recent, live) : extra.bars;
    return { symbol, timeframe, utc, extended: false, bars, daily: daily ?? auxiliary ?? emptyBars,
      liveThrough: live?.through, incomplete: history.incomplete, dailyIncomplete: daily ? history.incomplete : extra.incomplete };
  }, [target, symbol, timeframe, utc, bars, daily, extra.bars, live, history.incomplete, extra.incomplete]);
  const message = !enabled || market ? '' : !symbol ? 'Choose a symbol to load market data.' :
    loading ? 'Loading market data…' : 'No market data available for ' + symbol + '.';
  return { market, message, loading, error, retry: () => {
    if (history.incomplete || error) retry();
    if (extra.incomplete || extra.error) extra.retry();
  } };
}

const noSeries = Object.freeze([]);
export function emptyPanelData(symbol = '', period = 'D'): Prices {
  return { source: 'local', symbol, period, bars: noSeries, feeds: noSeries };
}

// Immutable native arrays are replaced on corrections. Reuse the conversion
// across frames without retaining an evicted chart or mixing session calendars.
type Input = BuilderPineMarket;
const conversions = new WeakMap<Input['bars'], { key: string; bars: Prices['bars'] }>();
function convert(input: Input) {
  const key = [input.timeframe, input.utc, input.extended].join('|');
  const cached = conversions.get(input.bars);
  if (cached?.key === key) return cached.bars;
  const { bars } = builderPineMarket(input);
  conversions.set(input.bars, { key, bars });
  return bars;
}

const weekly = new WeakMap<Prices['bars'], Prices>();

export function panelData(input: PanelMarket, period: string, code: string): Prices {
  const { symbol, utc, incomplete } = input;
  const bars = convert(input);
  const liveThrough = input.liveThrough === undefined ? undefined :
    (utc ? input.liveThrough : exchangeInstant(input.liveThrough)) * 1000;
  const feeds = [{ symbol, period, bars, incomplete }];
  if (period !== 'D' && input.daily.length) {
    feeds.push({ symbol, period: 'D', incomplete: input.dailyIncomplete, bars: convert({ ...input, timeframe: '1D', bars: input.daily }) });
  }
  const result: Prices = { symbol, period, bars, feeds, source: 'local', liveThrough, incomplete };
  if (!weeklyMode(code)) return result;
  const prior = weekly.get(bars);
  if (prior?.symbol === symbol && prior.period === period && prior.liveThrough === liveThrough &&
      prior.incomplete === incomplete && prior.feeds?.[1]?.incomplete === feeds[1]?.incomplete &&
      prior.feeds?.[1]?.bars === feeds[1]?.bars) return prior;
  result.universe = weeklyUniverse(feeds, liveThrough);
  weekly.set(bars, result);
  return result;
}
