import { MAX_BATCH_BARS, planBatchMetrics, projectBatchMetrics } from '../src/eagle/batchMetrics.ts';
import { acceptsQuoteBatch, QUOTE_BATCH_SIZE } from '../src/eagle/quoteSpec.ts';
import { isHistorySymbol } from '../src/chart/historyUniverse.ts';
import { createDailyWindows } from './dailyWindows.mjs';

// Most rows need every column. For partial hits or short listings, resolve
// each individual depth at most once across the entire request.
function projection(fields) {
  const plan = planBatchMetrics(fields);
  if (!plan.bars || plan.unsupported.length || plan.profile || plan.bars > MAX_BATCH_BARS || fields.some(f => !plan.fields.includes(f))) {
    throw Error('Unsupported quote columns');
  }
  const depths = new Map();
  function fieldDepth(field) {
    if (!depths.has(field)) depths.set(field, planBatchMetrics([field]).bars);
    return depths.get(field);
  }
  function depthFor(subset) {
    return subset.length === fields.length ? plan.bars : Math.max(...subset.map(fieldDepth));
  }
  return { fields, depthFor, fieldDepth };
}

// Each catalog symbol has one current version. Old requests may finish for
// their callers but cannot publish into another session or adjustment.
export function createBatchQuotes({ now, marketOf, sessionOf, infoOf, stored, chartPending, load, persist,
  maxBytes, ttl, overlap, incompleteRetryMs, failureRetryMs }) {
  const versions = new Map(), queue = new Set();
  const windows = createDailyWindows({ now, maxBytes, ttl });
  const revisionOf = symbol => infoOf(symbol)?.resets ?? 0;
  let running = 0;
  function version(symbol, date) {
    const current = versions.get(symbol);
    const revision = revisionOf(symbol);
    if (current?.date === date && current.revision === revision) return current;
    const state = { symbol, date, revision, values: {}, short: new Map() };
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
  function observe(state, bars) {
    const latest = bars.at(-1);
    state.retryAt = undefined;
    if (state.latest && ['open', 'high', 'low', 'close', 'volume'].some(key => state.latest[key] !== latest[key])) {
      state.values = {};
      state.short.clear();
      if (versions.get(state.symbol) === state) windows.drop(state.symbol);
    }
    // A longer native history can change an earlier RSI seed or turn null
    // into a value, even if the latest candle did not change.
    for (const [field, length] of state.short) {
      if (bars.length <= length) continue;
      state.short.delete(field);
      delete state.values[field];
    }
    state.latest = latest;
  }
  function unavailable(symbol, date, delay = incompleteRetryMs) {
    const state = version(symbol, date);
    if (!state.latest) state.retryAt = now() + delay;
  }
  function observeChart(symbol, date, bars, retain = false) {
    if (bars.at(-1)?.time !== Date.parse(date) / 1000) return;
    const state = version(symbol, date);
    if (state !== versions.get(symbol)) return;
    observe(state, bars);
    if (retain) windows.put(symbol, state, bars.slice(-MAX_BATCH_BARS));
  }
  function inputs(state, depth, info) {
    const { symbol, date } = state;
    const chart = stored(symbol, date, depth, info);
    if (chart?.bars.length >= depth || chart?.reachedStart) return chart;
    const held = windows.get(symbol, state, depth);
    return held && held.length >= (chart?.bars.length ?? 0)
      ? { bars: held, reachedStart: windows.covered(symbol, state, depth) } : chart;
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
    return job.promise.finally(() => cancelUnused(job));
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
    const { market, state: { date }, at, depth } = jobs[0];
    const requested = new Map();
    for (const job of jobs) {
      job.batch = batch;
      job.sent = depth;
      requested.set(job.state.symbol, job.held);
    }
    running++;
    try {
      const { bySymbol, changed, exhausted, renewals, failures } = await load(market, requested, date, depth, at, batch.cancel.signal);
      await Promise.all(jobs.map(async job => {
        const { state } = job, { symbol } = state;
        if (failures.has(symbol)) return finish(job, undefined, failures.get(symbol));
        const bars = bySymbol.get(symbol);
        if (job.users && versions.get(symbol) === state && state.revision === revisionOf(symbol)) {
          if (bars?.at(-1)?.time !== Date.parse(date) / 1000) {
            unavailable(symbol, date);
            return finish(job);
          }
          const window = bars.length > MAX_BATCH_BARS ? bars.slice(-MAX_BATCH_BARS) : bars;
          let saved;
          try {
            const delta = renewals.get(symbol);
            saved = persist(symbol, date, state.revision, delta ?? window,
              !delta && exhausted.has(symbol) && window.length === bars.length, batch.cancel.signal);
            if (saved?.then) saved = await saved;
            // A revision publishes neither old projections nor the old input
            // window. The waiter re-reads the new revision from SQLite.
            if (versions.get(symbol) !== state || state.revision !== revisionOf(symbol)) return finish(job);
          } catch (error) {
            return finish(job, undefined, error);
          }
          observe(state, bars);
          if (changed?.includes(symbol)) {
            state.values = {};
            state.short.clear();
            windows.drop(symbol);
          }
          // A committed window is already shared with charts via SQLite.
          // Retain the fallback for memory-only and non-joining histories.
          if (saved) windows.drop(symbol);
          else windows.put(symbol, state, window, exhausted.has(symbol) ? depth : 0);
        }
        finish(job, bars);
      }));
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
        const info = infoOf(state.symbol);
        if (state.retryAt > now() || state.revision !== (info?.resets ?? 0)) { finish(job); continue; }
        const source = inputs(state, job.depth, info);
        job.held = source?.bars;
        if (source?.reachedStart || job.held?.length >= job.depth) {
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
  async function row(symbol, market, date, { fields, depthFor, fieldDepth }, at, users, signal) {
    const closingTime = Date.parse(date) / 1000;
    for (let attempt = 0; attempt < 3; attempt++) {
      signal?.throwIfAborted();
      const state = version(symbol, date);
      if (state.retryAt > now()) return;
      const missing = fields.filter(f => !Object.hasOwn(state.values, f));
      if (missing.length) {
        const depth = depthFor(missing);
        const result = await acquire(state, market, depth, at, users);
        signal?.throwIfAborted();
        if (revisionOf(symbol) !== state.revision || versions.get(symbol)?.date === date && versions.get(symbol) !== state) continue;
        const bars = result.bars;
        if (!bars?.length || bars.at(-1).time !== closingTime) return;
        // A deeper consumer joined after dispatch. Only it needs more input.
        if (result.depth < depth && bars.length < depth) continue;
        observe(state, bars);
        const fresh = fields.filter(f => !Object.hasOwn(state.values, f));
        if (fresh.length) {
          const wanted = depthFor(fresh);
          if (wanted > result.depth && bars.length < wanted) continue;
          const values = projectBatchMetrics({ symbol, asOf: date, bars: bars.slice(-wanted) }, fresh);
          Object.assign(state.values, values);
          if (bars.length < wanted) for (const field of fresh) {
            if (fieldDepth(field) > bars.length) state.short.set(field, bars.length);
          }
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
    const plan = projection(fields);
    const sessions = new Map(), users = new Set(), at = now();
    const leave = () => { for (const job of users) cancelUnused(job); users.clear(); };
    signal?.addEventListener('abort', leave, { once: true });
    try {
      const ordered = [...symbols].sort();
      const results = await Promise.allSettled(ordered.map(async symbol => {
        const market = marketOf(symbol);
        if (!sessions.has(market)) sessions.set(market, sessionOf(market, at));
        return row(symbol, market, sessions.get(market).date, plan, at, users, signal);
      }));
      signal?.throwIfAborted();
      if (results.every(r => r.status === 'rejected')) throw results[0].reason;
      const rows = [], done = now();
      let until = Infinity, retryAt = Infinity;
      for (const [i, result] of results.entries()) {
        const symbol = ordered[i], session = sessions.get(marketOf(symbol));
        if (result.value && revisionOf(symbol) === (result.value.revision ?? 0)) {
          rows.push(result.value);
          until = Math.min(until, session.nextChange);
        } else {
          const state = versions.get(symbol);
          const retry = state?.date === session?.date ? state?.retryAt : undefined;
          retryAt = Math.min(retryAt, session?.nextChange ?? Infinity, retry ?? done + failureRetryMs);
        }
      }
      const retry = Number.isFinite(retryAt) ? Math.max(0, retryAt - done) : undefined;
      const lifetime = Number.isFinite(until) ? Math.max(0, until - done) : retry;
      return { rows, ttl: lifetime, retry };
    } finally { signal?.removeEventListener('abort', leave); leave(); }
  }
  return { quotes, active, recent, observeChart, unavailable, invalidate, stats: windows.stats };
}
