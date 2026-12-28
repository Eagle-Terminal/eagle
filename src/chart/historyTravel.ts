// Loads older bars while the user moves through the history, before the left edge of the plot reaches the oldest bar the
// chart holds (docs/chart-history-performance.md). It reads where the chart stands on every step of a gesture and
// decides, without rendering React, when to ask for the next block and how large. The answer goes to the browser cache,
// and the chart grows like with any other page. What the view needs once the gesture settles, and saving it, stay with
// ChartPanel.
import { extendHistory, historyLead, showHistory } from './historyPilot.ts';
import type { HistoryInterval, HistorySymbol } from './historyPilot.ts';

/** Where a chart stands, in its own bars: those before the left edge of the plot, on screen, and held in all. */
export type TravelPlace = { left: number; visible: number; count: number };

// Chosen by measurement (docs/chart-history-performance.md). At rest the chart keeps one screen beyond the view and its
// warm-up. In motion it keeps what passes at the current speed until a block arrives, with a margin for a slower answer.
// A block holds at least two screens and what passes in `blockMs` after it arrives. It also grows with the history already
// loaded, so a long trip takes few requests and few redraws.
const POLICY = { restScreens: 1, leadMargin: 2, blockScreens: 2, blockMs: 2000, growth: 0.5 };
let policy = POLICY;
// The speed of a drag holds between drags: the hand goes back and drags again.
const SPEED_WINDOW_MS = 120;
const SPEED_HALF_LIFE_MS = 700;
const CHECK_EVERY_MS = 40;
// Adding a block computes every study again, up to some tens of ms. With bars to spare it waits for the chart to stand
// still, as between two drags, and the chart's own bars and its benchmarks' are added at once.
const STILL_MS = 50;
const MAX_HOLD_MS = 1500;
const RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;

/** Speed in chart bars per second, `lead` in ms from asking a block to having it. Bars to ask for, or 0. */
export function travelBlock({ left, visible, count }: TravelPlace, warmup: number, speed: number, lead: number) {
  const passing = speed * lead / 1000 * policy.leadMargin;
  if (left - warmup > Math.max(visible * policy.restScreens, passing)) return 0;
  return Math.ceil(Math.max(visible * policy.blockScreens, passing + speed * policy.blockMs / 1000, count * policy.growth));
}

/** A stored series the chart draws, and how many of its bars a chart bar takes. The first one is the chart's own. */
export type TravelSeries = { symbol: HistorySymbol; interval: HistoryInterval; scale: number };
export type TravelTarget = { series: readonly TravelSeries[]; warmup: number; firstTime: number | undefined };

export class HistoryTravel {
  private samples: { at: number; travelled: number }[] = [];
  private speed = 0;
  private speedAt = 0;
  private checkedAt = -Infinity;
  private failures = 0;
  private pausedUntil = 0;
  private id = '';
  private moved = false;
  private target?: TravelTarget;
  private readonly held = new Set<string>();
  private loading = 0;
  private readonly asked = new WeakSet<Promise<void>>();
  private showTimer?: ReturnType<typeof setTimeout>;
  private movedAt = 0;
  private place?: TravelPlace;

  /** The series on screen; undefined while a chart opens, switches or has a fixed range. */
  setTarget(target: TravelTarget | undefined) {
    const id = target ? target.series.map(item => `${item.symbol}|${item.interval}|${item.scale}`).join(',') : '';
    if (id !== this.id) {
      this.id = id;
      this.samples = [];
      this.speed = this.failures = this.pausedUntil = 0;
      this.moved = false;
    }
    this.target = target;
  }

  /** The user moved or zoomed the chart. */
  move(place: TravelPlace, at = performance.now()) {
    this.moved = true;
    this.movedAt = at;
    this.place = place;
    if (this.held.size && this.close(at)) this.show();
    // Bars between the left edge and the newest one: older bars arriving do not change it.
    const travelled = place.count - place.left;
    while (this.samples.length > 1 && at - this.samples[1].at > SPEED_WINDOW_MS) this.samples.shift();
    const first = this.samples[0];
    if (first && at - first.at > SPEED_WINDOW_MS * 4) this.samples = [];
    else if (first && at - first.at >= 8) {
      const seen = (travelled - first.travelled) / (at - first.at) * 1000;
      this.speed = Math.max(0, seen, this.pace(at));
      this.speedAt = at;
    }
    this.samples.push({ at, travelled });
    if (at - this.checkedAt >= CHECK_EVERY_MS) this.check(place, at);
  }

  /** The speed now, in bars per second. */
  private pace(at: number) {
    return this.speed * 0.5 ** ((at - this.speedAt) / SPEED_HALF_LIFE_MS);
  }

  /** Whether the bars on hold are about to be needed. */
  private close(at: number) {
    const { place, target } = this;
    return !place || !target || place.left - target.warmup < Math.max(place.visible / 4, this.pace(at) / 2);
  }

  private show() {
    clearTimeout(this.showTimer);
    this.showTimer = undefined;
    const keys = [...this.held];
    this.held.clear();
    showHistory(keys);
  }

  /** Shows what has arrived once the chart stands still or needs it, and in any case after MAX_HOLD_MS. */
  private hold(key: string) {
    this.held.add(key);
    if (this.close(performance.now())) return this.show();
    const since = performance.now();
    const wait = () => {
      const now = performance.now();
      const ready = now - this.movedAt >= STILL_MS && !this.loading;
      if (ready || now - since >= MAX_HOLD_MS) this.show();
      else this.showTimer = setTimeout(wait, STILL_MS / 2);
    };
    if (!this.showTimer) wait();
  }

  /** Asks for the next block when the chart is close to the oldest bar it holds. Also after a block arrives. */
  check(place: TravelPlace, at = performance.now()) {
    const { target } = this;
    if (!this.moved || !target || target.firstTime === undefined || !place.count || this.held.size || at < this.pausedUntil) return;
    this.checkedAt = at;
    const speed = this.pace(at), lead = historyLead();
    const bars = travelBlock(place, target.warmup, speed, lead);
    if (!bars) return;
    // Reached before a block arrives: the view needs it as much as the bars on screen.
    const urgent = place.left - target.warmup <= speed * lead / 1000;
    const { id } = this;
    for (const [index, { symbol, interval, scale }] of target.series.entries()) {
      const request = extendHistory(symbol, interval, target.firstTime, Math.ceil(bars * scale), !urgent);
      // The other series follow the chart's own: none is asked beyond the start of its history.
      if (!request) { if (index) continue; return; }
      // A request already on its way, from an earlier step or another view, answers to whoever made it.
      if (this.asked.has(request)) continue;
      this.asked.add(request);
      this.loading++;
      void request.then(() => {
        this.loading--;
        if (id === this.id) this.failures = 0;
        this.hold(`${symbol}|${interval}`);
      }, (error: { reason?: string }) => {
        this.loading--;
        if (id !== this.id || error?.reason === 'cancelled') return;
        this.pausedUntil = performance.now() + Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** this.failures++);
      });
    }
  }
}

/** Changes the policy, or restores the default (tests and measurements). */
export function configureTravel(changes: Partial<typeof POLICY> = {}) {
  policy = { ...POLICY, ...changes };
}
