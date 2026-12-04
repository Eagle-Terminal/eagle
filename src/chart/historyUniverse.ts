// Assets and intervals of the on-demand history pilot, shared by the history service, the dev server and the chart.
// SPY and QQQ also serve as relative-strength benchmarks.
export const HISTORY_SYMBOLS = [
  'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO', 'JPM', 'V', 'LLY', 'XOM', 'COST', 'NFLX', 'AMD', 'SPY', 'QQQ',
] as const;
export const HISTORY_INTERVALS = ['1D', '1h'] as const;

// Provisional: bars loaded the first time a series is opened, until the saved view and the active indicators
// define the amount (docs/requirements.md). About two years plus a 200-bar warm-up on 1D; ten extended sessions plus
// the same warm-up on 1h.
export const HISTORY_INITIAL_BARS = { '1D': 750, '1h': 380 } as const;

export const isHistorySymbol = (value: unknown): value is typeof HISTORY_SYMBOLS[number] =>
  HISTORY_SYMBOLS.some(symbol => symbol === value);
export const isHistoryInterval = (value: unknown): value is typeof HISTORY_INTERVALS[number] =>
  HISTORY_INTERVALS.some(interval => interval === value);
