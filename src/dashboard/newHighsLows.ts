import type { CompanyData } from './marketData.ts';

export const MARKET_EXTREME_SESSIONS = 252;
export const extremeLevels = {
  sector: 'Sector', industry: 'Industry', industryGroup: 'Group', subIndustry: 'Sub Industry',
} as const;
export const extremeFilters = {
  price: 'Last $', volume: 'Average 20D Volume M', dollarVolume: 'Average 20D $ Volume $M',
} as const;

export type ExtremeLevel = keyof typeof extremeLevels;
export type ExtremeFilter = keyof typeof extremeFilters;
type Range = [number | null, number | null];
export type ExtremeFilters = Partial<Record<ExtremeFilter, Range>>;
export type NewHighsLowsSettings = { level: ExtremeLevel; view: 'list' | 'chart'; filters: ExtremeFilters };
export type DailyMarketBar = { date: string; high: number; low: number; close: number; volume: number };
// Histories are ordered by trading session, with the latest bar last.
export type DailyMarketHistory = Readonly<Record<string, readonly DailyMarketBar[]>>;
type Extreme = { symbol: string } & Record<ExtremeFilter, number>;

export const defaultNewHighsLows: NewHighsLowsSettings = { level: 'sector', view: 'list', filters: {} };

export function validNewHighsLows(settings: NewHighsLowsSettings) {
  return Boolean(settings && Object.hasOwn(extremeLevels, settings.level) &&
    (settings.view === 'list' || settings.view === 'chart') &&
    settings.filters && typeof settings.filters === 'object' && !Array.isArray(settings.filters) &&
    Object.entries(settings.filters).every(([key, range]) => Object.hasOwn(extremeFilters, key) &&
      Array.isArray(range) && range.length === 2 &&
      range.every(value => value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0)));
}

export function marketExtremes(histories: DailyMarketHistory, filters: ExtremeFilters = {}) {
  const entries = Object.entries(histories);
  const date = entries.reduce((latest, [, bars]) => {
    const last = bars.at(-1)?.date ?? '';
    return last > latest ? last : latest;
  }, '');
  const highs: Extreme[] = [];
  const lows: Extreme[] = [];
  const ranges = Object.entries(filters) as [ExtremeFilter, Range][];
  let hasHistory = false;

  for (const [symbol, bars] of entries) {
    const last = bars.at(-1);
    if (last?.date !== date || bars.length <= MARKET_EXTREME_SESSIONS) continue;
    hasHistory = true;
    const previous = bars.slice(-MARKET_EXTREME_SESSIONS - 1, -1);
    const high = previous.every(bar => bar.high < last.high);
    const low = previous.every(bar => bar.low > last.low);
    if (!high && !low) continue;

    const recent = bars.slice(-20);
    const volumes = recent.reduce((totals, bar) => {
      totals.volume += bar.volume;
      totals.dollarVolume += bar.close * bar.volume;
      return totals;
    }, { volume: 0, dollarVolume: 0 });
    const divisor = recent.length * 1_000_000;
    const item = { symbol, price: last.close, volume: volumes.volume / divisor, dollarVolume: volumes.dollarVolume / divisor };
    if (!ranges.every(([field, [min, max]]) =>
      (min === null || item[field] >= min) && (max === null || item[field] <= max))) continue;
    if (high) highs.push(item);
    if (low) lows.push(item);
  }
  return { highs, lows, hasHistory };
}

export function rankExtremes(items: Extreme[], companies: Record<string, CompanyData> | undefined, level: ExtremeLevel) {
  const categories = new Map<string, string[]>();
  for (const { symbol } of items) {
    const name = companies?.[symbol]?.[level] || 'Unclassified';
    const symbols = categories.get(name);
    if (symbols) symbols.push(symbol);
    else categories.set(name, [symbol]);
  }
  return Array.from(categories, ([name, symbols]) => ({ name, symbols: symbols.sort(), share: 100 * symbols.length / items.length }))
    .sort((a, b) => b.symbols.length - a.symbols.length || a.name.localeCompare(b.name));
}
