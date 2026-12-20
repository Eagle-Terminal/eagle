import type { Bar } from '../chart/barAggregation.ts';
import { day, finite, isoDate, type MetricInputs } from '../metrics/inputs.ts';
import { watchMetricId } from '../metrics/formulaKey.ts';
import { createMarket, marketFields, marketRowScanner, quoteReaders, type Query } from './market.ts';
import { extraMetrics } from './metricFields.ts';
import { profileFields } from './quoteSpec.ts';
import { resolveField } from './registry.ts';

type Value = number | string | null;
export type BatchRow = Record<string, Value>;
const warmUp = 300;
const maxDepth = 367;

const quoteBars = {
  price: 1, open: 1, high: 1, low: 1, volume: 1, previousClose: 2, change: 2, changePct: 2,
  avgVolume20: 21, relativeVolume20: 21, sma20: 20, sma50: 50, sma200: 200, rsi14: warmUp, ema20: warmUp,
} satisfies Record<keyof typeof quoteReaders, number>;

// Daily OHLCV only. Keep the recursive indicators' warm-up independent of the
// minimum number of bars needed for their first defined value.
const depth = new Map<string, number>(Object.entries(quoteBars));
depth.set('symbol', 0);
for (const name of profileFields) depth.set(name, 0);
for (const name of ['high52w', 'low52w', 'stageAnalysis']) depth.set(name, maxDepth);
depth.set('atr14', warmUp);
for (const { id } of extraMetrics) {
  // Multi-year returns, a benchmark, intraday volume and session VWAP require
  // data outside the daily batch. Do not silently substitute shorter windows.
  if (/^(beta|rs[A-Z]|runRate|changePct(?:18m|[2-5]y)$)/.test(id) || /vwap/i.test(id)) continue;
  const days = /^(?:change(?:Pct)?|avgVolume|relativeVolume|volumeVs|volumeAbove|avgDollarVolume|upDownVolume)(\d+)d$/.exec(id);
  const fixed = /^(?:priceVsSma|adr(?:Pct)?)(\d+)d$/.exec(id);
  if (days) depth.set(id, Number(days[1]) + 1);
  else if (fixed) depth.set(id, Number(fixed[1]));
  else if (/^(?:dcr|dollarVolume|openAt|change(?:Pct)?From(?:Open|High|Low))/.test(id)) depth.set(id, 1);
  else if (/^(?:gap|unfilledGap|close(?:Above|Below)|high(?:Above|Below)|low(?:Above|Below))/.test(id)) depth.set(id, 2);
  else if (/^change(?:Pct)?(?:Wtd|FromWeekOpen)$/.test(id)) depth.set(id, 15);
  else if (/^(?:atr|priceVsEma|previousRange.*Atr)/.test(id)) depth.set(id, warmUp);
  else depth.set(id, maxDepth);
}

// Avoid watchlist shorthands that have a different Registry meaning (CHANGE,
// ADR). Use PCT_D for the percentage and adrPct20d for the average daily range.
const aliases = new Map(Object.entries({
  PREVIOUS_CLOSE: 'previousClose', PCT_D: 'changePct', PCT_WTD: 'changePctWtd',
  MA20: 'sma20', MA50: 'sma50', MA200: 'sma200', RSI: 'rsi14', ATR: 'atr14',
}));

export function resolveBatchField(name: string): string {
  if (typeof name !== 'string' || name.length > 256 || !name.trim()) throw Error('Campo de cotação inválido.');
  if (depth.has(name)) return name;
  const key = name.trim().toUpperCase();
  const id = aliases.get(key) ?? resolveField(watchMetricId(key) ?? name);
  if (!depth.has(id)) throw Error('Campo indisponível nas cotações em lote: ' + name + '.');
  return id;
}

export function planBatchMetrics(names: readonly string[]) {
  const fields = new Set<string>(), unsupported = new Set<string>();
  let bars = 0, profile = false;
  for (const name of names) {
    let id: string;
    try { id = resolveBatchField(name); }
    catch { unsupported.add(name); continue; }
    fields.add(id);
    bars = Math.max(bars, depth.get(id)!);
    if (profileFields.has(id)) profile = true;
  }
  return { fields: [...fields], bars, profile, benchmark: false, intraday: false, unsupported: [...unsupported] };
}

const profiles = new Map(marketFields.filter(field => profileFields.has(field.id)).map(field => [field.id, field]));
function profileValue(input: MetricInputs, id: string): Value {
  const field = profiles.get(id)!;
  const value = input.profile?.[id] ?? input.profile?.[field.name];
  if (field.type === 'string') return typeof value === 'string' && value.trim() ? value : null;
  return value === true || value === 1 ? 1 : value === false || value === 0 ? 0 : null;
}

function dailyBars({ bars = [], asOf }: MetricInputs) {
  let end = bars.length;
  if (asOf !== undefined) {
    const time = Date.parse(asOf) / 1000;
    if (!isoDate(asOf) || !finite(time) || day(time) !== asOf) throw Error('Informe asOf em AAAA-MM-DD.');
    while (end && bars[end - 1].time >= time + 86_400) end--;
  }
  return end === bars.length && end <= maxDepth ? bars : bars.slice(Math.max(0, end - maxDepth), end);
}

// Thousands of symbols share the same session dates. Cache just their labels.
const dates = new Map<number, string>();
function sdkBar({ time, open, high, low, close, volume }: Bar) {
  let date = dates.get(time);
  if (!date) {
    if (dates.size >= 1024) dates.clear();
    dates.set(time, date = day(time));
  }
  return { date, openTime: time * 1000, open, high, low, close, volume };
}

const dailyEquivalents = new Map(Object.entries({
  change1d: 'change', changePct1d: 'changePct', avgVolume20d: 'avgVolume20', relativeVolume20d: 'relativeVolume20',
}));

// One immutable snapshot per symbol. A service can retain the projector across
// panels and pages. Only scalar results are memoized, never a second bar cache.
export function createBatchProjector(input: MetricInputs) {
  const bars = dailyBars(input);
  // An unrelated 52-week column must not change the seed of an EMA or RSI.
  const quotes = { bars: bars.length > warmUp ? bars.slice(-warmUp) : bars };
  const values = new Map<string, Value>();
  return (fields: readonly string[]): BatchRow => {
    let candles: ReturnType<typeof sdkBar>[] | undefined;
    let annual: ReturnType<typeof createMarket> | undefined, warm: typeof annual;
    function read(id: string): Value {
      if (id === 'symbol') return input.symbol;
      if (profileFields.has(id)) return profileValue(input, id);
      if (Object.hasOwn(quoteReaders, id)) return quoteReaders[id as keyof typeof quoteReaders](quotes);
      // Only calendar-dependent/extended SDK readers need dated SDK candles.
      candles ??= bars.map(sdkBar);
      const market = depth.get(id) === warmUp && candles.length > warmUp
        ? warm ??= createMarket({ symbol: input.symbol, period: 'D', bars: candles.slice(-warmUp) })
        : annual ??= createMarket({ symbol: input.symbol, period: 'D', bars: candles });
      return market.get(input.symbol, id);
    }
    const row: BatchRow = {};
    for (const field of fields) {
      const resolved = resolveBatchField(field);
      const id = dailyEquivalents.get(resolved) ?? resolved;
      let value = values.get(id);
      if (value === undefined) {
        value = read(id);
        if (typeof value === 'number' && !finite(value)) value = null;
        values.set(id, value);
      }
      row[field] = value;
    }
    return row;
  };
}

export function projectBatchMetrics(input: MetricInputs, fields: readonly string[]) {
  return createBatchProjector(input)(fields);
}

export function batchPage(query: Omit<Query, 'universe'>, rows: readonly BatchRow[]) {
  return batchTable(rows)(query);
}

/** Rows must use the canonical IDs returned by planBatchMetrics and stay immutable across pages. */
export function batchTable(rows: readonly BatchRow[]) {
  return marketRowScanner(rows, resolveBatchField);
}
