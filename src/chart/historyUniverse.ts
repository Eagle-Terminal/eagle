// Assets and intervals of the on-demand history, shared by the history service, the dev server and the chart.
import { HISTORY_ALIASES, HISTORY_CATALOG } from './historyCatalog.ts';
import { INTRADAY_TIMEFRAMES, intradayBase, isIntradayTimeframe } from './intraday.ts';
import type { IntradayTimeframe } from './intraday.ts';

// The pilot assets also keep Alpaca's hourly bars (1h series, from the first pilot). SPY and QQQ also serve as
// relative-strength benchmarks.
export const HISTORY_PILOT_SYMBOLS = [
  'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'JPM', 'V', 'LLY', 'XOM', 'COST', 'NFLX', 'AMD', 'SPY', 'QQQ',
] as const;
/** Stored series: the daily bars, the three intraday bases of every asset and the pilot's hourly bars. */
export const HISTORY_INTERVALS = ['1D', '1h', '1m', '5m', '30m'] as const;
export type HistoryInterval = typeof HISTORY_INTERVALS[number];
const CATALOG_INTERVALS: readonly HistoryInterval[] = ['1D', '1m', '5m', '30m'];

/**
 * Every symbol with history, sorted: the Deep Price × Alpaca catalog (daily bars only, scripts/history-catalog.mjs)
 * and the pilot assets. Bars are loaded only when a chart asks for them; nothing loads the whole list.
 */
export const HISTORY_SYMBOLS: readonly string[] = [...new Set([...HISTORY_CATALOG, ...HISTORY_PILOT_SYMBOLS])].sort();
const known = new Set(HISTORY_SYMBOLS);
const pilot = new Set<string>(HISTORY_PILOT_SYMBOLS);

// Bars of the first answer of a series (its head), before the view asks for more (docs/requirements.md). About two
// years plus a 200-bar warm-up on 1D; ten extended sessions plus the same warm-up on 1h. On the intraday bases, about
// one page of Alpaca for a liquid asset: one extended session of 1m, ten of 5m, and twenty of 30m (a first block that
// 8h and 12h complete as the view needs).
export const HISTORY_INITIAL_BARS = { '1D': 750, '1h': 380, '1m': 960, '5m': 1920, '30m': 640 } as const;

export const isHistorySymbol = (value: unknown): value is string => typeof value === 'string' && known.has(value);
/**
 * The symbol a ticker's history is kept under: the ticker itself, or the Alpaca spelling of a spreadsheet ticker
 * (BRK-A → BRK.A), so both open the same series. Undefined without history. The rest of the app keeps the ticker.
 */
export const historySymbolFor = (value: unknown): string | undefined =>
  isHistorySymbol(value) ? value : typeof value === 'string' ? HISTORY_ALIASES.get(value) : undefined;
/**
 * The chart search over every symbol with history, under the app's tickers: a spreadsheet ticker with a hyphen is
 * listed as itself, and its Alpaca spelling (BRK.A) still finds it.
 */
const spreadsheetTicker = new Map([...HISTORY_ALIASES].map(([ticker, symbol]) => [symbol, ticker]));
export const HISTORY_SEARCH: readonly { ticker: string; alias?: string }[] = HISTORY_SYMBOLS.map(symbol => {
  const ticker = spreadsheetTicker.get(symbol);
  return ticker ? { ticker, alias: symbol } : { ticker: symbol };
});
export const isHistoryInterval = (value: unknown): value is HistoryInterval =>
  HISTORY_INTERVALS.some(interval => interval === value);
/** The stored series of a symbol: every one for the pilot assets; all but Alpaca's hourly bars for the rest. */
export const historyIntervalsFor = (symbol: unknown): readonly HistoryInterval[] =>
  !isHistorySymbol(symbol) ? [] : pilot.has(symbol) ? HISTORY_INTERVALS : CATALOG_INTERVALS;
export const isHistorySeries = (symbol: unknown, interval: unknown): interval is HistoryInterval =>
  historyIntervalsFor(symbol).some(item => item === interval);

/**
 * Chart timeframes built in the browser from the stored daily bars of a symbol, with no series of their own on the
 * service: the daily bars are fetched once and grouped (timeframeStart in demoBars.ts).
 */
export const HISTORY_DAILY_TIMEFRAMES = ['1D', '2D', '3D', '1W', '2W', '1M', '2M', '3M', '6M', '12M'] as const;
export type HistoryTimeframe = typeof HISTORY_DAILY_TIMEFRAMES[number] | IntradayTimeframe;
const TIMEFRAMES: readonly HistoryTimeframe[] = [...INTRADAY_TIMEFRAMES, ...HISTORY_DAILY_TIMEFRAMES];
/** The timeframes a chart can show for a symbol: the ten intraday and the ten daily ones, for every asset. */
export const historyTimeframesFor = (symbol: unknown): readonly HistoryTimeframe[] => !isHistorySymbol(symbol) ? [] : TIMEFRAMES;
/** The stored series a chart timeframe is built from: an intraday base, or the daily bars. */
export const historyIntervalOf = (timeframe: HistoryTimeframe): HistoryInterval =>
  isIntradayTimeframe(timeframe) ? intradayBase(timeframe) : '1D';
/** Intraday bases: stored with extended hours and grouped by session (src/chart/intraday.ts). */
export const isIntradayBase = (interval: unknown): interval is '1m' | '5m' | '30m' => interval === '1m' || interval === '5m' || interval === '30m';
