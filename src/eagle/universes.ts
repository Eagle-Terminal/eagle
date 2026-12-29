import { CRYPTO_PAIRS, HISTORY_SEARCH } from '../chart/historyUniverse.ts';
import type { Snapshots } from './extension.ts';

type IndexField = 'sp500' | 'nasdaq100' | 'dowJones' | 'russell2000';
/** Os quatro níveis do GICS, do mais amplo ao mais estreito. */
export const CLASSIFICATION_LEVELS = ['sector', 'industryGroup', 'industry', 'subIndustry'] as const;
export type ClassificationLevel = typeof CLASSIFICATION_LEVELS[number];
type Classification = Partial<Record<ClassificationLevel, string>> & Partial<Record<IndexField, 0 | 1>>;
export type UniverseDirectory = Record<string, Classification>;
export type UniverseSelection = string | readonly string[];
export type LinkedWatchlist = {
  name: string;
  symbols: readonly string[];
  missing?: number;
  excluded?: number;
  unresolved?: number;
  unavailable?: string;
};
export type UniverseOptions = {
  catalog?: readonly string[];
  watchlists?: readonly LinkedWatchlist[];
  directory?: UniverseDirectory;
  companies?: UniverseDirectory;
  members?: readonly { symbol: string; sector?: string | null; industry?: string | null }[];
  snapshots?: Snapshots;
  asOf?: string;
};
type UniverseResult = {
  symbols: string[];
  status: 'complete' | 'partial' | 'unavailable';
  // Coverage of the selection inputs, not the number of stocks passing a filter.
  total: number;
  covered: number;
  missing: number;
  reason?: string;
};

const aliases = new Map<string, string>();
for (const { ticker, alias } of HISTORY_SEARCH) if (alias) aliases.set(alias, ticker);
for (const [ticker, pair] of CRYPTO_PAIRS) aliases.set(pair, ticker);
export function universeTicker(value: string) {
  const symbol = value.trim().toUpperCase();
  return aliases.get(symbol) ?? symbol;
}
const all = new Set(HISTORY_SEARCH.map(item => item.ticker));
const securities = new Set([...all].filter(ticker => !CRYPTO_PAIRS.has(ticker)));
const indexes = new Map<string, IndexField>([
  ['SP500', 'sp500'], ['SPX', 'sp500'], ['LAB10009', 'sp500'],
  ['NASDAQ100', 'nasdaq100'], ['NDX', 'nasdaq100'], ['LAB10010', 'nasdaq100'],
  ['DOWJONES', 'dowJones'], ['DJIA', 'dowJones'], ['LAB20019', 'dowJones'],
  ['RUSSELL2000', 'russell2000'], ['RUT', 'russell2000'], ['LAB20020', 'russell2000'],
]);

function classification(selection: string) {
  const group = /^(sector|industry):(.+)$/i.exec(selection);
  if (group && group[2].trim()) {
    const field = group[1].toLowerCase() === 'sector' ? 'sector' : 'industry';
    return { field, match: group[2].trim().toLowerCase() } as const;
  }
  const index = selection.replace(/^index:/i, '').toUpperCase().replace(/[\s&_-]/g, '');
  const field = indexes.get(index);
  return field && { field, match: 1 } as const;
}

export function needsUniverseDirectory(selection: UniverseSelection) {
  return typeof selection === 'string' && !!classification(selection.trim());
}

function result(symbols: string[], total: number, covered: number, reason?: string): UniverseResult {
  const missing = total - covered;
  const status = !covered && reason ? 'unavailable' : missing ? 'partial' : 'complete';
  return { symbols, status, total, covered, missing, ...(reason ? { reason } : {}) };
}

// Local membership only. A sector ETF, a benchmark or a similarly named custom
// watchlist cannot prove that a company belongs to an index.
export function resolveUniverse(selection: UniverseSelection, options: UniverseOptions = {}): UniverseResult {
  // An injected catalog may contain user-defined CSV symbols. Keep the actual
  // source key for lookups, using the exchange spelling only as a fallback.
  const catalog = options.catalog ? new Set(options.catalog.filter(Boolean)) : all;
  const aliases = options.catalog && new Map(options.catalog.map(symbol => [universeTicker(symbol), symbol]));
  const keyOf = (value: string) => catalog.has(value) ? value : aliases?.get(universeTicker(value)) ?? universeTicker(value);
  function explicit(values: readonly string[], missing = 0) {
    const unique = new Set(values.map(keyOf));
    const symbols = [...unique].filter(symbol => catalog.has(symbol));
    const total = unique.size + missing;
    return result(symbols, total, symbols.length, symbols.length < total ? 'Symbols outside the Eagle catalog.' : undefined);
  }
  if (Array.isArray(selection)) return explicit(selection);
  if (typeof selection !== 'string' || !selection.trim()) return result([], 0, 0, 'Invalid universe.');
  const name = selection.trim();
  if (/^(all|todos|watchlist:todos)$/i.test(name)) return result([...catalog], catalog.size, catalog.size);
  const filter = classification(name);
  if (!filter) {
    const key = name.replace(/^watchlist:/i, '').trim();
    const lists = options.watchlists ?? [];
    const exact = lists.filter(list => list.name.trim() === key);
    const matches = exact.length ? exact : lists.filter(list => list.name.trim().toLowerCase() === key.toLowerCase());
    if (matches.length !== 1) return result([], 0, 0, matches.length ? 'Ambiguous watchlist name.' : 'Universe not found.');
    const list = matches[0];
    if (list.unavailable) return result([], 0, 0, list.unavailable);
    const members = explicit(list.symbols, list.missing);
    const { excluded = 0, unresolved = 0 } = list;
    return result(members.symbols, members.total + excluded + unresolved, members.covered + excluded,
      unresolved ? 'Some watchlist filters could not be evaluated.' : members.reason);
  }

  const eligible = catalog === all ? securities : new Set([...catalog].filter(ticker => !CRYPTO_PAIRS.has(universeTicker(ticker))));
  const values = new Map<string, string | number>();
  const { field, match } = filter;
  function record(symbol: string, value: unknown) {
    const ticker = keyOf(symbol);
    if (!eligible.has(ticker)) return;
    if (typeof match === 'string') {
      if (typeof value === 'string' && value.trim()) values.set(ticker, value.trim().toLowerCase());
    } else if (value === 1 || value === 0 || typeof value === 'boolean') values.set(ticker, Number(value));
  }
  // Merge one field at a time. Never interpret a missing flag as false.
  for (const [symbol, row] of Object.entries(options.directory ?? {})) record(symbol, row?.[field]);
  if (field === 'sector' || field === 'industry') {
    for (const row of options.members ?? []) record(row.symbol, row[field]);
    for (const [symbol, row] of Object.entries(options.companies ?? {})) record(symbol, row?.[field]);
  }
  for (const [symbol, snapshot] of Object.entries(options.snapshots ?? {})) {
    if (!options.asOf || options.asOf === snapshot.asOf) record(symbol, snapshot.values[field]);
  }
  if (!values.size) return result([], eligible.size, 0, 'No classification data for this universe.');
  const symbols = [...eligible].filter(symbol => values.get(symbol) === match);
  return result(symbols, eligible.size, values.size, values.size < eligible.size ? 'Incomplete classification coverage.' : undefined);
}
