import { validTimes, type Market } from '../builder/pineMarket.ts';
import type { Bar as PineBar } from '../builder/series.ts';
import { exchangeInstant, groupDailyBars, nextTimeframeStart, type Bar } from './barAggregation.ts';
import { groupIntraday, intradayBucket, sessionLimits, type SessionMode } from './intraday.ts';
import { isIntraday, timeframeSeconds, type Timeframe } from './timeframes.ts';

export type BuilderPineMarket = {
  symbol: string;
  timeframe: Timeframe;
  bars: readonly Bar[];
  daily: readonly Bar[];
  utc: boolean;
  extended: boolean;
  /** Latest session coverage, in chart seconds. Absent for stored history. */
  liveThrough?: number;
};

const day = 86_400;
export const pineBarLimit = 50_000;

// All New York instruments share the same adjustment for a trading day.
// Retain whole dates (including the year), never a single offset across DST.
const exchangeDays = new Map<number, number>();
function exchangeAdjustment(date: number) {
  const cached = exchangeDays.get(date);
  if (cached !== undefined) return cached;
  const noon = date * day + day / 2;
  const adjustment = exchangeInstant(noon) - noon;
  if (exchangeDays.size >= 8192) exchangeDays.delete(exchangeDays.keys().next().value!);
  exchangeDays.set(date, adjustment);
  return adjustment;
}

// Chart bars use wall-clock seconds in New York (UTC for crypto). Pine uses UTC
// milliseconds and closed intervals. Derive each end from the session calendar:
// using the next trade would bridge market closures and gaps in illiquid symbols.
function convert(series: readonly Bar[], frame: Timeframe, mode: SessionMode): PineBar[] {
  if (series.length > pineBarLimit) throw Error('Pine supports up to 50,000 bars per series.');
  const continuous = mode === 'continuous';
  const intraday = isIntraday(frame);
  const minutes = timeframeSeconds(frame) / 60;
  let cachedDay = NaN, adjustment = 0;
  function instant(seconds: number) {
    if (continuous) return seconds * 1000;
    const date = Math.floor(seconds / day);
    if (cachedDay !== date) {
      cachedDay = date;
      adjustment = exchangeAdjustment(date);
    }
    return (seconds + adjustment) * 1000;
  }
  const bars = series.map(({ time, open, high, low, close, volume }) => {
    let start = time, end: number;
    if (intraday) {
      const bucket = intradayBucket(time, minutes, mode);
      if (!bucket || time !== bucket.start) throw Error('Intraday bars do not match the chart session.');
      end = bucket.end;
    } else {
      const next = nextTimeframeStart(time, frame, continuous);
      if (continuous) end = next;
      else {
        let last = next - day;
        // A grouped bar can be dated on a Monday or the first of a month even
        // when there was no session that day.
        while (start < last && !sessionLimits(start, 'regular')) start += day;
        while (last > start && !sessionLimits(last, 'regular')) last -= day;
        start += 570 * 60;
        end = last + (sessionLimits(last, 'regular')?.end ?? 960) * 60;
      }
    }
    return { date: new Date(time * 1000).toISOString().slice(0, 10), openTime: instant(start),
      closeTime: instant(end) - 1, open, high, low, close, volume };
  });
  validTimes(bars);
  return bars;
}

export function builderPineMarket(input: BuilderPineMarket) {
  const { symbol, timeframe, bars, daily, utc, extended } = input;
  if (!symbol || !bars.length) throw Error('No chart data available.');
  const mode = utc ? 'continuous' : extended ? 'extended' : 'regular';
  const intraday = isIntraday(timeframe);
  const period = intraday ? String(timeframeSeconds(timeframe) / 60) : timeframe;
  const main = { symbol, period, bars: convert(bars, timeframe, mode) };
  function aggregate(key: string) {
    if (/^\d+$/.test(key)) {
      const step = Number(key);
      if (intraday && step % Number(period) === 0) {
        return convert(groupIntraday(bars, step, mode), `${step}m`, mode);
      }
    } else {
      const target = (/^[DWM]$/.test(key) ? '1' + key : key) as Timeframe;
      const days = timeframe === '1D' ? bars : daily;
      if (days.length) return convert(groupDailyBars(days, target, utc), target, mode);
    }
    throw Error('No ' + key + ' data for ' + symbol + ' in the loaded chart history.');
  }
  const frames = new Map<string, PineBar[]>();
  const market: Market = {
    symbol, period, feeds: [main],
    liveThrough: input.liveThrough === undefined ? undefined :
      (utc ? input.liveThrough : exchangeInstant(input.liveThrough)) * 1000,
    localFrame(key) {
      let frame = frames.get(key);
      if (!frame) {
        if (frames.size >= 8) frames.delete(frames.keys().next().value!);
        frames.set(key, frame = aggregate(key));
      }
      return frame;
    },
  };
  return { bars: main.bars, market };
}
