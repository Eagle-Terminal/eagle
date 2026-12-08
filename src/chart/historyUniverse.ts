// Assets and intervals of the on-demand history, shared by the history service, the dev server and the chart.
import { HISTORY_ALIASES, HISTORY_CATALOG } from './historyCatalog.ts';

// The pilot assets keep daily and hourly bars. SPY and QQQ also serve as relative-strength benchmarks.
export const HISTORY_PILOT_SYMBOLS = [
  'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'JPM', 'V', 'LLY', 'XOM', 'COST', 'NFLX', 'AMD', 'SPY', 'QQQ',
] as const;
export const HISTORY_INTERVALS = ['1D', '1h'] as const;
export type HistoryInterval = typeof HISTORY_INTERVALS[number];
const DAILY: readonly HistoryInterval[] = ['1D'];

/**
 * Every symbol with history, sorted: the Deep Price × Alpaca catalog (daily bars only, scripts/history-catalog.mjs)
 * and the pilot assets. Bars are loaded only when a chart asks for them; nothing loads the whole list.
 */
export const HISTORY_SYMBOLS: readonly string[] = [...new Set([...HISTORY_CATALOG, ...HISTORY_PILOT_SYMBOLS])].sort();
const known = new Set(HISTORY_SYMBOLS);
const pilot = new Set<string>(HISTORY_PILOT_SYMBOLS);

// Provisional: bars loaded the first time a series is opened, until the saved view and the active indicators
// define the amount (docs/requirements.md). About two years plus a 200-bar warm-up on 1D; ten extended sessions plus
// the same warm-up on 1h.
export const HISTORY_INITIAL_BARS = { '1D': 750, '1h': 380 } as const;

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
/** The intervals served for a symbol: both for the pilot assets, daily only for the rest of the catalog. */
export const historyIntervalsFor = (symbol: unknown): readonly HistoryInterval[] =>
  !isHistorySymbol(symbol) ? [] : pilot.has(symbol) ? HISTORY_INTERVALS : DAILY;
export const isHistorySeries = (symbol: unknown, interval: unknown): interval is HistoryInterval =>
  historyIntervalsFor(symbol).some(item => item === interval);

/**
 * Chart timeframes built in the browser from the stored daily bars of a symbol, with no series of their own on the
 * service: the daily bars are fetched once and grouped (timeframeStart in demoBars.ts).
 */
export const HISTORY_DAILY_TIMEFRAMES = ['1D', '2D', '3D', '1W', '2W', '1M', '2M', '3M', '6M', '12M'] as const;
export type HistoryTimeframe = typeof HISTORY_DAILY_TIMEFRAMES[number] | '1h';
/** The timeframes a chart can show for a symbol: every daily one, and 1h for the pilot assets. */
export const historyTimeframesFor = (symbol: unknown): readonly HistoryTimeframe[] =>
  !isHistorySymbol(symbol) ? [] : pilot.has(symbol) ? [...HISTORY_DAILY_TIMEFRAMES, '1h'] : HISTORY_DAILY_TIMEFRAMES;
/** The stored series a chart timeframe is built from. */
export const historyIntervalOf = (timeframe: HistoryTimeframe): HistoryInterval => timeframe === '1h' ? '1h' : '1D';
