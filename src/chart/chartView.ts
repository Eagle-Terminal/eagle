// The visible window of a chart panel, saved apart from its settings (docs/requirements.md, "Gráfico — restauração
// da visão e carga de velas"). Times are chart times: New York wall-clock instants written as UTC seconds.
import type { Chart } from './engine/index.ts';
import type { ManualPriceView, PriceScale } from './engine/core/priceScale.ts';
import type { Indicator, Timeframe } from './chartSettings.ts';
import { isIntraday, timeframeSeconds, validTimeframe } from './timeframes.ts';
import { technicalDefinition } from './technicalCatalog.ts';
import { exchangeChartTime, exchangeInstant, nextTimeframeStart } from './demoBars.ts';

/**
 * A panel's view of one interval. A view with the newest bar on screen (its centre inside the plot) follows it: the
 * bars visible before it and the space after it. A detached view (an older stretch) also stores the time and
 * horizontal position of a visible candle; older saved views without an anchor still restore from their date range.
 * `scale` is the mode of the price scale, with the prices at the bottom and top of a manual one.
 */
export type SavedChartView = {
  symbol: string; interval: Timeframe; follow: boolean; bars: number; offset: number; from: number; to: number;
  anchorTime?: number; anchorPosition?: number;
  scale?: 'auto' | 'manual'; priceLow?: number; priceHigh?: number;
};
/**
 * A view being placed: `carried` for the newest bar carried to another series, `rightAligned` for a switch out of an
 * older stretch, with the bar at `to` against the price axis, `leftAligned` for one before a short history, with its
 * first bar at the left edge of the plot.
 */
export type PlacedView = SavedChartView & { carried?: true; rightAligned?: true; leftAligned?: true };
/** Views of a panel by interval: switching back to an interval restores the zoom it had. */
export type ChartViews = Partial<Record<Timeframe, SavedChartView>>;
/** The window a template may carry: an extent that follows the newest bar. */
export type TemplateView = { bars: number; offset: number };

/** What the history must hold: `bars` bars ending at `end` (a chart time), or at the newest bar when `end` is null. */
export type HistoryNeed = { end: number | null; bars: number };

const MAX_VIEW_BARS = 20_000;
const finite = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

export function validTemplateView(view: TemplateView | undefined) {
  return view === undefined || !!view && finite(view.bars, 1, MAX_VIEW_BARS) && finite(view.offset, 0, 100);
}

export function validChartView(view: SavedChartView, interval?: string) {
  return !!view && typeof view === 'object' && typeof view.symbol === 'string' && view.symbol.length <= 32 &&
    validTimeframe(view.interval) && (interval === undefined || view.interval === interval) && typeof view.follow === 'boolean' &&
    finite(view.bars, 1, MAX_VIEW_BARS) && finite(view.offset, 0, MAX_VIEW_BARS) && finite(view.from, 0, 4_102_444_800) &&
    finite(view.to, view.from, 4_102_444_800) &&
    (view.anchorTime === undefined && view.anchorPosition === undefined ||
      finite(view.anchorTime, view.from, view.to) && finite(view.anchorPosition, 0, 1)) &&
    ((view.scale === undefined || view.scale === 'auto') && view.priceLow === undefined && view.priceHigh === undefined ||
      view.scale === 'manual' && finite(view.priceLow, -1e15, 1e15) && finite(view.priceHigh, -1e15, 1e15) && view.priceHigh! > view.priceLow!);
}

export function validChartViews(views: ChartViews | undefined) {
  return views === undefined || !!views && typeof views === 'object' && !Array.isArray(views) &&
    Object.entries(views).every(([interval, view]) => validChartView(view!, interval));
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The mode of the chart's price scale, with the prices at the bottom and top of a manual one. */
function priceScaleOf(chart: Chart): Pick<SavedChartView, 'scale' | 'priceLow' | 'priceHigh'> {
  const scale = chart.panes?.[0]?.scale;
  if (!scale) return {};
  if (scale.autoScale || !scale.ready) return { scale: 'auto' };
  const { low, high } = scale.priceRange();
  return Number.isFinite(low) && Number.isFinite(high) && high > low ? { scale: 'manual', priceLow: low, priceHigh: high } : { scale: 'auto' };
}

/**
 * The view on screen. `atHead`: the bars shown end at the newest bar of the series (an older stretch loaded on its own
 * does not count as following the newest bar). With the newest bar on screen the view follows it, whatever the space
 * after it. Null before the chart has a width and bars.
 */
export function captureView(chart: Chart, symbol: string, interval: Timeframe, atHead: boolean): SavedChartView | null {
  const ts = chart.timeScale;
  if (!ts.width || !ts.count) return null;
  const slots = ts.width / ts.spacing;
  const last = ts.count - 1;
  // The bars with any part on screen, like the engine's visible range.
  const left = Math.max(0, Math.floor(ts.xToIndex(0) + 0.5));
  const right = Math.ceil(ts.xToIndex(ts.width) - 0.5);
  const follow = atHead && ts.lastCenterVisible();
  // Past the newest loaded bar the time is extrapolated, so a stretch that ends there asks for the bars after it.
  const from = chart.timeAt(Math.min(left, last))!;
  const to = chart.timeAt(follow ? last : Math.max(atHead ? Math.min(right, last) : right, left))!;
  if (follow) {
    const offset = round(Math.max(0, ts.rightOffset));
    return { symbol, interval, follow, bars: round(Math.max(1, slots - offset)), offset, from, to, ...priceScaleOf(chart) };
  }
  const anchor = Math.min(last, Math.max(left, Math.round(ts.xToIndex(ts.width / 2))));
  const anchorPosition = Math.min(1, Math.max(0, ts.indexToX(anchor) / ts.width));
  return { symbol, interval, follow, bars: round(Math.max(1, slots)), offset: 0, from, to: Math.max(from, to),
    anchorTime: chart.timeAt(anchor), anchorPosition, ...priceScaleOf(chart) };
}

/**
 * A saved view opened on a new page (opening the chart or F5): the present, with the configured right margin and the
 * saved zoom (the same number of bar slots across the plot), whatever space or stretch it showed. The price scale
 * comes back separately.
 */
export function openingView(view: SavedChartView, margin: number): SavedChartView {
  const slots = view.follow ? view.bars + view.offset : view.bars;
  const { anchorTime: _time, anchorPosition: _position, ...rest } = view;
  return { ...rest, follow: true, bars: round(Math.max(1, slots - margin)), offset: margin };
}

/** Places a saved view on the bars the chart holds now. Returns false until the chart has a width and bars. */
export function restoreView(chart: Chart, view: PlacedView | TemplateView & { follow?: true }): boolean {
  const ts = chart.timeScale;
  if (!ts.width || !ts.count) return false;
  if (!('from' in view) || view.follow) {
    chart.showLatest(view.bars, view.offset);
    return true;
  }
  if (view.leftAligned) {
    // The first bar at the left edge of the plot, and the bars after it to its right.
    const spacing = Math.min(ts.options.maxBarSpacing, Math.max(ts.options.minBarSpacing, ts.width / view.bars));
    chart.setViewport({ spacing, rightOffset: ts.width / spacing - ts.count });
    return true;
  }
  if (view.rightAligned) {
    const right = chart.indexAtTime(view.to);
    if (right < 0) return false;
    // The bar at `to` against the price axis: its right edge on the right edge of the plot.
    const spacing = Math.min(ts.options.maxBarSpacing, Math.max(ts.options.minBarSpacing, ts.width / view.bars));
    chart.setViewport({ spacing, rightOffset: right - (ts.count - 1) });
    return true;
  }
  if (view.anchorTime !== undefined && view.anchorPosition !== undefined) {
    const index = chart.indexAtTime(view.anchorTime);
    // On partial data, infer the anchor's index from the last visible date until the actual candle arrives.
    const anchorIndex = index >= 0 ? index :
      chart.indexAtTime(view.to) - view.bars * (1 - view.anchorPosition) + 0.5;
    const spacing = Math.min(ts.options.maxBarSpacing, Math.max(ts.options.minBarSpacing, ts.width / view.bars));
    chart.setViewport({ spacing, rightOffset: anchorIndex - (ts.count - 1) - 0.5 + ts.width * (1 - view.anchorPosition) / spacing });
    return true;
  }
  const to = chart.indexAtTime(view.to);
  // With the first visible date loaded, the same dates; otherwise the saved scale ending at the same date.
  if (chart.timeAt(0)! <= view.from && to >= 0) chart.showRange(chart.indexAtTime(view.from - 1) + 1, to);
  else chart.showRange(to - view.bars + 1, to);
  return true;
}

/**
 * Where the chart looks now, to keep it there when bars are added before or after the ones it holds: the zoom, the
 * space after the newest bar and whether that bar is on screen, and the bar at the right edge.
 */
export type ViewAnchor = { spacing: number; rightOffset: number; last: number; lastVisible: boolean; time: number; fraction: number };

export function anchorView(chart: Chart): ViewAnchor | null {
  const ts = chart.timeScale;
  if (!ts.width || !ts.count) return null;
  const right = ts.xToIndex(ts.width);
  const index = Math.max(0, Math.min(ts.count - 1, Math.floor(right)));
  return { spacing: ts.spacing, rightOffset: ts.rightOffset, last: chart.timeAt(ts.count - 1)!, lastVisible: ts.lastCenterVisible(),
    time: chart.timeAt(index)!, fraction: right - index };
}

/** Bars the chart holds now after the anchor's newest bar: the new bars at the right. */
export function barsAfter(chart: Chart, anchor: ViewAnchor) {
  const index = chart.indexAtTime(anchor.last);
  return index < 0 ? 0 : Math.max(0, chart.timeScale.count - 1 - index);
}

/**
 * Places the chart again after bars were added. Older bars at the left and a new state of the bar in progress move
 * nothing. New bars at the right, with the newest bar off screen before them, move nothing either. With it on screen,
 * they first take up the space beyond the configured margin, and the rest moves the chart along: a space already at
 * or below the margin stays as it is. `loading`: the bars at the right are the rest of the series being opened (the
 * session in progress joining the stored bars), not bars formed since; the space after the newest bar stays.
 */
export function keepAnchor(chart: Chart, anchor: ViewAnchor, loading = false) {
  const ts = chart.timeScale;
  if (anchor.lastVisible && chart.indexAtTime(anchor.last) >= 0) {
    const added = loading ? 0 : barsAfter(chart, anchor);
    const space = anchor.rightOffset;
    return chart.setViewport({ spacing: anchor.spacing, rightOffset: Math.max(Math.min(space, ts.options.rightOffset), space - added) });
  }
  const index = chart.indexAtTime(anchor.time);
  // The right edge is at index last + rightOffset + 0.5: the same bar stays there with the same zoom.
  chart.setViewport({ spacing: anchor.spacing, rightOffset: Math.max(0, index) + anchor.fraction - (ts.count - 1) - 0.5 });
}

/** A following view with the zoom and the space on screen now, to place again as more bars arrive. */
export function followingNow(chart: Chart, view: SavedChartView): SavedChartView {
  const ts = chart.timeScale;
  const offset = Math.max(0, ts.rightOffset);
  return { ...view, follow: true, bars: Math.max(1, ts.width / ts.spacing - offset), offset };
}

// --- Switching the ticker or the timeframe in the same tab (decision of 10/12/2026, the 300-bar rule). ---

/** Bars, counted back from the newest one of the destination (the 1st), within which a switch keeps its date. */
export const HISTORY_SWITCH_BARS = 300;

/** The zoom of a view: the bar slots across the plot. */
export const slotsOf = (view: Pick<SavedChartView, 'follow' | 'bars' | 'offset'>) => view.follow ? view.bars + view.offset : view.bars;

/**
 * The end of the bar of a timeframe that starts at `time`: the start of the next one, or past it at most. `calendar`:
 * a crypto pair, whose 2D and 3D count calendar days, weekends included.
 */
export function barEnd(time: number, timeframe: Timeframe, calendar = false) {
  if (isIntraday(timeframe)) return time + timeframeSeconds(timeframe);
  return timeframe === '1D' ? time + 86_400 : nextTimeframeStart(time, timeframe, calendar);
}

/**
 * A switch out of an older stretch, until the destination's newest bars are in: where it was, and the zoom to show.
 * `utc`: `end` is on the UTC clock of a crypto pair, not on the New York clock of a stock.
 */
export type SwitchRequest = { end: number; slots: number; utc?: boolean };

/**
 * The date a switch carries out of an older stretch: the end of the rightmost bar whose centre is on screen. Null
 * with the newest bar on screen (the view then follows it) or before the chart has bars.
 */
export function switchRequest(chart: Chart, timeframe: Timeframe, slots: number, atHead: boolean, utc = false): SwitchRequest | null {
  const ts = chart.timeScale;
  if (!ts.width || !ts.count || atHead && ts.lastCenterVisible()) return null;
  const right = Math.min(ts.count - 1, Math.max(0, Math.floor(ts.xToIndex(ts.width) + 1e-9)));
  return { end: barEnd(chart.timeAt(right)!, timeframe, utc), slots, ...utc && { utc } };
}

/**
 * The end of a switch on the destination's clock. An intraday end moves between the New York clock of a stock and the
 * UTC clock of a crypto pair as the same instant; a daily one is a date on both.
 */
function switchEnd(request: SwitchRequest, interval: Timeframe, utc: boolean) {
  if (!isIntraday(interval) || !!request.utc === utc) return request.end;
  return utc ? exchangeInstant(request.end) : exchangeChartTime(request.end);
}

/**
 * Where a switch out of an older stretch lands on the destination, from its newest bars (at least the 300 newest, or
 * its whole history when `complete`): the bar that holds the date, against the price axis, when it is among the 300
 * newest, and the 300th otherwise. A date before a history of fewer than 300 bars shows every bar, ending at the newest
 * one with the configured margin, when they fit the zoom with it; otherwise the first bar at the left edge, at the same
 * zoom, with the next ones to its right. The newest bar against the axis follows it with no space after it.
 */
export function switchPlacement(times: readonly number[], request: SwitchRequest, complete: boolean, margin: number,
  symbol: string, interval: Timeframe, utc = false): PlacedView | null {
  const count = times.length;
  if (!count) return null;
  const end = switchEnd(request, interval, utc);
  let lo = 0, hi = count - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < end) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const base = { symbol, interval, from: times[0], to: times[count - 1] };
  if (found < 0 && complete && count < HISTORY_SWITCH_BARS) {
    if (count <= request.slots - margin) return { ...base, follow: true, bars: Math.max(1, request.slots - margin), offset: margin };
    return { ...base, follow: false, bars: Math.max(1, request.slots), offset: 0,
      to: times[Math.min(count, Math.ceil(request.slots)) - 1], leftAligned: true };
  }
  const right = Math.max(found, count - HISTORY_SWITCH_BARS, 0);
  if (right === count - 1) return { ...base, follow: true, bars: Math.max(1, request.slots), offset: 0 };
  return { ...base, follow: false, bars: Math.max(1, request.slots), offset: 0,
    from: times[Math.max(0, right - Math.ceil(request.slots) + 1)], to: times[right], rightAligned: true };
}

/** Bars to load for a view: the visible ones plus the warm-up of the active indicators. */
export function viewNeed(view: Pick<SavedChartView, 'follow' | 'bars' | 'to'> | null, warmup: number): HistoryNeed {
  if (!view) return { end: null, bars: 1 + warmup };
  return { end: view.follow ? null : view.to, bars: Math.ceil(view.bars) + warmup };
}

const PERIOD_KEYS = ['length', 'rsiLength', 'long', 'slow', 'rank', 'average', 'period'];
const SMOOTHING_KEYS = ['signal', 'smooth'];

/**
 * Bars an indicator needs before the first visible one to have a value there: period − 1 for moving averages. Studies
 * add their smoothing to the longest period (an estimate: exponential averages keep converging after it). On the
 * daily chart the RS line also looks back its new-high window (about 21 sessions a month).
 */
export function indicatorWarmup(indicators: readonly Indicator[], timeframe: Timeframe) {
  const intraday = isIntraday(timeframe);
  let most = 0;
  for (const indicator of indicators) {
    let bars = 0;
    if (indicator.kind === 'sma' || indicator.kind === 'ema') bars = indicator.period - 1;
    else if (indicator.kind === 'kma' && indicator.kma) {
      const lines = (intraday ? indicator.kma.lines['5m'] : timeframe === '1D' ? indicator.kma.lines['1D'] : undefined) ?? [];
      bars = Math.max(0, ...lines.filter(line => line.on).map(line => line.period - 1));
    } else if (indicator.kind === 'rsline' && indicator.rs) {
      bars = Math.max(0, ...indicator.rs.averages.filter(line => line.on).map(line => line.period - 1)) +
        (timeframe === '1D' ? indicator.rs.months * 21 : 0);
    } else {
      const fields = technicalDefinition(indicator.kind)?.fields ?? [];
      const value = (key: string) => {
        const field = fields.find(item => item.key === key && item.type === 'number');
        const saved = indicator.study?.[key];
        return field ? Number(typeof saved === 'number' ? saved : field.initial) : 0;
      };
      const period = Math.max(0, ...PERIOD_KEYS.map(value));
      if (period) bars = period - 1 + SMOOTHING_KEYS.reduce((sum, key) => sum + Math.max(0, value(key) - 1), 0);
    }
    most = Math.max(most, Number.isFinite(bars) ? bars : 0);
  }
  return Math.min(most, MAX_VIEW_BARS);
}

/** A view following the newest bar, taken to another interval that has no saved view of its own. */
export type CarriedView = SavedChartView & { carried: true };

/**
 * The view another interval opens with when it has no saved view: the number of visible bars and the space after the
 * last one, when the newest bar is on screen. An untouched carried view goes on as it was, so a pass through a short
 * series does not shrink it. Null when the newest bar is off screen or the chart has no bars yet.
 */
export function carryView(chart: Chart, symbol: string, interval: Timeframe, atHead: boolean, untouched?: CarriedView | null): CarriedView | null {
  if (untouched) return { ...untouched, symbol, interval };
  const ts = chart.timeScale;
  if (!ts.width || !ts.count || !atHead || !ts.lastCenterVisible()) return null;
  return { symbol, interval, follow: true, bars: Math.max(1, ts.width / ts.spacing - ts.rightOffset), offset: ts.rightOffset,
    from: 0, to: 0, carried: true };
}

/** Places a view; a carried view on a series shorter than its bars shows every bar, with the same share of space after the last one. */
export function placeView(chart: Chart, view: PlacedView, count: number): boolean {
  if (!view.carried || !view.follow || !count || count >= view.bars) return restoreView(chart, view);
  return restoreView(chart, { ...view, bars: count, offset: view.offset * count / view.bars });
}

type FramingScale = Pick<PriceScale, 'autoScale' | 'mode' | 'manualView' | 'restoreManualView' | 'setBase'>;
/** Prices of the visible bars: the window a manual framing is relative to. */
export type PriceWindow = { low: number; high: number; base: number };
/** A manual framing placed on a series, with the window it was placed on. */
export type PriceFraming = { view: ManualPriceView; low: number; high: number };

/** The manual framing to carry to another series, relative to the prices visible on the one being left. */
export const leaveFraming = (scale: FramingScale, window: PriceWindow | undefined) => window && scale.manualView(window.low, window.high);

/** Places a carried framing on the visible prices of the series. Undefined while the scale is automatic. */
export function placeFraming(scale: FramingScale, view: ManualPriceView, window: PriceWindow): PriceFraming | undefined {
  if (scale.autoScale) return;
  if (scale.mode === 'percent') scale.setBase(window.base);
  scale.restoreManualView(view, window.low, window.high);
  return { view, low: window.low, high: window.high };
}

/** The framing to place again as more bars of the same series arrive: only while the user has not changed the scale. */
export function untouchedFraming(scale: FramingScale, framed: PriceFraming | undefined) {
  if (!framed) return;
  const now = scale.manualView(framed.low, framed.high);
  return now && Math.abs(now.bottom - framed.view.bottom) < 1e-9 && Math.abs(now.top - framed.view.top) < 1e-9 ? framed.view : undefined;
}
