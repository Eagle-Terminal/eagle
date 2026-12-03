import { movingAverage } from './calc/ma.ts';
import { alignBenchmark, crossovers, rsLine, rsNewHighs } from './calc/rs.ts';
import { barsForTimeframe, demoBars, timeframeStart } from './demoBars.ts';
import type { Timeframe } from './chartSettings.ts';
import { isIntraday } from './timeframes.ts';
import { kmaLines } from './studySettings.ts';
import type { AverageLine, KmaSettings, RsSettings } from './studySettings.ts';
import type { Marker, Pane, Series } from './engine/index.ts';

type Bars = ReturnType<typeof demoBars>;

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
    const sourceBars = tier === activeTier ? bars : barsForTimeframe(daily, tier);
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

export function updateRsSeries({ pane, line, first, second }: RsSeries, settings: RsSettings, bars: Bars, benchmark: Bars, color: string, width: number) {
  const values = rsLine(bars, alignBenchmark(bars, benchmark), barsBack(bars, settings.months));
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
