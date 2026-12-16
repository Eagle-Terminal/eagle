// The only persistence adapter for the daily job. Series keys are shared with charts.
// A new database can implement plan/commit without changing the scheduler or the provider.
import { sameAdjustment, seriesKey } from '../../historyPilot.mjs';
import { HISTORY_FLOOR } from '../../historyStore.mjs';

const DAY = 86400;
const OVERLAP = 5;
const PANEL_BARS = 260;

export function createDailyRepository(store, daily) {
  function plan(symbol, { floor, target }) {
    const key = seriesKey(symbol, '1D');
    if (daily.busy(key)) return { state: 'busy' };
    const head = store.head(key, OVERLAP);
    const latest = head?.bars.at(-1)?.time;
    if (latest > target) return { state: 'newer' };
    const covered = head && head.span.start <= floor && head.span.end > floor;
    if (covered && latest === target && head.span.end >= target + DAY) return { state: 'current', short: !store.hasDepth(key, head.span, PANEL_BARS) };
    // Never claim coverage before the queried window, including for recent IPOs.
    // Even a dormant series needs overlap to catch a split across a long outage.
    const overlap = head?.bars[0]?.time;
    const from = overlap === undefined ? floor : covered ? overlap : Math.min(floor, overlap);
    return { symbol, key, from, revision: store.revision(key), latest };
  }

  function commit(job, { date, target, floor }, bars) {
    const { key, from, revision, latest, replace } = job;
    if (!bars?.length || bars.at(-1).time !== target) return { state: 'missing' };
    if (bars.some((b, i) => !Number.isSafeInteger(b.time) || b.time % DAY || b.time < from || b.time > target ||
      (i && b.time <= bars[i - 1].time) || ![b.open, b.high, b.low, b.close, b.volume].every(Number.isFinite) ||
      b.low <= 0 || b.volume < 0 || b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close))) {
      return { state: 'invalid' };
    }
    // A user may have opened a chart while this batch was in flight. Its writer takes priority.
    if (daily.busy(key) || store.revision(key) !== revision || store.head(key, 1)?.bars.at(-1)?.time !== latest) {
      return { state: 'busy' };
    }
    const end = target + DAY;
    const prior = store.edge(key, replace ? HISTORY_FLOOR : from, end, bars.length + 1);
    const byTime = new Map(bars.map(b => [b.time, b]));
    if (prior.some(b => !byTime.has(b.time))) return { state: 'missing' };
    if (!replace && prior.some(b => !sameAdjustment(b, byTime.get(b.time)))) {
      // A split may affect *every* stored price. Re-fetch the full retained history before replacing anything.
      const oldest = store.edge(key, HISTORY_FLOOR, end, 1, true)[0];
      return { state: 'recheck', job: { ...job, replace: true, from: Math.min(floor, oldest.time) } };
    }
    store.write(key, bars, from, end, { date, complete: true }, { replace });
    daily.invalidate(key);
    const short = bars.length < PANEL_BARS && !store.hasDepth(key, store.head(key, 1).span, PANEL_BARS);
    return { state: 'updated', rows: bars.length, replaced: !!replace, short };
  }
  return { plan, commit };
}
