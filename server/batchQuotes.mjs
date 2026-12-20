import { MAX_BATCH_BARS, planBatchMetrics, projectBatchMetrics } from '../src/eagle/batchMetrics.ts';
import { acceptsQuoteBatch, QUOTE_BATCH_SIZE } from '../src/eagle/quoteSpec.ts';
import { isHistorySymbol } from '../src/chart/historyUniverse.ts';
import { createDailyWindows } from './dailyWindows.mjs';

// Each catalog symbol has one current version. Old requests may finish for
// their callers but cannot publish into another session or adjustment.
export function createBatchQuotes({ now, marketOf, sessionOf, revisionOf, stored, chartPending, load, maxBytes, ttl, overlap }) {
  const versions = new Map(), queue = new Set();
  const windows = createDailyWindows({ now, maxBytes, ttl });
  let running = 0;
  function version(symbol, date) {
    const current = versions.get(symbol);
    const revision = revisionOf(symbol);
    if (current?.date === date && current.revision === revision) return current;
    const state = { symbol, date, revision, values: {} };
    if (!current || current.date <= date) {
      windows.drop(symbol);
      versions.set(symbol, state);
    }
    return state;
  }
  function invalidate(symbol, date) {
    if (date && versions.get(symbol)?.date !== date) return;
    versions.delete(symbol);
    windows.drop(symbol);
  }
  function recent(symbol, date, depth) {
    const state = versions.get(symbol);
    if (state?.date === date && state.revision === revisionOf(symbol)) return windows.get(symbol, state, depth);
  }
  function observe(state, latest) {
    if (state.latest && ['open', 'high', 'low', 'close', 'volume'].some(key => state.latest[key] !== latest[key])) {
      state.values = {};
      if (versions.get(state.symbol) === state) windows.drop(state.symbol);
    }
    state.latest = latest;
  }
  function observeChart(symbol, date, bars, retain = false) {
    if (bars.at(-1)?.time !== Date.parse(date) / 1000) return;
    const state = version(symbol, date);
    if (state !== versions.get(symbol)) return;
    observe(state, bars.at(-1));
    if (retain) windows.put(symbol, state, bars.slice(-MAX_BATCH_BARS));
  }
  function inputs(state, depth) {
    const { symbol, date } = state;
    const chart = stored(symbol, date, depth);
    if (chart?.length >= depth) return chart;
    const held = windows.get(symbol, state, depth);
    return held && held.length > (chart?.length ?? 0) ? held : chart;
  }

  function cancelUnused(job) {
    if (--job.users) return;
    if (job.state.job === job) delete job.state.job;
    const batch = job.batch;
    if (batch && !batch.done && batch.jobs.every(item => !item.users)) batch.cancel.abort();
  }
  // The chart takes priority until a batch has been sent. A chart joining a
  // dispatched batch keeps that batch alive even if the original panel closes.
  function active(symbol, date) {
    const state = versions.get(symbol);
    const job = state?.job;
    if (!job?.batch || state.date !== date || state.revision !== revisionOf(symbol)) return;
    job.users++;
    return job.promise.catch(() => {}).finally(() => cancelUnused(job));
  }
  function finish(job, bars, error) {
    if (job.state.job === job) delete job.state.job;
    if (error) job.reject(error);
    else job.resolve({ bars, depth: job.sent });
  }
  async function send(jobs) {
    if (running >= 64) {
      for (const job of jobs) finish(job, undefined, Error('Quote queue full'));
      return;
    }
    const batch = { jobs, cancel: new AbortController() };
    const { market, state: { date }, at } = jobs[0];
    const depth = Math.max(...jobs.map(job => job.depth));
    const requested = new Map();
    for (const job of jobs) {
      job.batch = batch;
      job.sent = depth;
      requested.set(job.state.symbol, job.held);
    }
    running++;
    try {
      const { bySymbol, changed } = await load(market, requested, date, depth, at, batch.cancel.signal);
      for (const job of jobs) {
        const { state } = job, { symbol } = state;
        const bars = bySymbol.get(symbol);
        if (job.users && versions.get(symbol) === state && state.revision === revisionOf(symbol)
            && bars?.at(-1)?.time === Date.parse(date) / 1000) {
          observe(state, bars.at(-1));
          if (changed?.includes(symbol)) {
            state.values = {};
            windows.drop(symbol);
          }
          windows.put(symbol, state, bars.slice(-MAX_BATCH_BARS));
        }
        finish(job, bars);
      }
    } catch (error) {
      for (const job of jobs) finish(job, undefined, error);
    } finally { batch.done = true; running--; }
  }
  // Coalesce requests at the end of this turn, including different column
  // sets. A chart still in flight holds only its own symbol, never the group.
  function enqueue(job) {
    if (!queue.size) setImmediate(flush);
    queue.add(job);
  }
  function flush() {
    const groups = new Map();
    for (const job of queue) {
      const { state, market } = job;
      if (!job.users) { finish(job); continue; }
      try {
        const chart = chartPending(state.symbol, state.date);
        if (chart) {
          chart.then(() => enqueue(job), () => enqueue(job));
          continue;
        }
        job.held = inputs(state, job.depth);
        if (job.held?.length >= job.depth) {
          job.sent = job.depth;
          finish(job, job.held);
          continue;
        }
        // A single recursive indicator should not expand the price request
        // for an unrelated 100-symbol list to 1,600 daily candles per ticker.
        const key = [market.url, state.date, job.depth, job.held?.length > overlap].join('|');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(job);
      } catch (error) { finish(job, undefined, error); }
    }
    queue.clear();
    for (const jobs of groups.values()) {
      for (let i = 0; i < jobs.length; i += QUOTE_BATCH_SIZE) void send(jobs.slice(i, i + QUOTE_BATCH_SIZE));
    }
  }

  async function acquire(state, market, depth, at, users) {
    let job = state.job;
    if (!job) {
      job = state.job = { state, market, at, depth, users: 0, ...Promise.withResolvers() };
      enqueue(job);
    } else job.depth = Math.max(job.depth, depth);
    job.users++;
    users.add(job);
    try { return await job.promise; }
    finally { if (users.delete(job)) cancelUnused(job); }
  }
  async function row(symbol, market, date, fields, at, users, signal) {
    const closingTime = Date.parse(date) / 1000;
    for (let attempt = 0; attempt < 3; attempt++) {
      signal?.throwIfAborted();
      const state = version(symbol, date);
      const missing = fields.filter(f => !Object.hasOwn(state.values, f));
      if (missing.length) {
        const plan = planBatchMetrics(missing);
        const result = await acquire(state, market, plan.bars, at, users);
        signal?.throwIfAborted();
        if (revisionOf(symbol) !== state.revision || versions.get(symbol)?.date === date && versions.get(symbol) !== state) continue;
        const bars = result.bars;
        if (!bars?.length || bars.at(-1).time !== closingTime) return;
        // A deeper consumer joined after dispatch. Only it needs more input.
        if (result.depth < plan.bars && bars.length < plan.bars) continue;
        observe(state, bars.at(-1));
        const fresh = fields.filter(f => !Object.hasOwn(state.values, f));
        if (fresh.length) {
          const wanted = planBatchMetrics(fresh).bars;
          if (wanted > result.depth && bars.length < wanted) continue;
          const values = projectBatchMetrics({ symbol, asOf: date, bars: bars.slice(-wanted) }, fresh);
          Object.assign(state.values, values);
        }
      }
      return { symbol, asOf: date, ...(state.revision ? { revision: state.revision } : {}),
        values: Object.fromEntries(fields.map(f => [f, state.values[f] ?? null])) };
    }
    throw Error('Chart history adjustment keeps changing');
  }

  async function quotes(symbols, fields, signal) {
    signal?.throwIfAborted();
    if (!acceptsQuoteBatch(symbols, fields) || !symbols.every(isHistorySymbol)) throw Error('Invalid quote batch');
    const plan = planBatchMetrics(fields);
    if (!plan.bars || plan.unsupported.length || plan.profile || plan.bars > MAX_BATCH_BARS || fields.some(f => !plan.fields.includes(f))) {
      throw Error('Unsupported quote columns');
    }
    const sessions = new Map(), users = new Set(), at = now();
    const leave = () => { for (const job of users) cancelUnused(job); users.clear(); };
    signal?.addEventListener('abort', leave, { once: true });
    try {
      const results = await Promise.allSettled([...symbols].sort().map(async symbol => {
        const market = marketOf(symbol);
        if (!sessions.has(market)) sessions.set(market, sessionOf(market, at));
        return row(symbol, market, sessions.get(market).date, fields, at, users, signal);
      }));
      signal?.throwIfAborted();
      if (results.every(r => r.status === 'rejected')) throw results[0].reason;
      const rows = results.flatMap(r => r.value && revisionOf(r.value.symbol) === (r.value.revision ?? 0) ? [r.value] : []);
      const until = Math.min(...[...sessions.values()].map(s => s.nextChange));
      return { rows, ttl: Math.max(0, Math.min(until - now(), rows.length === symbols.length ? Infinity : 30_000)) };
    } finally { signal?.removeEventListener('abort', leave); leave(); }
  }
  return { quotes, active, recent, observeChart, invalidate, stats: windows.stats };
}
