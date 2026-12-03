import type { Timeframe } from './chartSettings.ts';
import { timeframeCount } from './timeframes.ts';

const limits = {
  Minutes: [1, 1440],
  Hours: [1, 24],
  Days: [1, 365],
  Weeks: [1, 52],
  Months: [1, 12],
} as const;
export type VisibilityUnit = keyof typeof limits;
export type VisibilityRange = { on: boolean; from: number; to: number };
export type IndicatorVisibility = Record<VisibilityUnit, VisibilityRange>;

export const visibilityUnits = Object.keys(limits) as VisibilityUnit[];
export const visibilityLimits = (unit: VisibilityUnit) => limits[unit];

const unitsBySuffix = { m: 'Minutes', h: 'Hours', D: 'Days', W: 'Weeks', M: 'Months' } as const;
const intervalUnit = (tf: Timeframe) => unitsBySuffix[tf.slice(-1) as keyof typeof unitsBySuffix];

export function resolveIndicatorVisibility(visibility?: IndicatorVisibility, legacy?: Timeframe[]): IndicatorVisibility {
  if (visibility) return visibility;
  const result = {} as IndicatorVisibility;
  for (const unit of visibilityUnits) {
    const [from, to] = limits[unit];
    const saved = legacy?.filter(tf => intervalUnit(tf) === unit).map(timeframeCount);
    result[unit] = saved?.length ? { on: true, from: Math.min(...saved), to: Math.max(...saved) } : { on: !legacy, from, to };
  }
  return result;
}

export function visibleInRange(visibility: IndicatorVisibility, timeframe: Timeframe) {
  const unit = intervalUnit(timeframe);
  const count = timeframeCount(timeframe);
  const { on, from, to } = visibility[unit];
  return on && count >= from && count <= to;
}

export const hasIntervalInUnit = (intervals: readonly Timeframe[], unit: VisibilityUnit) =>
  intervals.some(timeframe => intervalUnit(timeframe) === unit);

export function validIndicatorVisibility(value?: IndicatorVisibility) {
  return value === undefined || !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === visibilityUnits.length && visibilityUnits.every(unit => {
      const field = value[unit];
      const [min, max] = limits[unit];
      return !!field && typeof field.on === 'boolean' &&
        Number.isInteger(field.from) && Number.isInteger(field.to) && field.from >= min && field.to <= max && field.from <= field.to;
    });
}
