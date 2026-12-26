import { setImmediate as yieldTurn } from 'node:timers/promises';
import { planTasks, evaluateTask } from './warehousePolicy.mjs';

const environments = new Set(['production', 'staging', 'test', 'local']);
const scope = value => environments.has(value) ? value : 'unknown';
const WINDOW = 512;

// Only evidence available at the history service. Never infer a view, user or rendered timeframe from a base request.
export function historyMeasurements() {
  const groups = new Map();
  function observe(environment, url, answer, elapsed) {
    const params = url.searchParams;
    const purpose = url.pathname.endsWith('/chart-live') ? 'live' : params.has('symbols') ? 'quotes' :
      params.get('source') === 'stored' ? 'stored' : params.get('priority') === 'background' ? 'background' :
      params.has('before') ? 'range' : 'head';
    const key = scope(environment) + '|' + purpose;
    let group = groups.get(key);
    if (!group) groups.set(key, group = { purpose, count: 0, times: [], hits: 0, sqlite: 0, failed: 0, joined: 0, stale: 0, external: 0 });
    const h = answer.headers;
    const state = h['X-Eagle-History-Cache'];
    group.times[group.count++ % WINDOW] = elapsed;
    if (answer.status !== 200) group.failed++;
    else if (state === 'hit') group.hits++;
    else if (state === 'joined') group.joined++;
    else if (state === 'stale') group.stale++;
    else if (['stored', 'miss', 'range'].includes(state)) {
      if (Number(h['X-Eagle-Alpaca-Pages']) > 0) group.external++;
      else if (h['X-Eagle-Alpaca-Pages'] === '0' && Number(h['X-Eagle-History-Bars']) > 0 &&
        h['X-Eagle-History-Complete'] === 'true' && h['Server-Timing']?.includes('sqlite;')) group.sqlite++;
    }
  }
  function report(environment) {
    const rows = [];
    for (const [key, { times, ...summary }] of groups) {
      if (!key.startsWith(scope(environment) + '|')) continue;
      const values = [...times].sort((a,b) => a - b);
      const q = p => Math.round(values[Math.ceil(values.length * p) - 1] * 10) / 10;
      rows.push({ ...summary, samples: times.length, p50: q(.5), p75: q(.75), p95: q(.95), max: q(1) });
    }
    return { environment: scope(environment), rows };
  }
  return { observe, report };
}

// On-demand inventory. Share one refresh between readers and yield after small groups of indexed queries.
// Count active policy series only; old generations and non-priority intraday data occupy space but are not targets.
export function coverageReader(store, { availableAfterMinutes, now = Date.now, symbols } = {}) {
  let last, pending, stopped = false;
  async function scan(at) {
    const bases = {}, targets = {}, details = new Map();
    let series = 0, bars = 0, dailyCurrent = 0;
    for (const task of planTasks({ now: at, mode: 'recurring', symbols, availableAfterMinutes })) {
      if (task.phase !== 'validate-recent') continue;
      if (stopped) return;
      const need = evaluateTask(task, store);
      const [row] = store.storedBars([task.key]);
      const base = bases[task.interval] ??= { series: 0, current: 0, bars: 0 };
      base.series++;
      base.bars += row?.bars ?? 0;
      bars += row?.bars ?? 0;
      targets[task.market] = task.session;
      if (need.done) {
        base.current++;
        if (task.interval === '1D') dailyCurrent++;
      }
      let item = details.get(task.symbol);
      if (!item) details.set(task.symbol, item = { symbol: task.symbol, group: task.group, missing: [], first: null, last: null });
      if (!need.done) item.missing.push(task.interval);
      if (task.interval === '1D' && row) { item.first = row.first; item.last = row.last; }
      if (++series % 12 === 0) await yieldTurn();
    }
    const items = [...details.values()];
    return { at, targets, bases, bars, series, dailyCurrent, instruments: items.length,
      complete: items.filter(item => !item.missing.length).length, items };
  }
  return {
    async read(offset = 0) {
      if (!store || stopped) return null;
      const at = now();
      if (!last || at - last.at >= 300_000) {
        pending ??= scan(at).then(result => { last = result; }).finally(() => { pending = undefined; });
        await pending;
      }
      if (!last) return null;
      const { items, ...summary } = last;
      return { ...summary, offset, items: items.slice(offset, offset + 50) };
    },
    stop() { stopped = true; return pending; },
  };
}
