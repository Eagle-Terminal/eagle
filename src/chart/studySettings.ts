import { MARKET_NEGATIVE, MARKET_POSITIVE } from '../appearance.ts';
export const MA_TYPES = ['SMA', 'EMA', 'WMA'] as const;
export const MA_SOURCES = ['Close', 'Open', 'High', 'Low', 'HL2', 'HLC3', 'OHLC4'] as const;
export const RS_BENCHMARKS = ['SPY', 'QQQ', 'IWM', 'DIA'] as const;
export const RS_PERIODS = [1, 3, 6, 9, 12] as const;

export type AverageType = typeof MA_TYPES[number];
export type AverageSource = typeof MA_SOURCES[number];
export type AverageLine = {
  on: boolean; period: number; type: AverageType; source: AverageSource; color: string; lowerTf: boolean; behindPrice: boolean;
};
export type KmaSettings = {
  lines: Record<'1D' | '1W' | '1M', AverageLine[]> & { '5m'?: AverageLine[] }; axisBadges: boolean;
};
export type RsSettings = {
  benchmark: typeof RS_BENCHMARKS[number]; months: typeof RS_PERIODS[number];
  averages: [AverageLine, AverageLine]; newHigh: boolean; newHighBeforePrice: boolean; crossovers: boolean;
  offset?: number; down: string; newHighColor: string; newHighBeforePriceColor: string;
};

function line(period: number, type: AverageType, color: string, on = true): AverageLine {
  return { on, period, type, color, source: 'Close', lowerTf: false, behindPrice: false };
}

const cyan = '#67e8f9', gold = '#facc15', red = '#ef4444', orange = '#f97316', green = '#16a34a', purple = '#a78bfa';

function intradayLines() {
  return [line(8, 'SMA', cyan), line(21, 'EMA', gold), line(50, 'SMA', red), line(150, 'SMA', orange), line(200, 'SMA', green)];
}

export function kmaLines(settings: KmaSettings, timeframe: keyof KmaSettings['lines']) {
  return settings.lines[timeframe] ?? intradayLines();
}

export function defaultKma(): KmaSettings {
  return { axisBadges: true, lines: {
    '5m': intradayLines(),
    '1D': [line(8, 'SMA', cyan), line(10, 'SMA', purple, false), line(20, 'EMA', gold), line(23, 'SMA', purple, false),
      line(50, 'SMA', red), line(150, 'SMA', orange), line(200, 'SMA', green)],
    '1W': [line(10, 'SMA', cyan), line(20, 'EMA', gold), line(50, 'SMA', red), line(150, 'SMA', orange), line(200, 'SMA', green)],
    '1M': [line(3, 'SMA', cyan), line(5, 'SMA', purple, false), line(10, 'SMA', purple, false), line(15, 'SMA', red), line(20, 'SMA', purple, false)],
  } };
}

export function defaultRs(): RsSettings {
  return {
    benchmark: 'SPY', months: 12, averages: [line(21, 'EMA', '#f59e0b'), line(50, 'SMA', '#8b5cf6', false)],
    newHigh: true, newHighBeforePrice: true, crossovers: true,
    down: MARKET_NEGATIVE, newHighColor: MARKET_POSITIVE, newHighBeforePriceColor: '#ec4899',
  };
}

const flag = (value: boolean) => typeof value === 'boolean';
const color = (value: string) => typeof value === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value);

function validLine(value: AverageLine) {
  return !!value && Number.isSafeInteger(value.period) && value.period > 0 && MA_TYPES.includes(value.type) &&
    MA_SOURCES.includes(value.source) && color(value.color) && [value.on, value.lowerTf, value.behindPrice].every(flag);
}

export function validKma(value: KmaSettings | undefined) {
  if (!value?.lines || !flag(value.axisBadges)) return false;
  if (value.lines['5m'] !== undefined && (!Array.isArray(value.lines['5m']) || !value.lines['5m'].every(validLine))) return false;
  return (['1D', '1W', '1M'] as const).every(tf => Array.isArray(value.lines[tf]) && value.lines[tf].every(validLine));
}

export function validRs(value: RsSettings | undefined) {
  return !!value && RS_BENCHMARKS.includes(value.benchmark) && RS_PERIODS.includes(value.months) &&
    (value.offset === undefined || Number.isInteger(value.offset) && value.offset >= 0 && value.offset <= 200) &&
    Array.isArray(value.averages) && value.averages.length === 2 && value.averages.every(validLine) &&
    [value.newHigh, value.newHighBeforePrice, value.crossovers].every(flag) &&
    [value.down, value.newHighColor, value.newHighBeforePriceColor].every(color);
}
