const minutes = [1, 3, 5, 10, 15, 30, 39, 65, 78, 130, 195] as const;
const hours = [1, 2, 4] as const;
export type Timeframe = `${typeof minutes[number]}m` | `${typeof hours[number]}h` | '1D' | '1W' | '1M' | '3M' | '6M' | '12M';

export const TIMEFRAMES: readonly { id: Timeframe; name: string }[] = [
  ...minutes.map(n => ({ id: `${n}m` as const, name: n === 1 ? '1 minute' : `${n} minutes` })),
  ...hours.map(n => ({ id: `${n}h` as const, name: n === 1 ? '1 hour' : `${n} hours` })),
  { id: '1D', name: 'Daily' }, { id: '1W', name: 'Weekly' }, { id: '1M', name: 'Monthly' },
  { id: '3M', name: '3 months' }, { id: '6M', name: '6 months' }, { id: '12M', name: '12 months' },
];

export const isIntraday = (timeframe: Timeframe) => timeframe.endsWith('m') || timeframe.endsWith('h');
export const timeframeCount = (timeframe: Timeframe) => Number(timeframe.slice(0, -1));
export const timeframeSeconds = (timeframe: Timeframe) => timeframeCount(timeframe) * (timeframe.endsWith('h') ? 3600 : 60);
export const validTimeframe = (value: string): value is Timeframe => TIMEFRAMES.some(timeframe => timeframe.id === value);
