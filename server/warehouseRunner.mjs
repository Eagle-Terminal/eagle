// Maintenance worker of the warehouse: plans each newly closed session into the durable queue and executes it one
// provider call at a time, at warehouse priority. It does nothing until tick() or start(), and only while the capacity
// callback answers true and user traffic leaves room. The stored spans are the cursor: every claim is evaluated against
// them before and after the call, so a crash between a commit and its settlement costs no repeated work.
//
// Two separate modes. The initial load is one authorization, named by `loadId`: it runs until none of its tasks is open,
// records its end in the database and stops for good; a restart continues it, and once ended the same name never runs
// again. The recurring maintenance runs only its own phases and never continues, blocks on or repeats an initial load.
import { closedCryptoDay, closedSession, WarehouseDeferred } from './historyPilot.mjs';
import DEFAULT_POLICY, { evaluateTask, PHASES, resolveInstrument } from './warehousePolicy.mjs';
import { openWarehouseQueue } from './warehouseQueue.mjs';

export const RUNNER_DEFAULTS = Object.freeze({
  tickMs: 250, idleMs: 30_000, busyMs: 1000, renewMs: 20_000, batch: 100,
  rateLimitMs: 60_000, errorMs: 30_000, busyTaskMs: 5000, minShrunkBars: 100,
  maxInternalErrors: 5,
});

export const DEFAULT_LOAD_ID = 'initial-1';
const LOAD_ID = /^[a-z0-9-]{1,40}$/;
export const isLoadId = value => typeof value === 'string' && LOAD_ID.test(value);

const createMarkers = db => {
  const get = db.prepare('SELECT value FROM warehouse_runner WHERE key = ?');
  const list = db.prepare("SELECT key, value FROM warehouse_runner WHERE key LIKE ? || '%' ORDER BY key");
  return { get: key => get.get(key)?.value, list: prefix => list.all(prefix) };
};
const MARKETS = ['stock', 'crypto'];
const loadKey = (id, subset = '*') => ['load', id, subset].join('|');
const isCount = value => Number.isSafeInteger(value) && value >= 0;
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(value + 'T00:00:00Z').toJSON()?.slice(0, 10) === value;
/** Damage has its own `problem` code: it stops the load at once, and is never repaired or written over. */
const damagedLoad = () => Object.assign(new Error('Invalid warehouse load record'), { problem: 'load-unread' });

/**
 * The load stored under `key` for `markets`, reduced to its known fields. Throws when the value is not a whole and
 * coherent record of that very key, so that damage never passes for a load, or for none. Every version that wrote
 * records wrote all these fields; only a load adopted as already ended has no count of unresolved tasks and no sessions.
 */
function parseLoad(key, value, markets = MARKETS) {
  let load;
  try { load = typeof value === 'string' ? JSON.parse(value) : undefined; } catch { /* Reported below. */ }
  const { id, version, state, startedAt, finishedAt, unresolved, pages, sessions, adopted } = load ?? {};
  const planned = sessions && typeof sessions === 'object' && !Array.isArray(sessions) ? Object.entries(sessions) : undefined;
  const valid = isLoadId(id) && key.startsWith(loadKey(id, '')) && typeof version === 'string' && /^[\w.-]+$/.test(version)
    && isCount(startedAt) && isCount(pages) && (adopted === undefined || adopted === true)
    && planned?.every(([market, session]) => markets.includes(market) && isDate(session))
    && (state === 'active' ? finishedAt === null && unresolved === null
      : state === 'complete' && isCount(finishedAt) && finishedAt >= startedAt
        && (isCount(unresolved) ? planned.length === markets.length : adopted && unresolved === null && !planned.length));
  if (!valid) throw damagedLoad();
  return { id, version, state, startedAt, finishedAt, unresolved, pages, sessions, ...(adopted && { adopted }) };
}
/** Reads the stored markers, creating nothing: `none` when no version of the worker ever ran. */
const readMarkers = (store, read, none) => store.attach(db =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'warehouse_runner'").get() ? read(createMarkers(db)) : none);
/** The recorded initial loads of the whole catalog, oldest first. */
export const readLoads = store => readMarkers(store, markers => markers.list('load|').filter(row => row.key.endsWith('|*'))
  .map(row => parseLoad(row.key, row.value)).sort((a, b) => a.startedAt - b.startedAt), []);

const fingerprint = need => [need.missing.length, need.missing.at(-1)?.start ?? 0, need.missing.at(-1)?.end ?? 0, need.estimatedBars];
/** Errors are reduced to a short code: a message could carry a URL, a header or a payload. */
export function internalCode(error) {
  // SQLite's own result code: 5 busy, 10 disk I/O, 11 corrupt, 13 full, 26 not a database.
  return Number.isInteger(error?.errcode) ? 'sqlite-' + (error.errcode & 255) : 'internal-error';
}
function codeOf(error) {
  const http = /^Alpaca HTTP (\d{3})$/.exec(error?.message)?.[1];
  if (http) return 'http-' + http;
  return /^(Invalid chart history|History exceeded)/.test(error?.message) ? 'invalid-response' : 'provider-error';
}

/**
 * `capacity` must return true for any work to happen. `initialLoad: true` runs the initial load named `loadId` instead of
 * the recurring maintenance. `symbols` limits either to a subset, which has its own load record. `availableAfterMinutes` must be the pilot's. The returned object is internal administration.
 */
export function createWarehouseRunner({
  store, pilot, capacity, now = Date.now, policy = DEFAULT_POLICY, symbols, initialLoad = false, loadId = DEFAULT_LOAD_ID,
  availableAfterMinutes, queueSettings = {}, log = () => {}, ...options
}) {
  if (!isLoadId(loadId)) throw new Error('Invalid warehouse load id');
  const settings = { ...RUNNER_DEFAULTS, ...options };
  const mode = initialLoad === true ? 'initial' : 'recurring';
  const phases = PHASES[mode];
  const markets = symbols ? [...new Set(symbols.map(symbol => resolveInstrument(symbol, policy).market))] : MARKETS;
  const subset = symbols ? JSON.stringify([...symbols].sort()) : '*';
  // The record of this initial load: { id, version, state: active | complete, startedAt, finishedAt, unresolved, pages,
  // sessions: { market: session whose whole plan is queued } }. It is checked before anything is created or changed.
  const ownKey = loadKey(loadId, subset);
  let stored = mode === 'initial' ? readMarkers(store, saved => saved.get(ownKey)) : undefined; // The row as last read or written.
  let load = stored === undefined ? undefined : parseLoad(ownKey, stored, markets);
  const queue = openWarehouseQueue(store, { ...queueSettings, enabled: true, clock: now });
  const markers = store.attach(db => {
    db.exec('CREATE TABLE IF NOT EXISTS warehouse_runner (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    const set = db.prepare('INSERT OR REPLACE INTO warehouse_runner VALUES (?, ?)');
    const add = db.prepare('INSERT INTO warehouse_runner VALUES (?, ?)');
    const replace = db.prepare('UPDATE warehouse_runner SET value = ? WHERE key = ? AND value = ?');
    return { ...createMarkers(db), set: (key, value) => { set.run(key, value); }, add: (key, value) => { add.run(key, value); },
      replace: (key, value, previous) => replace.run(value, key, previous).changes === 1 };
  });

  const markerKey = (kind, market) => [kind, policy.version, market, subset].join('|');
  const allowed = symbols && new Set(symbols.map(symbol => resolveInstrument(symbol, policy).symbol));
  if (mode === 'initial') load ??= createLoad();
  /** Writes this load over the row it last read or wrote, and over nothing else. */
  function saveLoad() {
    const value = JSON.stringify(load);
    if (!markers.replace(ownKey, value, stored)) throw damagedLoad();
    stored = value;
  }
  function createLoad() {
    const legacy = adoptLegacy();
    // A new authorization over an earlier load also gives what that one could not solve another set of attempts.
    if (!legacy && markers.list('load|').some(row => row.key.endsWith('|' + subset))) queue.retryFailed();
    const value = JSON.stringify(legacy
      ?? { id: loadId, version: policy.version, state: 'active', startedAt: now(), finishedAt: null, unresolved: null, pages: 0, sessions: {} });
    const created = parseLoad(ownKey, value, markets);
    markers.add(ownKey, value);
    stored = value;
    return created;
  }
  /** Until this version a load was a `grant` and an `initial` (all queued) marker per market, without an end. */
  function adoptLegacy() {
    if (loadId !== DEFAULT_LOAD_ID) return undefined;
    const marked = (kind, valid) => markers.list(kind + '|').map(row => ({ key: row.key.split('|'), value: row.value }))
      .filter(({ key }) => key.slice(3).join('|') === subset).map(({ key, value }) => {
        if (!valid(value)) throw damagedLoad();
        return key;
      });
    const grants = marked('grant', value => value === '1');
    if (!grants.length) return undefined;
    const queued = new Set(marked('initial', isDate).map(key => key[2]));
    const ended = markets.every(market => queued.has(market)) && !queue.progress(PHASES.initial).remaining;
    const at = now();
    return { id: loadId, version: grants.at(-1)[1], state: ended ? 'complete' : 'active', startedAt: at,
      finishedAt: ended ? at : null, unresolved: null, pages: 0, sessions: {}, adopted: true };
  }
  let finished = load?.state === 'complete';

  const planning = new Set(); // Markets whose plan is not completely queued.
  const boundaries = new Map(markets.map(market => [market, 0])); // When each market's next session closes.
  const shrunk = new Map(); // Task id to the bars of a block that fits the page budget.
  let readyAt = 0; // Before this instant the queue has nothing to offer, so it is not touched.
  const savedState = queue.state();
  let halted = savedState === 'running' ? undefined : savedState;
  let failure, errors = 0; // Consecutive internal errors; past the limit the worker stops and says why.
  let running = false, stopping = false, timer, inFlight, controller, lastResult = null;

  const sessionOf = (market, at) => market === 'crypto' ? closedCryptoDay(at) : closedSession(at, availableAfterMinutes);

  /**
   * Once per boundary of each market (and at boot): decides whether its latest session still has to be planned. An
   * initial load crossing a boundary is planned again for the new session: what is stored costs no page.
   */
  function reconcile(at) {
    for (const market of markets) {
      if (at < boundaries.get(market)) continue;
      try {
        const { date, nextChange } = sessionOf(market, at);
        boundaries.set(market, nextChange);
        const planned = load ? load.version === policy.version && load.sessions[market] : markers.get(markerKey('planned', market));
        if (planned !== date) planning.add(market);
      } catch {
        boundaries.set(market, at + 3_600_000); // The calendar does not cover this date; the other market goes on.
        log('Warehouse runner: calendar-error');
      }
    }
  }

  /** Queues one chunk of one market's plan. */
  function planChunk(at) {
    const [market] = planning;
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
      if (load) {
        if (load.version !== policy.version) { load.version = policy.version; load.sessions = {}; }
        load.sessions[market] = result.session;
        saveLoad();
      } else markers.set(markerKey('planned', market), result.session);
    }
    return { status: 'planned', market, mode, session: result.session, added: result.added };
  }

  /** Nothing of the initial load is left to do: its end is recorded and the worker stops. */
  function finishLoad() {
    const { byPhase } = queue.progress(phases);
    let unresolved = 0;
    for (const phase of phases) unresolved += (byPhase[phase]?.blocked ?? 0) + (byPhase[phase]?.exhausted ?? 0);
    Object.assign(load, { state: 'complete', finishedAt: Math.max(now(), load.startedAt), unresolved });
    saveLoad();
    finished = true;
    log(`Warehouse runner: initial load ${load.id} complete, ${unresolved} unresolved tasks`);
    return { status: 'complete' };
  }

  function userTrafficBusy() {
    const traffic = pilot.warehouseTraffic();
    return traffic.waiting > 0 || traffic.waitingPages > 0 || traffic.running >= Math.max(1, traffic.limit - 1)
      || !!traffic.perMinute && traffic.pagesLastMinute >= traffic.perMinute * 0.75;
  }
  /** Why no work may start now: `capacity`, without a confirmed place to store it, or `traffic`, while users need the room. */
  function heldBy() {
    try {
      if (capacity?.() !== true) return 'capacity';
      return userTrafficBusy() ? 'traffic' : undefined;
    } catch { return 'capacity'; }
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
      if ((allowed && !allowed.has(task.symbol)) || task.version !== policy.version) {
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
          // Pages spent before the budget ended are stored: the task goes on below them. Without that progress the block
          // is larger than the budget, and repeating it would never finish.
          const spent = warehousePages() - pagesBefore;
          const left = spent > 0 ? evaluateTask(task, store, policy) : need;
          const cursor = fingerprint(left);
          const progressed = JSON.stringify(cursor) !== JSON.stringify(fingerprint(need));
          let exhausted = spent > 0 && !progressed;
          if (exhausted && need.block) {
            const bars = Math.min(need.block.options.bars, shrunk.get(task.id) ?? Infinity);
            if (bars > settings.minShrunkBars) {
              shrunk.set(task.id, Math.max(settings.minShrunkBars, Math.floor(bars / 2)));
              exhausted = false;
            }
          }
          if (progressed) {
            const status = left.done ? 'done' : left.review ? 'blocked' : 'yield';
            outcomes.push({ id: task.id, status, ...(left.review && { reason: 'identity-review' }), ...(!left.done && { cursor }), global: true, retryAfterMs: error.retryAfterMs },
              ...open.slice(1).map(item => deferred(item.task, error.retryAfterMs, code)));
          } else all(item => exhausted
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
    if (load && pages) {
      load.pages += pages;
      saveLoad();
    }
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
    if (finished) return { status: 'complete' };
    if (failure) return { status: 'failed', error: failure };
    if (halted) return { status: halted };
    const at = now();
    reconcile(at);
    if (!planning.size && at < readyAt) return { status: 'idle' };
    const reason = heldBy();
    if (reason) return { status: 'busy', reason };
    if (planning.size) return planChunk(at);
    const lease = queue.acquire();
    if (!lease) {
      readyAt = at + settings.idleMs;
      return { status: 'lease' };
    }
    let renewal;
    try {
      const { tasks, blocked, waitMs } = queue.claim(lease, { batch: settings.batch, phases });
      if (!tasks.length) {
        if (blocked === 'paused' || blocked === 'cancelled') {
          halted = blocked;
          return { status: halted };
        }
        if (blocked === 'idle' && !waitMs) {
          shrunk.clear();
          if (load && markets.every(market => load.sessions[market])) return finishLoad();
        }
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
    inFlight = Promise.resolve().then(() => signal.aborted ? { status: 'aborted' } : step(signal)).then(result => {
      if (result.status !== 'busy') errors = 0;
      return result;
    }, error => {
      const code = error?.problem ?? internalCode(error);
      readyAt = now() + settings.errorMs;
      if (error?.problem || ++errors >= settings.maxInternalErrors) failure = code;
      log(`Warehouse runner: ${code}${failure ? ', stopped' : ''}`);
      return { status: failure ? 'failed' : 'error', error: code };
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
      if (finished || failure) running = false;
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
      if (running || stopping || finished) return;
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
      halted = failure = undefined;
      errors = 0;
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
    progress: () => queue.progress(phases),
    status: () => ({
      mode, running, state: finished ? 'complete' : failure ? 'failed' : halted ?? 'running', failure, load: load && { ...load, sessions: { ...load.sessions } }, planning: [...planning], wakeAt: wakeAt(),
      nextSession: Object.fromEntries([...boundaries].map(([market, at]) => [market, at || null])),
      lastResult,
    }),
  };
}
