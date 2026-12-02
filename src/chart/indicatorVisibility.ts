import type { Timeframe } from './chartSettings.ts';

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

const intervalParts = {
  '5m': { unit: 'Minutes', count: 5 },
  '1D': { unit: 'Days', count: 1 },
  '1W': { unit: 'Weeks', count: 1 },
  '1M': { unit: 'Months', count: 1 },
} as const satisfies Record<Timeframe, { unit: VisibilityUnit; count: number }>;

export function resolveIndicatorVisibility(visibility?: IndicatorVisibility, legacy?: Timeframe[]): IndicatorVisibility {
  if (visibility) return visibility;
  const enabled = legacy && new Set<VisibilityUnit>(legacy.map(tf => intervalParts[tf].unit));
  const result = {} as IndicatorVisibility;
  for (const unit of visibilityUnits) {
    const [from, to] = limits[unit];
    result[unit] = { on: !enabled || enabled.has(unit), from, to };
  }
  return result;
}

export function visibleInRange(visibility: IndicatorVisibility, timeframe: Timeframe) {
  const { unit, count } = intervalParts[timeframe];
  const { on, from, to } = visibility[unit];
  return on && count >= from && count <= to;
}

export const hasIntervalInUnit = (intervals: readonly Timeframe[], unit: VisibilityUnit) =>
  intervals.some(timeframe => intervalParts[timeframe].unit === unit);

export function validIndicatorVisibility(value?: IndicatorVisibility) {
  return value === undefined || !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === visibilityUnits.length && visibilityUnits.every(unit => {
      const field = value[unit];
      const [min, max] = limits[unit];
      return !!field && typeof field.on === 'boolean' &&
        Number.isInteger(field.from) && Number.isInteger(field.to) && field.from >= min && field.to <= max && field.from <= field.to;
    });
}
