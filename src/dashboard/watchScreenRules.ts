import { INDICATORS, newIndicator } from '../chart/chartSettings.ts';
import type { IndicatorKind } from '../chart/chartSettings.ts';
import { ema, sma } from '../chart/calc/ma.ts';
import { calculateTechnical } from '../chart/technicalStudies.ts';
import { technicalDefinition } from '../chart/technicalCatalog.ts';
import type { Bar } from '../chart/barAggregation.ts';
import type { MarketData } from './marketData.ts';
import { compileWatchFormula } from './watchFormula.ts';

export const SCAN_OPERATORS = ['>', '>=', '<', '<=', '==', '!='] as const;
export type ScanOperator = typeof SCAN_OPERATORS[number];
export type ScanField = `metric:${string}` | `fundamental:${string}` | `indicator:${string}`;
export type ScanRule = {
  field: ScanField;
  operator: ScanOperator;
  mode: 'value' | 'metric' | 'calculation' | 'code';
  value: string;
} | { field?: undefined; operator?: undefined; mode: 'code'; value: string };

type Lookup = (name: string) => number | boolean | undefined;
const chartOnly = new Set([
  'kma', 'rsline', 'standardPivots', 'openingRange', 'visibleProfile', 'fixedProfile', 'levels',
  'sessionProfile', 'priceLabels', 'marketTrend', 'marketCycle', 'trendTemplate', 'candlePatterns',
  'breakouts', 'navigator', 'basePivots', 'rmvPivots',
]);
const volumeStudies = new Set(['vwma', 'obv', 'cmf', 'chaikin', 'vwap', 'avwap', 'udVolume', 'evol']);
const closeStudies = new Set(['dema', 'tema', 'hma', 'alma', 'wma', 'stochRsi', 'tsi', 'connorsRsi', 'bbWidth', 'bbPercent', 'rsi', 'macd', 'bb', 'guppy', 'roc']);
const fundamentalScale: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };
const mainOutput: Readonly<Record<string, string>> = { dmi: 'adx', bb: 'mid', keltner: 'mid', donchian: 'mid', yearhl: 'high' };

export const canScanIndicator = (kind: string) => !chartOnly.has(kind);
export const validScanField = (field: unknown): field is ScanField =>
  typeof field === 'string' && field.length <= 95 && /^(?:metric|indicator):[A-Za-z_][A-Za-z_0-9]*$|^fundamental:.+$/.test(field);

export function validScanRule(rule: ScanRule): boolean {
  if (!rule || typeof rule.value !== 'string' || !rule.value.trim() || rule.value.length > 240) return false;
  if (rule.field === undefined) return rule.operator === undefined && rule.mode === 'code' && Boolean(compileWatchFormula(rule.value));
  if (!validScanField(rule.field) || !SCAN_OPERATORS.includes(rule.operator)) return false;
  switch (rule.mode) {
    case 'value': return Number.isFinite(Number(rule.value));
    case 'metric': return validScanField(rule.value);
    case 'calculation':
    case 'code': return Boolean(compileWatchFormula(rule.value));
    default: return false;
  }
}

function numericFundamental(value: string | number | undefined): number | undefined {
  if (typeof value !== 'string') return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  const match = /^([+-]?\d+(?:[.,]\d+)?)\s*([KMBT%×])?$/i.exec(value.trim());
  if (!match) return undefined;
  const scale = fundamentalScale[match[2]?.toUpperCase() ?? ''] ?? 1;
  return Number(match[1].replace(',', '.')) * scale;
}

function dailyBars(data: MarketData, ticker: string): Bar[] {
  const provided = data.priceBars?.[ticker]?.daily;
  if (provided?.length) {
    return [...provided].sort((a, b) => a.time - b.time).map(bar => ({
      time: Math.abs(bar.time) >= 1e11 ? bar.time / 1000 : bar.time, close: bar.close,
      open: bar.open ?? NaN, high: bar.high ?? NaN, low: bar.low ?? NaN, volume: bar.volume ?? NaN,
    }));
  }
  return Object.entries(data.priceHistory?.[ticker] ?? {}).sort(([a], [b]) => a.localeCompare(b))
    .map(([date, close]) => ({ time: Date.parse(date) / 1000, close, open: NaN, high: NaN, low: NaN, volume: NaN }));
}

function indicatorValue(kind: IndicatorKind, bars: Bar[]) {
  if (!bars.length || !canScanIndicator(kind)) return undefined;
  if (kind === 'volume') return bars.at(-1)?.volume;
  const indicator = newIndicator(kind, kind);
  if (kind === 'sma' || kind === 'ema') return (kind === 'sma' ? sma : ema)(bars.map(bar => bar.close), indicator.period).at(-1);
  if (volumeStudies.has(kind) && !Number.isFinite(bars.at(-1)?.volume)) return undefined;
  if (!closeStudies.has(kind) && !bars.some(bar => Number.isFinite(bar.high) && Number.isFinite(bar.low))) return undefined;
  const output = calculateTechnical(indicator, bars, '1D');
  const index = bars.length - 1;
  const primary = output.lines.find(line => line.key === (mainOutput[kind] ?? 'main')) ?? output.lines[0];
  return output.readout?.(index)[0]?.value ?? primary?.data[index]?.value;
}

export function scanValues(data: MarketData, ticker: string, lookup: Lookup) {
  let history: Bar[] | undefined;
  const cache = new Map<ScanField, number | boolean | undefined>();
  const bars = () => history ??= dailyBars(data, ticker);

  function field(key: ScanField): number | boolean | undefined {
    if (cache.has(key)) return cache.get(key);
    const separator = key.indexOf(':');
    const type = key.slice(0, separator), name = key.slice(separator + 1);
    const indicator = type === 'indicator' ? INDICATORS.find(item => item.id === name) : undefined;
    const value = type === 'metric' ? lookup(name) ?? (name === 'PRICE' ? bars().at(-1)?.close : undefined) :
      type === 'fundamental' ? numericFundamental(data.fundamentals?.[ticker]?.[name]) :
      indicator && !technicalDefinition(name)?.intradayOnly ?
        (indicator.id === 'volume' ? lookup('VOLUME') ?? indicatorValue(indicator.id, bars()) : indicatorValue(indicator.id, bars())) : undefined;
    const result = typeof value === 'number' && !Number.isFinite(value) ? undefined : value;
    cache.set(key, result);
    return result;
  }

  return {
    field,
    formula(name: string) {
      const current = lookup(name);
      if (current !== undefined) return current;
      if (name === 'PRICE') return field('metric:PRICE');
      const indicator = INDICATORS.find(item => item.short.toUpperCase() === name);
      return indicator ? field(`indicator:${indicator.id}`) : undefined;
    },
  };
}

export function compileScanRuleResult(rule: ScanRule) {
  const compare = rule.operator && compileWatchFormula(`LEFT ${rule.operator} RIGHT`);
  const expression = rule.mode === 'calculation' || rule.mode === 'code' ? compileWatchFormula(rule.value) : undefined;
  const value = rule.mode === 'value' ? Number(rule.value) : undefined;
  return (values: ReturnType<typeof scanValues>) => {
    const left = rule.field ? values.field(rule.field) : undefined;
    const right = rule.mode === 'metric' && validScanField(rule.value) ? values.field(rule.value) :
      expression ? expression(name => name === 'VALUE' && rule.field ? left : values.formula(name)) : value;
    if (rule.mode === 'code' && typeof right === 'boolean') return right;
    const result = compare?.(name => name === 'LEFT' ? left : right);
    return typeof result === 'boolean' ? result : undefined;
  };
}

export function compileScanRule(rule: ScanRule) {
  const evaluate = compileScanRuleResult(rule);
  return (values: ReturnType<typeof scanValues>) => evaluate(values) === true;
}
