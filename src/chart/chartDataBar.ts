import { atrMultiple } from './calc/atr.ts';
import type { Bar } from './barAggregation.ts';

export const DATA_POINTS = {
  open: { label: 'Open', group: 'Price & Volume' },
  high: { label: 'High', group: 'Price & Volume' },
  low: { label: 'Low', group: 'Price & Volume' },
  close: { label: 'Close', group: 'Price & Volume' },
  volume: { label: 'Volume', group: 'Price & Volume' },
  dollarVolume: { label: 'Dollar volume', group: 'Price & Volume' },
  change: { label: 'Price change', group: 'Price & Volume' },
  changePct: { label: 'Price change (%)', group: 'Price & Volume' },
  range: { label: 'High–low range', group: 'Price & Volume' },
  atrMultiple: { label: 'ATR% Multiple from 50-MA', group: 'Technicals' },
} as const;
export type DataPoint = keyof typeof DATA_POINTS;
export const dataPoints = Object.keys(DATA_POINTS) as DataPoint[];
export const ruleOperators = ['>', '≥', '<', '≤', '=', '≠'] as const;
export type DataRule = { operator: typeof ruleOperators[number]; value: string; text?: string; background?: string };
export type DataPointStyle = { label?: string; text?: string; background?: string; rules?: DataRule[] };
export type ChartDataBar = { show: boolean; selected: DataPoint[]; styles?: Partial<Record<DataPoint, DataPointStyle>> };
export const DEFAULT_DATA_BAR: ChartDataBar = { show: true, selected: [] };
export const MAX_DATA_RULES = 3;

const isRecord = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);
const validColor = (value: unknown) => value === undefined || typeof value === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value);
export function validChartDataBar(value?: ChartDataBar) {
  return value === undefined || isRecord(value) && typeof value.show === 'boolean' &&
    Array.isArray(value.selected) && value.selected.every(point => dataPoints.includes(point)) &&
    new Set(value.selected).size === value.selected.length &&
    (value.styles === undefined || isRecord(value.styles) && Object.entries(value.styles).every(([key, style]) =>
      Object.hasOwn(DATA_POINTS, key) && !!style && isRecord(style) &&
      (style.label === undefined || typeof style.label === 'string' && style.label.length <= 70) &&
      validColor(style.text) && validColor(style.background) && (style.rules === undefined ||
        Array.isArray(style.rules) && style.rules.length <= MAX_DATA_RULES && style.rules.every(rule =>
          isRecord(rule) && ruleOperators.includes(rule.operator) && typeof rule.value === 'string' &&
          rule.value.length <= 32 && validColor(rule.text) && validColor(rule.background)))));
}

function ruleNumber(input: string) {
  const match = input.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*([KMBT]?)$/i);
  if (!match) return NaN;
  return Number(match[1]) * 1000 ** (match[2] ? 'KMBT'.indexOf(match[2].toUpperCase()) + 1 : 0);
}

export function matchingRule(value: number, rules: readonly DataRule[] = []) {
  return rules.find(rule => {
    const threshold = ruleNumber(rule.value);
    if (!Number.isFinite(value) || !Number.isFinite(threshold)) return false;
    switch (rule.operator) {
      case '>': return value > threshold;
      case '≥': return value >= threshold;
      case '<': return value < threshold;
      case '≤': return value <= threshold;
      case '=': return value === threshold;
      case '≠': return value !== threshold;
    }
  });
}

export function dataBarValues(bar: Bar, previous?: Bar, atrAtBar?: number): Record<DataPoint, number> {
  const change = previous ? bar.close - previous.close : NaN;
  return { open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume,
    dollarVolume: bar.close * bar.volume, change, changePct: previous?.close ? change / previous.close * 100 : NaN,
    range: bar.high - bar.low, atrMultiple: atrAtBar ?? NaN };
}

export const calculateDataBarATR = (bars: Bar[]) => atrMultiple(bars, { atrLength: 14, maLength: 50 }).multiple;
