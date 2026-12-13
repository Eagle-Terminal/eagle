import { groupDailyBars, timeframeStart } from '../barAggregation.ts';
import type { Bar } from '../barAggregation.ts';
import type { Timeframe } from '../timeframes.ts';
import { atr } from './atr.ts';
import { highest, lowest } from './ma.ts';

export const pivotMethods = ['Traditional', 'Fibonacci', 'Woodie', 'Classic', 'DM', 'Camarilla'] as const;
export const pivotPeriods = ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Yearly'] as const;
export const pivotTimeframes = ['1D', '1W', '1M', '3M', '12M'] as const;
const DAY = 86400;
const OPEN = 9.5 * 3600;

export function standardPivots(method: string, previous: Bar, currentOpen: number): Record<string, number> {
  const { high: h, low: l, close: c, open: o } = previous;
  const span = h - l;
  const p = (h + l + c) / 3;
  const r1 = 2 * p - l, s1 = 2 * p - h;
  switch (method) {
    case 'Fibonacci':
      return { P: p, R1: p + 0.382 * span, S1: p - 0.382 * span, R2: p + 0.618 * span, S2: p - 0.618 * span, R3: p + span, S3: p - span };
    case 'Woodie': {
      const pivot = (h + l + 2 * currentOpen) / 4;
      const r3 = h + 2 * (pivot - l), s3 = l - 2 * (h - pivot);
      return { P: pivot, R1: 2 * pivot - l, S1: 2 * pivot - h, R2: pivot + span, S2: pivot - span,
        R3: r3, S3: s3, R4: r3 + span, S4: s3 - span };
    }
    case 'Classic':
      return { P: p, R1: r1, S1: s1, R2: p + span, S2: p - span, R3: p + 2 * span, S3: p - 2 * span, R4: p + 3 * span, S4: p - 3 * span };
    case 'DM': {
      const sum = c === o ? h + l + 2 * c : c > o ? 2 * h + l + c : h + 2 * l + c;
      return { P: sum / 4, R1: sum / 2 - l, S1: sum / 2 - h };
    }
    case 'Camarilla': {
      const r5 = l > 0 ? h / l * c : NaN;
      const mov = span * 1.1;
      return { P: p, R1: c + mov / 12, S1: c - mov / 12, R2: c + mov / 6, S2: c - mov / 6,
        R3: c + mov / 4, S3: c - mov / 4, R4: c + mov / 2, S4: c - mov / 2, R5: r5, S5: 2 * c - r5 };
    }
    default:
      return { P: p, R1: r1, S1: s1, R2: p + span, S2: p - span, R3: h + 2 * (p - l), S3: l - 2 * (h - p),
        R4: 3 * p + h - 3 * l, S4: 3 * p - 3 * h + l, R5: 4 * p + h - 4 * l, S5: 4 * p - 4 * h + l };
  }
}

export function periodLevels(bars: Bar[], daily: Bar[], period: Timeframe,
  values: (previous: Bar, current: Bar, i: number, periods: Bar[]) => Record<string, number>,
  periodsToShow: number,
  atRegularOpen = false,
) {
  const aggregates = groupDailyBars(daily, period);
  const byTime = new Map(aggregates.map((item, i) => [item.time, i]));
  const firstOpens = new Map<number, number>();
  if (atRegularOpen) for (const day of daily) {
    const time = timeframeStart(day.time, period);
    if (!firstOpens.has(time)) firstOpens.set(time, day.time + OPEN);
  }
  const output: { from: number; to: number; levels: Record<string, number> }[] = [];
  let from = 0;
  while (from < bars.length) {
    const time = timeframeStart(bars[from].time, period);
    let end = from + 1;
    while (end < bars.length && timeframeStart(bars[end].time, period) === time) end++;
    const index = byTime.get(time);
    const start = firstOpens.get(time);
    let first = from;
    if (start !== undefined) while (first < end && bars[first].time < start) first++;
    if (index && index >= aggregates.length - periodsToShow && first < end) output.push({
      from: first, to: end - 1, levels: values(aggregates[index - 1], aggregates[index], index, aggregates),
    });
    from = end;
  }
  return output;
}

export function openingRanges(bars: Bar[], minutes: readonly Bar[], duration: number, sessions: number) {
  const ranges = new Map<number, { high: number; low: number; bars: number }>();
  const end = OPEN + duration * 60;
  for (const bar of minutes) {
    const day = Math.floor(bar.time / DAY) * DAY;
    if (bar.time < day + OPEN || bar.time >= day + end) continue;
    const range = ranges.get(day);
    ranges.set(day, { high: Math.max(range?.high ?? -Infinity, bar.high), low: Math.min(range?.low ?? Infinity, bar.low), bars: (range?.bars ?? 0) + 1 });
  }
  const recent = new Set([...ranges.keys()].slice(-sessions));
  const output: { from: number; to: number; levels: Record<string, number> }[] = [];
  let from = 0;
  while (from < bars.length) {
    const day = Math.floor(bars[from].time / DAY) * DAY;
    let next = from + 1;
    while (next < bars.length && bars[next].time < day + DAY) next++;
    const range = ranges.get(day);
    // On large bars the line starts at the first bar wholly after the opening range.
    while (from < next && bars[from].time < day + end) from++;
    if (range?.bars === duration && recent.has(day) && from < next) output.push({
      from, to: next - 1, levels: { High: range.high, Low: range.low, Mid: (range.high + range.low) / 2 },
    });
    from = next;
  }
  return output;
}

export function atrReferenceLevels(bars: Bar[], daily: Bar[], period: Timeframe, length: number, multiplier: number, history: number, intraday = false) {
  const averages = atr(groupDailyBars(daily, period), length);
  return periodLevels(bars, daily, period, (_, current, i) => ({
    Open: current.open, Upper: current.open + averages[i - 1] * multiplier, Lower: current.open - averages[i - 1] * multiplier,
  }), history, intraday);
}

/** Counts confirmed closes through distinct consolidations and resets after a drawdown from the peak close. */
export function baseCount(bars: Bar[], period: number, minDepth: number, maxDepth: number, reset: number) {
  const upper = highest(bars.map(bar => bar.high), period);
  const lower = lowest(bars.map(bar => bar.low), period);
  let total = 0, lastBreak = -1, peak = 0;
  return bars.map((bar, i) => {
    peak = Math.max(peak, bar.close);
    if (total && bar.close <= peak * (1 - reset / 100)) {
      total = 0;
      lastBreak = i;
      peak = bar.close;
    }
    const ceiling = upper[i - 1], floor = lower[i - 1];
    const depth = 100 * (ceiling - floor) / ceiling;
    const breakout = i >= period && i - period > lastBreak && depth >= minDepth && depth <= maxDepth && bar.close > ceiling;
    if (breakout) {
      if (!total) peak = bar.close;
      total++;
      lastBreak = i;
    }
    return { total, breakout, ceiling };
  });
}
