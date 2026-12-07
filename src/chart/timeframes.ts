const minutes = [1, 5, 15, 30] as const;
const hours = [1, 2, 4, 6, 8, 12] as const;
export type TimeframeUnit = 'm' | 'h' | 'D' | 'W' | 'M';
export type Timeframe = `${number}${TimeframeUnit}`;

const BUILTIN_IDS: readonly Timeframe[] = [
  ...minutes.map(n => `${n}m` as Timeframe),
  ...hours.map(n => `${n}h` as Timeframe),
  '1D', '2D', '3D', '1W', '2W', '1M', '2M', '3M', '6M', '12M',
];

export const isIntraday = (timeframe: Timeframe) => timeframe.endsWith('m') || timeframe.endsWith('h');
export const timeframeCount = (timeframe: Timeframe) => Number(timeframe.slice(0, -1));
export const timeframeSeconds = (timeframe: Timeframe) => timeframeCount(timeframe) * (timeframe.endsWith('h') ? 3600 : 60);
export const isBuiltinTimeframe = (timeframe: Timeframe) => BUILTIN_IDS.includes(timeframe);

/** Display name and short badge for any valid timeframe, built-in or custom. */
export function timeframeInfo(id: Timeframe): { id: Timeframe; name: string; short: string } {
  const n = timeframeCount(id);
  switch (id.slice(-1)) {
    case 'm': return { id, name: n === 1 ? '1 minute' : `${n} minutes`, short: `${n}min` };
    case 'h': return { id, name: `${n * 60} minutes (${n === 1 ? '1 hour' : `${n} hours`})`, short: `${n * 60}min (${n}h)` };
    case 'D': return { id, name: n === 1 ? 'Daily' : `${n} days`, short: n === 1 ? 'D' : `${n}D` };
    case 'W': return { id, name: n === 1 ? 'Weekly' : `${n} weeks`, short: n === 1 ? 'W' : `${n}W` };
    default: return { id, name: n === 1 ? 'Monthly' : `${n} months`, short: n === 1 ? 'M' : `${n}M` };
  }
}

export const TIMEFRAMES: readonly { id: Timeframe; name: string; short: string }[] = BUILTIN_IDS.map(timeframeInfo);

export const validTimeframe = (value: string): value is Timeframe => /^[1-9]\d{0,2}[mhDWM]$/.test(value);

/** Parse free-form user input (e.g. "45m", "2h", "3d", "2w", "6M", or a bare number of minutes) into a timeframe id. */
export function parseTimeframe(input: string): Timeframe | null {
  const match = /^\s*(\d+)\s*([a-zA-Z]*)\s*$/.exec(input);
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isInteger(n) || n < 1 || n > 999) return null;
  const raw = match[2];
  let unit: TimeframeUnit | undefined;
  if (!raw) unit = 'm';
  else if (raw === 'M' || /^mo(?:nths?)?$/i.test(raw)) unit = 'M';
  else {
    const lower = raw.toLowerCase();
    if (['m', 'min', 'mins', 'minute', 'minutes'].includes(lower)) unit = 'm';
    else if (['h', 'hr', 'hrs', 'hour', 'hours'].includes(lower)) unit = 'h';
    else if (['d', 'day', 'days'].includes(lower)) unit = 'D';
    else if (['w', 'wk', 'wks', 'week', 'weeks'].includes(lower)) unit = 'W';
  }
  if (!unit) return null;
  return `${n}${unit}` as Timeframe;
}
