// Maintenance worker of the warehouse: plans each newly closed session into the durable queue and executes it one
// provider call at a time, at warehouse priority. It does nothing until tick() or start(), and only while the capacity
// callback answers true and user traffic leaves room. The stored spans are the cursor: every claim is evaluated against
// them before and after the call, so a crash between a commit and its settlement costs no repeated work.
import { closedCryptoDay, closedSession, WarehouseDeferred } from './historyPilot.mjs';
import DEFAULT_POLICY, { evaluateTask, resolveInstrument } from './warehousePolicy.mjs';
import { openWarehouseQueue } from './warehouseQueue.mjs';

export const RUNNER_DEFAULTS = Object.freeze({
  tickMs: 250, idleMs: 30_000, busyMs: 1000, renewMs: 20_000, batch: 100,
  rateLimitMs: 60_000, errorMs: 30_000, busyTaskMs: 5000, minShrunkBars: 100,
});

/** Phases that only the initial full load plans; they need its durable authorization. */
const DEEP = new Set(['daily-depth', 'daily-full', 'validate']);

const fingerprint = need => [need.missing.length, need.missing.at(-1)?.start ?? 0, need.missing.at(-1)?.end ?? 0, need.estimatedBars];
/** Errors are reduced to a short code: a message could carry a URL, a header or a payload. */
function codeOf(error) {
  const http = /^Alpaca HTTP (\d{3})$/.exec(error?.message)?.[1];
  if (http) return 'http-' + http;
  return /^(Invalid chart history|History exceeded)/.test(error?.message) ? 'invalid-response' : 'provider-error';
}

/**
 * `capacity` must return true for any work to happen. `initialLoad: true` authorizes the full initial load of this
 * policy version; the authorization is stored, so a later restart continues it without the option. `symbols` limits
 * planning to a subset. `availableAfterMinutes` must be the pilot's. The returned object is internal administration.
 */
export function createWarehouseRunner({
  store, pilot, capacity, now = Date.now, policy = DEFAULT_POLICY, symbols, initialLoad = false,
  availableAfterMinutes, queueSettings = {}, log = () => {}, ...options
}) {
  const settings = { ...RUNNER_DEFAULTS, ...options };
  const queue = openWarehouseQueue(store, { ...queueSettings, enabled: true, clock: now });
  const markers = store.attach(db => {
    db.exec('CREATE TABLE IF NOT EXISTS warehouse_runner (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    const get = db.prepare('SELECT value FROM warehouse_runner WHERE key = ?');
    const set = db.prepare('INSERT OR REPLACE INTO warehouse_runner VALUES (?, ?)');
    return { get: key => get.get(key)?.value, set: (key, value) => { set.run(key, value); } };
  });

  const markets = symbols ? [...new Set(symbols.map(symbol => resolveInstrument(symbol, policy).market))] : ['stock', 'crypto'];
  const subset = symbols ? JSON.stringify([...symbols].sort()) : '*';
  const markerKey = (kind, market) => [kind, policy.version, market, subset].join('|');
  const allowed = symbols && new Set(symbols.map(symbol => resolveInstrument(symbol, policy).symbol));
  const granted = market => markers.get(markerKey('grant', market)) === '1';
  for (const market of markets) {
    if (initialLoad === true && !granted(market)) markers.set(markerKey('grant', market), '1');
  }

  const planning = new Map(); // Market to mode, while its plan is not completely queued.
  const boundaries = new Map(markets.map(market => [market, 0])); // When each market's next session closes.
  const shrunk = new Map(); // Task id to the bars of a block that fits the page budget.
  let readyAt = 0; // Before this instant the queue has nothing to offer, so it is not touched.
  const savedState = queue.state();
  let halted = savedState === 'running' ? undefined : savedState;
  let running = false, stopping = false, timer, inFlight, controller, lastResult = null;

  const sessionOf = (market, at) => market === 'crypto' ? closedCryptoDay(at) : closedSession(at, availableAfterMinutes);

  /** Once per boundary of each market (and at boot): decides whether its latest session still has to be planned. */
  function reconcile(at) {
    for (const market of markets) {
      if (at < boundaries.get(market)) continue;
      try {
        const { date, nextChange } = sessionOf(market, at);
        boundaries.set(market, nextChange);
        if (granted(market) && markers.get(markerKey('initial', market)) === undefined) planning.set(market, 'initial');
        else if (markers.get(markerKey('planned', market)) !== date) planning.set(market, 'recurring');
      } catch {
        boundaries.set(market, at + 3_600_000); // The calendar does not cover this date; the other market goes on.
        log('Warehouse runner: calendar-error');
      }
    }
  }

  /** Queues one chunk of one market's plan. */
  function planChunk(at) {
    const [market, mode] = planning.entries().next().value;
    const result = queue.enqueue({ market, mode, now: at, symbols, policy, availableAfterMinutes });
    if (result.refused === 'cancelled') {
      halted = 'cancelled';
      return { status: halted };
    }
    if (result.refused || result.complete) {
      planning.delete(market);
      readyAt = 0;
    }
    if (result.complete) {
      // The initial plan holds the session's recurring work too.
      if (mode === 'initial') markers.set(markerKey('initial', market), result.session);
      markers.set(markerKey('planned', market), result.session);
    }
    return { status: 'planned', market, mode, session: result.session, added: result.added };
  }

  function userTrafficBusy() {
    const traffic = pilot.warehouseTraffic();
    return traffic.waiting > 0 || traffic.waitingPages > 0 || traffic.running >= Math.max(1, traffic.limit - 1)
      || !!traffic.perMinute && traffic.pagesLastMinute >= traffic.perMinute * 0.75;
  }
  function safe() {
    try { return capacity?.() === true && !userTrafficBusy(); } catch { return false; }
  }

  const warehousePages = () => pilot.warehouseTraffic().pagesByPriority.warehouse.pages;
  const deferred = (task, retryAfterMs, reason, global = true) => ({ id: task.id, status: 'deferred', retryAfterMs, reason, global });
  // Provider rejections consume attempts. Waiting for our own shared budget does not.
  function rateLimited(task, hint = 0) {
    const backoff = Math.min(3_600_000, settings.rateLimitMs * 2 ** task.attempts);
    const jitter = Math.floor(Math.random() * backoff * 0.1);
    return { id: task.id, status: 'retry', global: true, reason: 'rate-limited',
      retryAfterMs: Math.max(hint, 60_000, backoff + jitter) };
  }

  const underReview = task => ({ id: task.id, status: 'blocked', reason: 'identity-review' });

  /** One daily batch for anchored series; whatever it cannot extend goes to individual loads. */
  async function dailyBatch(tasks, signal) {
    const result = await pilot.warehouseDaily(tasks.map(task => task.symbol), { session: tasks[0].session, signal });
    return tasks.map(task => {
      const { status, reason, fallback } = result.symbols[task.symbol];
      const individual = { id: task.id, status: 'yield', fallback: true, reason };
      if (status !== 'pending') {
        return evaluateTask(task, store, policy).done ? { id: task.id, status: 'done' } : individual;
      }
      if (reason === 'deferred') return { ...deferred(task, result.retryAfterMs, reason), fallback: result.pages > 0 };
      if (reason === 'rate-limited') return rateLimited(task, result.retryAfterMs);
      if (reason === 'unauthorized') return deferred(task, 0, reason, false);
      if (fallback) return individual;
      if (reason !== 'failed') return deferred(task, settings.busyTaskMs, reason, false);
      return { id: task.id, status: 'retry', reason: 'provider-error', retryAfterMs: settings.errorMs, global: true };
    });
  }

  /** At most one range block of one task. */
  async function single(task, need, signal) {
    let { block } = need;
    // A validation with missing coverage runs the matching repair, since its repair task may have given up.
    if (task.phase.startsWith('validate') && need.missing.length) {
      const phase = task.interval !== '1D' ? 'intraday' : task.phase === 'validate' ? 'daily-full' : 'daily-close';
      block = evaluateTask({ ...task, phase }, store, policy).block;
    }
    if (!block) return { id: task.id, status: 'retry', reason: 'unconfirmed' };
    const bars = Math.min(block.options.bars, shrunk.get(task.id) ?? Infinity);
    await pilot.range(block.symbol, block.interval, { ...block.options, bars, warehouse: true, signal });
    const after = evaluateTask(task, store, policy);
    if (after.done) {
      shrunk.delete(task.id);
      return { id: task.id, status: 'done' };
    }
    if (after.review) return underReview(task);
    const cursor = fingerprint(after);
    return JSON.stringify(cursor) === JSON.stringify(fingerprint(need))
      ? { id: task.id, status: 'retry', reason: 'no-progress' }
      : { id: task.id, status: 'yield', cursor };
  }

  /** Runs the claimed tasks and settles them with the pages they spent. */
  async function execute(lease, tasks, signal) {
    const outcomes = [], open = [];
    for (const task of tasks) {
      if ((allowed && !allowed.has(task.symbol)) || task.version !== policy.version || (DEEP.has(task.phase) && !granted(task.market))) {
        outcomes.push({ id: task.id, status: 'blocked', reason: 'not-authorized' });
      }
      else {
        try {
          const need = evaluateTask(task, store, policy);
          if (need.done) outcomes.push({ id: task.id, status: 'done' });
          else if (need.review) outcomes.push(underReview(task));
          else open.push({ task, need });
        } catch {
          outcomes.push({ id: task.id, status: 'blocked', reason: 'invalid-task' });
        }
      }
    }
    const pagesBefore = warehousePages();
    let unauthorized = false, aborted = false, code;
    if (open.length) {
      const [{ task, need }] = open;
      try {
        if (task.phase === 'daily-close' && !task.solo && task.session === sessionOf(task.market, now()).date) {
          outcomes.push(...await dailyBatch(open.map(item => item.task), signal));
          unauthorized = outcomes.some(item => item.reason === 'unauthorized');
        } else {
          outcomes.push(await single(task, need, signal));
          outcomes.push(...open.slice(1).map(item => deferred(item.task, settings.busyTaskMs, 'busy', false)));
        }
      } catch (error) {
        const all = make => outcomes.push(...open.map(item => make(item.task)));
        code = codeOf(error);
        if (signal.aborted) {
          aborted = true;
          all(item => deferred(item, 0, 'aborted', false));
        } else if (error instanceof WarehouseDeferred) {
          code = 'deferred';
          // Pages spent and then deferred: the block is larger than the budget, and repeating it would never finish.
          const spent = warehousePages() - pagesBefore;
          let exhausted = spent > 0;
          if (spent && need.block) {
            const bars = Math.min(need.block.options.bars, shrunk.get(task.id) ?? Infinity);
            if (bars > settings.minShrunkBars) {
              shrunk.set(task.id, Math.max(settings.minShrunkBars, Math.floor(bars / 2)));
              exhausted = false;
            }
          }
          all(item => exhausted
            ? { id: item.id, status: 'retry', reason: 'block-too-large', global: true, retryAfterMs: error.retryAfterMs }
            : deferred(item, error.retryAfterMs, code));
        } else if (code === 'http-429') {
          all(item => rateLimited(item, error.retryAfterMs));
        } else if (code === 'http-401' || code === 'http-403') {
          unauthorized = true;
          all(item => deferred(item, 0, 'unauthorized', false));
        } else {
          // An outage holds every task back; a rejected or unusable answer only concerns this one.
          const global = !code.startsWith('http-4') && code !== 'invalid-response';
          all(item => ({ id: item.id, status: 'retry', reason: code, global, retryAfterMs: global ? settings.errorMs : 0 }));
        }
        if (!aborted) log('Warehouse runner: ' + code);
      }
    }
    const pages = warehousePages() - pagesBefore;
    // An aborted call that spent nothing is simply released, without delaying its tasks.
    if ((!aborted || pages) && queue.settle(lease, outcomes, { pages }) === false && !aborted) return { status: 'lease' };
    if (unauthorized) {
      queue.pause();
      halted = 'paused';
    }
    const wait = Math.max(0, ...outcomes.filter(item => item.global ?? item.status === 'deferred').map(item => item.retryAfterMs ?? 0));
    readyAt = wait ? now() + wait : 0;
    const count = {};
    for (const { status } of outcomes) count[status] = (count[status] ?? 0) + 1;
    return { status: aborted ? 'aborted' : 'worked', phase: tasks[0].phase, tasks: tasks.length, outcomes: count, pages,
      ...(code && { error: code }) };
  }

  async function step(signal) {
    if (halted) return { status: halted };
    const at = now();
    reconcile(at);
    if (!planning.size && at < readyAt) return { status: 'idle' };
    if (!safe()) return { status: 'busy' };
    if (planning.size) return planChunk(at);
    const lease = queue.acquire();
    if (!lease) {
      readyAt = at + settings.idleMs;
      return { status: 'lease' };
    }
    let renewal;
    try {
      const { tasks, blocked, waitMs } = queue.claim(lease, { batch: settings.batch });
      if (!tasks.length) {
        if (blocked === 'paused' || blocked === 'cancelled') {
          halted = blocked;
          return { status: halted };
        }
        if (blocked === 'idle' && !waitMs) shrunk.clear();
        readyAt = waitMs ? at + waitMs : blocked === 'idle' ? Infinity : at + settings.idleMs;
        return { status: 'idle' };
      }
      renewal = setInterval(() => {
        let held = false;
        try { held = queue.renew(lease); } catch { /* Treated as a lost lease. */ }
        if (!held) controller.abort(new Error('Warehouse lease lost'));
      }, settings.renewMs);
      renewal.unref?.();
      return await execute(lease, tasks, signal);
    } finally {
      clearInterval(renewal);
      queue.release(lease);
    }
  }

  /** One unit of work: a planning chunk or one claim. Never rejects; a call during a tick joins it. */
  function tick() {
    if (inFlight) return inFlight;
    if (stopping) return Promise.resolve({ status: 'stopped' });
    controller = new AbortController();
    const { signal } = controller;
    // Deferred to a microtask so that `inFlight` is set before any work, the scheduling included.
    inFlight = Promise.resolve().then(() => signal.aborted ? { status: 'aborted' } : step(signal)).catch(() => {
      readyAt = now() + settings.errorMs;
      log('Warehouse runner: internal-error');
      return { status: 'error', error: 'internal' };
    }).then(result => {
      if (result.status !== 'idle') lastResult = { ...result, at: now() };
      inFlight = undefined;
      return result;
    });
    return inFlight;
  }

  const wakeAt = () => planning.size ? now() : Math.min(readyAt, ...boundaries.values());

  function delayAfter({ status }) {
    if (halted || status === 'error') return settings.idleMs;
    if (status === 'busy') return settings.busyMs;
    if (status === 'planned' || status === 'worked' && readyAt <= now()) return settings.tickMs;
    return Math.min(settings.idleMs, Math.max(settings.tickMs, wakeAt() - now()));
  }
  function schedule(delay) {
    timer = setTimeout(async () => {
      timer = undefined;
      const result = await tick();
      if (running && !timer) schedule(delayAfter(result));
    }, delay);
    timer.unref?.();
  }
  /** Cuts a sleep short after an administrative change. */
  function wake() {
    if (!running || !timer) return;
    clearTimeout(timer);
    schedule(0);
  }

  return {
    tick,
    start() {
      if (running || stopping) return;
      running = true;
      schedule(0);
    },
    /** Aborts the call in flight and resolves once it has ended. */
    async stop() {
      running = false;
      stopping = true;
      clearTimeout(timer);
      timer = undefined;
      controller?.abort(new Error('Warehouse runner stopped'));
      try { await inFlight; } finally { stopping = false; }
    },
    pause() {
      queue.pause();
      halted ??= 'paused';
    },
    resume() {
      queue.resume();
      halted = undefined;
      readyAt = 0;
      for (const market of markets) boundaries.set(market, 0);
      wake();
    },
    cancel() {
      queue.cancel();
      halted = 'cancelled';
      controller?.abort(new Error('Warehouse cancelled'));
    },
    retryFailed() {
      const count = queue.retryFailed();
      readyAt = 0;
      wake();
      return count;
    },
    /** Walks the whole queue: for on-demand administration only. */
    progress: () => queue.progress(),
    status: () => ({
      running, state: halted ?? 'running', planning: [...planning.keys()], wakeAt: wakeAt(),
      nextSession: Object.fromEntries([...boundaries].map(([market, at]) => [market, at || null])),
      lastResult,
    }),
  };
}
