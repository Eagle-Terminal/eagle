export const themePeriods = ['today', 'since-open', '1w', '1m', '3m', 'ytd'] as const;
export type ThemePeriod = typeof themePeriods[number];
export type ThemeTrackerSettings = { period: ThemePeriod; showBuiltIn: boolean };
export type ThemeBasket = { id: string; name: string; symbols: readonly string[] };
export type ThemeQuote = { date: string; close: number; open?: number };
export type ThemeQuotes = Readonly<Record<string, readonly ThemeQuote[]>>;

export const defaultThemeTracker: ThemeTrackerSettings = { period: 'today', showBuiltIn: true };

export function validThemeTracker(settings: ThemeTrackerSettings) {
  return !!settings && themePeriods.includes(settings.period) && typeof settings.showBuiltIn === 'boolean';
}

const lookback = { '1w': 5, '1m': 21, '3m': 63 };

function periodStart(bars: readonly ThemeQuote[], latest: ThemeQuote, period: ThemePeriod) {
  if (period === 'today') return bars.at(-2)?.close;
  if (period === 'since-open') return latest.open;
  if (period === 'ytd') {
    const year = latest.date.slice(0, 4);
    return bars.find(bar => bar.date.startsWith(year))?.open;
  }
  return bars.at(-1 - lookback[period])?.close;
}

export function themeReturn(bars: readonly ThemeQuote[] | undefined, period: ThemePeriod, date: string) {
  const latest = bars?.at(-1);
  if (!bars || !latest || latest.date !== date || !Number.isFinite(latest.close) || latest.close <= 0) return undefined;
  const start = periodStart(bars, latest, period);
  return start !== undefined && Number.isFinite(start) && start > 0 ? (latest.close - start) / start : undefined;
}

const byPerformance = (a: number | undefined, b: number | undefined) => {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return b - a;
};

export function rankThemes(baskets: readonly ThemeBasket[], quotes: ThemeQuotes, period: ThemePeriod) {
  const date = Object.values(quotes).reduce((latest, bars) => {
    const date = bars.at(-1)?.date ?? '';
    return date > latest ? date : latest;
  }, '');

  return baskets.map(basket => {
    const members = [...new Set(basket.symbols)].map(symbol => ({ symbol, change: themeReturn(quotes[symbol], period, date) }))
      .sort((a, b) => byPerformance(a.change, b.change) || a.symbol.localeCompare(b.symbol));
    const returns = members.flatMap(member => member.change === undefined ? [] : [member.change]);
    // The preview has no thematic benchmark feed. Use equal weights for constituents with prices.
    const change = returns.length ? returns.reduce((sum, value) => sum + value, 0) / returns.length : undefined;
    return { ...basket, members, change };
  }).sort((a, b) => byPerformance(a.change, b.change) || a.name.localeCompare(b.name));
}
