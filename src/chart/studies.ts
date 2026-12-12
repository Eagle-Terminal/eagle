import { movingAverage } from './calc/ma.ts';
import { alignBenchmark, crossovers, rsLine, rsNewHighs } from './calc/rs.ts';
import { groupDailyBars, exchangeChartTime, timeframeStart } from './barAggregation.ts';
import type { Bar } from './barAggregation.ts';
import { sessionLimits } from './intraday.ts';
import type { Timeframe } from './chartSettings.ts';
import { isIntraday } from './timeframes.ts';
import { kmaLines } from './studySettings.ts';
import type { AverageLine, KmaSettings, RsSettings } from './studySettings.ts';
import type { Marker, Pane, Series } from './engine/index.ts';

type Bars = Bar[];

function source(bar: Bars[number], field: AverageLine['source']) {
  switch (field) {
    case 'Open': return bar.open;
    case 'High': return bar.high;
    case 'Low': return bar.low;
    case 'HL2': return (bar.high + bar.low) / 2;
    case 'HLC3': return (bar.high + bar.low + bar.close) / 3;
    case 'OHLC4': return (bar.open + bar.high + bar.low + bar.close) / 4;
    default: return bar.close;
  }
}

export function kmaSeries(settings: KmaSettings, bars: Bars, daily: Bars, timeframe: Timeframe) {
  const tiers = ['5m', '1D', '1W', '1M'] as const;
  const activeTier = isIntraday(timeframe) ? '5m' : timeframe === '1D' || timeframe === '1W' ? timeframe : '1M';
  return tiers.slice(tiers.indexOf(activeTier)).flatMap(tier => {
    const sourceBars = tier === activeTier ? bars : groupDailyBars(daily, tier);
    return kmaLines(settings, tier).flatMap((line, index) => {
      if (!line.on || (tier !== activeTier && !line.lowerTf)) return [];
      const values = movingAverage(line.type, sourceBars.map(bar => source(bar, line.source)), line.period);
      const byBucket = tier === activeTier ? null : new Map(sourceBars.map((bar, i) => [bar.time, values[i]]));
      return [{
        key: `${tier}:${index}`, line,
        data: bars.map((bar, i) => ({ value: byBucket ? byBucket.get(timeframeStart(bar.time, tier)) ?? NaN : values[i] })),
      }];
    });
  });
}

function barsBack(bars: Bars, months: number) {
  if (!bars.length) return 0;
  const from = bars[bars.length - 1].time - months * 30.4375 * 86400;
  let index = bars.length - 1;
  while (index > 0 && bars[index - 1].time >= from) index--;
  return bars.length - 1 - index;
}

export type RsSeries = { pane: Pane; line: Series; first: Series; second: Series };

/** Bar lengths, in seconds, of a crypto pair's intraday chart and of the benchmark's base bars it is compared with. */
export type UtcBenchmark = { step: number; benchStep: number; through?: number };

/**
 * The benchmark close each intraday bar of a crypto pair is compared with: the bars are on the UTC clock, the benchmark's
 * base bars (Regular session) on the New York clock. A bar is compared at its end, an instant, with the newest benchmark
 * bar of the same session already closed then. Outside the Regular session (nights, weekends, holidays, after an early
 * close) there is no value: a gap in the line, until the benchmark trades again. `through`: the time of the last live
 * update; a bar still forming is compared at it, not at its end, so only benchmark bars closed by then count.
 */
export function alignUtcBenchmark(bars: readonly { time: number }[], { step, benchStep, through = Infinity }: UtcBenchmark,
  bench: readonly { time: number; close: number }[]): number[] {
  let j = -1;
  return bars.map(bar => {
    const end = exchangeChartTime(Math.min(bar.time + step, through));
    while (j + 1 < bench.length && bench[j + 1].time + benchStep <= end) j++;
    const day = Math.floor(end / 86_400) * 86_400;
    const limits = sessionLimits(day, 'regular');
    if (!limits || end <= day + limits.start * 60 || end > day + limits.end * 60) return NaN;
    return j >= 0 && bench[j].time >= day + limits.start * 60 ? bench[j].close : NaN;
  });
}

/** `utc`: a crypto pair on an intraday timeframe, compared with the benchmark by instant (alignUtcBenchmark). */
export function updateRsSeries({ pane, line, first, second }: RsSeries, settings: RsSettings, bars: Bars, benchmark: Bars, color: string, width: number,
  utc?: UtcBenchmark) {
  const aligned = utc ? alignUtcBenchmark(bars, utc, benchmark) : alignBenchmark(bars, benchmark);
  const values = rsLine(bars, aligned, barsBack(bars, settings.months), !!utc);
  const [ma1, ma2] = settings.averages;
  const a = ma1.on ? movingAverage(ma1.type, values, ma1.period) : [];
  const b = ma2.on ? movingAverage(ma2.type, values, ma2.period) : [];
  line.applyOptions({ color, lineWidth: width });
  line.setData(values.map((value, i) => ({ value, color: ma1.on && value < a[i] ? settings.down : color })));
  first.applyOptions({ color: ma1.color, visible: ma1.on });
  first.setData(a.map(value => ({ value })));
  second.applyOptions({ color: ma2.color, visible: ma2.on });
  second.setData(b.map(value => ({ value })));

  const markers: Marker[] = [];
  if (settings.newHigh || settings.newHighBeforePrice) {
    const window = barsBack(bars, 12);
    const { rsnh, rsnhbp } = rsNewHighs(bars, values, window, { minBars: Math.min(window, 20) });
    values.forEach((_, index) => {
      if (settings.newHighBeforePrice && rsnhbp[index]) {
        markers.push({ index, position: 'value', shape: 'circle', color: settings.newHighBeforePriceColor, size: 12 });
      } else if (settings.newHigh && rsnh[index]) {
        markers.push({ index, position: 'value', shape: 'circle', color: settings.newHighColor, size: 12 });
      }
    });
  }
  if (ma1.on && settings.crossovers) {
    crossovers(values, a).forEach((side, index) => {
      if (side) markers.push({ index, position: 'value', shape: side === 'up' ? 'triangleUp' : 'triangleDown',
        color: side === 'up' ? color : settings.down, size: 7 });
    });
  }
  line.setMarkers(markers);
  pane.setFills(ma1.on ? [{ upper: line, lower: first, color: color + '40', colorBelow: settings.down + '40' }] : []);
}
