import { historySymbolFor } from '../chart/historyUniverse.ts';
import { MAX_QUOTE_FIELDS, MAX_QUOTE_SYMBOLS, MAX_QUOTE_VALUES, type QuoteData, type QuoteDemand } from '../eagle/quoteSpec.ts';
import { metricIdFromFormula, watchAliases, watchMetricId } from '../metrics/formulaKey.ts';
import { simpleWindow } from '../metrics/historyDepth.ts';
import { UNIVERSE_WATCHLIST_ID, watchSourceKey, type MarketData, type WatchScreen, type WatchSource } from './marketData.ts';
import { rewriteWatchField, watchFieldNames } from './watchFormula.ts';
import { watchPriceName } from './watchPriceFields.ts';

export function activeWatchlist(data: MarketData) {
  return data.lists.find(item => item.id === (data.listId ?? UNIVERSE_WATCHLIST_ID)) ??
    data.lists.find(item => item.id === UNIVERSE_WATCHLIST_ID) ?? data.lists[0];
}

// Follow the active source chain once for both the catalog and daily price planners.
// Preview needs the screen's membership only, never the displayed table columns.
export function watchInputs(data: MarketData, preview: boolean) {
  const list = activeWatchlist(data);
  const formulas: string[] = [];
  let needsSeries = !preview && (list?.view === 'charts' || list?.view === 'seasonality');
  if (!preview) for (const column of list?.columns ?? []) {
    if (column.metricKey && !column.formula && metricIdFromFormula(column.metricKey)) formulas.push(column.metricKey);
    if (column.formula) formulas.push(column.formula);
    if (column.booleanFormula) formulas.push(column.booleanFormula);
  }
  function field(key?: string) {
    if (key?.startsWith('metric:')) formulas.push(key.slice(7));
    if (key?.startsWith('indicator:')) needsSeries = true;
  }
  let target: WatchSource | undefined = data.screener ?? (list && { kind: 'list', id: list.id });
  const visited = new Set<string>();
  while (target) {
    const key = watchSourceKey(target);
    if (visited.has(key)) break;
    visited.add(key);
    const items: readonly { id: string; screen?: WatchScreen }[] = target.kind === 'list' ? data.lists : data.folders;
    const screen: WatchScreen | undefined = items.find(item => item.id === target?.id)?.screen;
    if (screen?.condition) formulas.push(screen.condition);
    for (const rule of screen?.rules ?? []) {
      field(rule.field);
      if (rule.mode === 'metric') field(rule.value);
      else if (rule.mode === 'code' || rule.mode === 'calculation') {
        // VALUE in a field rule is the left operand, not another market input.
        formulas.push(rule.field ? rewriteWatchField(rule.value, 'VALUE', '0') : rule.value);
      }
    }
    target = screen?.source;
  }
  return { formulas, needsSeries };
}

// Only fields with matching units and lookbacks can replace the native daily series.
// CHANGE in a Watchlist means percent, ADR is a percentage, and the SDK's absolute
// change and ADR security-type fields have different meanings.
const columns = new Map(Object.entries({
  PRICE: 'price', OPEN: 'open', HIGH: 'high', LOW: 'low', VOLUME: 'volume', PREVIOUS_CLOSE: 'previousClose',
  PCT_D: 'changePct', PCT_WTD: 'changePctWtd', ADR: 'adrPct20d', ATR: 'atr14',
  EMA20: 'ema20', RSI14: 'rsi14',
}));

export type WatchPriceMode = 'dashboard' | 'preview' | readonly string[];

function priceColumns(data: MarketData, mode: WatchPriceMode) {
  const { formulas, needsSeries } = typeof mode === 'string'
    ? watchInputs(data, mode === 'preview') : { formulas: [...mode], needsSeries: false };
  if (needsSeries) return;
  const fields = new Map<string, string>();
  if (typeof mode === 'string' && data.screener && data.screener.direction !== 'all') fields.set('PCT_D', 'changePct');
  const seen = new Set<string>();
  while (formulas.length) {
    for (const token of watchFieldNames(formulas.pop()!)) {
      if (seen.has(token)) continue;
      seen.add(token);
      if (data.customWatchMetrics && Object.hasOwn(data.customWatchMetrics, token)) {
        formulas.push(data.customWatchMetrics[token]);
        continue;
      }
      const name = watchPriceName(token);
      // An alias like RSI must not turn a custom RSI14 into a built-in value.
      if (name !== token && Object.hasOwn(data.customWatchMetrics ?? {}, name)) return;
      // The catalog has its own inputs. A profile column next to PRICE does
      // not require a separate chart history for every row in the table.
      const id = watchMetricId(token);
      if (id) {
        if (id === watchAliases.MARKET_CAP || id === watchAliases.DIVIDEND_YIELD) fields.set('PRICE', 'price');
        if (id === 'LAB-10103') fields.set('PCT_WTD', 'changePctWtd');
        continue;
      }
      const window = simpleWindow(name);
      const field = columns.get(name) ?? (window ? 'sma' + window : undefined);
      if (!field) return;
      fields.set(name, field);
    }
  }
  // Only the dashboard shows the date of the last close for a catalog-only table.
  if (!fields.size && mode === 'dashboard') fields.set('PRICE', 'price');
  return fields;
}

export function pricePlan(data: MarketData, table: readonly string[], series: readonly string[], mode: WatchPriceMode) {
  const fields = table.length ? priceColumns(data, mode) : undefined;
  // An empty projection needs no prices. Undefined means a study requires real bars.
  const rows = fields?.size === 0 ? [] : table;
  const history = new Set(series);
  for (const ticker of rows) {
    if (!fields || data.priceBars?.[ticker]?.daily?.length || data.priceHistory?.[ticker]) history.add(ticker);
  }
  const requested = new Set([...history].flatMap(ticker => historySymbolFor(ticker) ?? []));
  const symbols: string[] = [];
  for (const ticker of rows) {
    const symbol = historySymbolFor(ticker);
    if (!symbol) continue;
    // Keep imported histories on the merge path. An overlapping chart-dependent
    // panel already supplies real bars, even when it uses another ticker spelling.
    if (requested.has(symbol)) history.add(ticker);
    else symbols.push(ticker);
  }
  let demand: QuoteDemand | undefined;
  if (fields && symbols.length) {
    const ids = [...new Set(fields.values())];
    if (ids.length <= MAX_QUOTE_FIELDS && symbols.length <= MAX_QUOTE_SYMBOLS && symbols.length * ids.length <= MAX_QUOTE_VALUES) {
      demand = { symbols, fields: ids, directory: false };
    } else for (const symbol of symbols) history.add(symbol);
  }
  const tickers = [...history];
  const canonical = [...new Set(tickers.flatMap(ticker => historySymbolFor(ticker) ?? []))];
  return { fields, demand, tickers, canonical };
}

export function applyWatchQuotes(saved: MarketData, fields?: Map<string, string>, quotes?: QuoteData) {
  if (!fields || !quotes?.rows.length) return saved;
  const watchMetrics = { ...saved.watchMetrics };
  for (const { symbol, values } of quotes.rows) {
    const quote: Record<string, number> = {};
    for (const [name, id] of fields) {
      const value = values[id];
      if (typeof value === 'number' && Number.isFinite(value)) quote[name] = value;
    }
    if (Object.keys(quote).length) watchMetrics[symbol] = { ...quote, ...watchMetrics[symbol] };
  }
  return { ...saved, watchMetrics };
}
