import { setImmediate as yieldTurn } from 'node:timers/promises';

const MAX_FAILURES = 3;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 15 * 60_000;
const iso = ms => new Date(ms).toISOString();
const failure = err => Number.isInteger(err.status) ? 'HTTP ' + err.status :
  err.name === 'TimeoutError' ? 'timeout' : 'provider or storage error';

// One cycle uses a fixed closed session per market, even if a new session arrives while paging.
// plan/commit may be synchronous (SQLite) or asynchronous. Only the provider knows HTTP.
export async function syncDaily({ sessions, repository, source, signal, progress = () => {} }) {
  const result = { pages: 0, rows: 0, updated: 0, current: 0, replaced: 0, pending: 0, issues: [], markets: {} };
  let failures = 0;
  function issue(symbol, reason) {
    if (result.issues.length < 20) result.issues.push({ symbol, reason });
  }
  for (const { market, date, symbols } of sessions) {
    const total = new Set(symbols).size;
    result.markets[market] = { date, total, current: 0, updated: 0, short: 0 };
    result.pending += total;
  }
  const done = (status, state, short) => {
    if (short) status.short++;
    status[state]++;
    result[state]++;
    result.pending--;
  };
  progress(result);
  for (const session of sessions) {
    const status = result.markets[session.market];
    const groups = new Map();
    let scanned = 0;
    for (const symbol of new Set(session.symbols)) {
      signal?.throwIfAborted();
      const plan = await repository.plan(symbol, session);
      if (plan.state === 'current') done(status, 'current', plan.short);
      else if (plan.state) issue(symbol, plan.state);
      else {
        if (!groups.has(plan.from)) groups.set(plan.from, []);
        groups.get(plan.from).push(plan);
      }
      if (++scanned % 100 === 0) await yieldTurn();
    }
    const batches = [];
    for (const [from, jobs] of groups) {
      // Keep each cold page near 10k rows. Renewals usually request only the overlap and one session.
      // Keep a 650-day US window below 10,000 rows per initial Alpaca page.
      const size = session.target - from > 40 * 86400 ? (session.market === 'crypto' ? 15 : 21) : 120;
      for (let n = 0; n < jobs.length; n += size) batches.push(jobs.slice(n, n + size));
    }
    for (const jobs of batches) {
      signal?.throwIfAborted();
      const symbols = jobs.map(job => job.symbol);
      let quotes;
      try {
        quotes = await source({ symbols, date: session.date, from: jobs[0].from, signal, onPage: () => result.pages++ });
        failures = 0;
      } catch (error) {
        signal?.throwIfAborted();
        issue(symbols[0], failure(error));
        if ([401, 402, 403, 429].includes(error.status) || ++failures >= MAX_FAILURES) {
          result.blocked = failure(error);
          result.retryMs = error.retryMs || 0;
          return result;
        }
        continue;
      }
      for (const job of jobs) {
        signal?.throwIfAborted();
        const out = await repository.commit(job, session, quotes.get(job.symbol));
        if (out.state === 'recheck') batches.push([out.job]);
        else if (out.state === 'updated') {
          done(status, 'updated', out.short);
          result.rows += out.rows;
          if (out.replaced) result.replaced++;
        } else issue(job.symbol, out.state);
      }
      progress(result);
      await yieldTurn();
    }
  }
  return result;
}

// One timer per process. Persisted coverage is the checkpoint, including after a restart.
export function createDailySync({ calendar, repository, source, now = Date.now, log = () => {},
  schedule = setTimeout, unschedule = clearTimeout }) {
  const controller = new AbortController();
  let active, timer, started = false, previous, attempt = 0;
  const stats = { running: false };
  function run() {
    if (active) return active;
    if (controller.signal.aborted) return Promise.reject(controller.signal.reason);
    if (timer !== undefined) { unschedule(timer); timer = undefined; }
    const start = now();
    stats.running = true;
    stats.startedAt = iso(start);
    stats.finishedAt = undefined;
    stats.result = undefined;
    stats.nextRun = undefined;
    active = Promise.resolve().then(async () => {
      const sessions = calendar(start);
      const key = sessions.map(s => s.market + '/' + s.date).join(',');
      attempt = key === previous ? attempt + 1 : 1;
      previous = key;
      stats.attempt = attempt;
      const result = await syncDaily({ sessions, repository, source, signal: controller.signal,
        progress: value => { stats.result = value; } });
      const next = Math.min(...sessions.map(s => s.nextChange));
      const retryable = result.pending > 0 && attempt < MAX_ATTEMPTS && !/^HTTP 40[123]$/.test(result.blocked ?? '');
      const retry = retryable ? now() + RETRY_MS * attempt : Infinity;
      stats.nextRun = iso(Math.max(now() + (result.retryMs || 0), Math.min(next, retry)));
      log(`Daily history: ${result.updated} updated, ${result.current} current, ${result.pending} pending, ${result.pages} pages`);
      return result;
    }).catch(error => {
      if (!controller.signal.aborted) {
        stats.nextRun = iso(now() + RETRY_MS);
        stats.result = { ...stats.result, blocked: failure(error) };
        log('Daily history: ' + failure(error));
      }
      throw error;
    }).finally(() => {
      active = undefined;
      stats.running = false;
      stats.finishedAt = iso(now());
      if (started && !controller.signal.aborted) {
        timer = schedule(tick, Math.max(1000, Date.parse(stats.nextRun) - now()));
        timer?.unref?.();
      }
    });
    return active;
  }
  function tick() { timer = undefined; void run().catch(() => {}); }
  return {
    run,
    start() { if (!started && !controller.signal.aborted) { started = true; tick(); } },
    stats: () => structuredClone(stats),
    async stop() { started = false; unschedule(timer); controller.abort(); await active?.catch(() => {}); },
  };
}
