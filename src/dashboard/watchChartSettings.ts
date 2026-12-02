export const watchChartOptions = {
  template: ['Default'],
  style: ['Candles', 'Line', 'Bars'],
  interval: ['5 min', '15 min', '1 h', '1 day', '1 week'],
  range: ['1 month', '3 months', '6 months', '1 year', '5 years'],
  direction: ['Columns', 'Rows'],
  size: ['Small', 'Medium', 'Large'],
} as const;

export type WatchCharts = {
  [K in keyof typeof watchChartOptions]?: typeof watchChartOptions[K][number];
} & { count?: number; favoriteInterval?: boolean; favoriteRange?: boolean;
  favoriteIntervals?: NonNullable<WatchCharts['interval']>[]; favoriteRanges?: NonNullable<WatchCharts['range']>[] };

export function validWatchCharts(value: WatchCharts) {
  const favorites = (values: unknown, choices: readonly string[]) => values === undefined ||
    Array.isArray(values) && values.length <= choices.length && new Set(values).size === values.length && values.every(value => choices.includes(value));
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(watchChartOptions).every(([field, values]) => {
      const choice = value[field as keyof typeof watchChartOptions];
      return choice === undefined || (values as readonly string[]).includes(choice);
    }) &&
    (value.count === undefined || Number.isInteger(value.count) && value.count >= 1 && value.count <= (value.direction === 'Rows' ? 3 : 6)) &&
    favorites(value.favoriteIntervals, watchChartOptions.interval) && favorites(value.favoriteRanges, watchChartOptions.range) &&
    (value.favoriteInterval === undefined || typeof value.favoriteInterval === 'boolean') &&
    (value.favoriteRange === undefined || typeof value.favoriteRange === 'boolean');
}

