import { statSync, statfsSync } from 'node:fs';
import { createWarehouseRunner, DEFAULT_LOAD_ID, internalCode, isLoadId, readLoads } from './warehouseRunner.mjs';
import { openWarehouseQueue } from './warehouseQueue.mjs';

// The warehouse is optional: nothing that goes wrong here may stop the service that draws the charts. A problem turns
// the maintenance off, never on, and reaches the Monitor as one of a few fixed codes, without values or messages.
const invalid = (problem, message) => Object.assign(new Error(message), { problem });

/** The validated configuration; throws, with a `problem` code, when it cannot be used. */
export function warehouseConfig(env, maxLoads) {
  const mode = env.EAGLE_WAREHOUSE_MODE ?? 'off';
  const path = env.EAGLE_HISTORY_DB;
  const volume = Number(env.EAGLE_WAREHOUSE_VOLUME_MB) * 1_000_000;
  if (mode === 'off') return { mode, path, volume };
  const pages = Number(env.EAGLE_WAREHOUSE_PAGES_PER_MINUTE ?? 60);
  const loadId = env.EAGLE_WAREHOUSE_LOAD_ID ?? DEFAULT_LOAD_ID;
  if (!['recurring', 'initial'].includes(mode)) throw invalid('mode-invalid', 'Invalid warehouse mode');
  if (!path?.trim() || path === ':memory:' || path.startsWith('file:')) throw invalid('database-missing', 'The warehouse requires a persistent database');
  if (maxLoads < 2) throw invalid('slots-insufficient', 'The warehouse requires at least two load slots');
  if (!env.EAGLE_WAREHOUSE_VOLUME_MB?.trim()) throw invalid('capacity-missing', 'Missing warehouse volume');
  if (!Number.isSafeInteger(volume) || volume <= 0) throw invalid('capacity-invalid', 'Invalid warehouse volume');
  if (!Number.isInteger(pages) || pages < 60 || pages > 90) throw invalid('pages-invalid', 'Invalid warehouse page budget');
  if (!isLoadId(loadId)) throw invalid('load-id-invalid', 'Invalid warehouse load id');
  return { mode, path, volume, pages, loadId };
}

/** What the service runs with: the configuration, or the maintenance off with the `problem` that made it so. */
export function warehouseSettings(env, maxLoads) {
  try {
    const config = warehouseConfig(env, maxLoads);
    return { ...config, configured: config.mode };
  } catch (error) {
    const mode = env.EAGLE_WAREHOUSE_MODE;
    return { mode: 'off', configured: ['recurring', 'initial'].includes(mode) ? mode : 'invalid', problem: error.problem ?? 'configuration-invalid',
      path: env.EAGLE_HISTORY_DB, volume: Number(env.EAGLE_WAREHOUSE_VOLUME_MB) * 1_000_000 };
  }
}

// Filesystem free space can reflect a different quota than the one the operator purchased.
// Respect both limits, including transient WAL space. Never infer that a failed stat means zero usage.
export function capacityOf({ path, volume }, stat = statSync, fs = statfsSync) {
  if (!path || path === ':memory:') return { level: 'unknown' };
  try {
    const { blocks, bsize, bavail } = fs(path);
    const total = blocks * bsize, free = bavail * bsize;
    const bytes = stat(path).size + ['-wal', '-shm'].reduce((sum, ext) =>
      sum + (stat(path + ext, { throwIfNoEntry: false })?.size ?? 0), 0);
    if (!(total > 0 && free >= 0 && free <= total && bytes >= 0 && Number.isSafeInteger(volume) && volume > 0)) {
      return { level: 'unknown', bytes };
    }
    const percent = Math.max(bytes / volume, (total - free) / total) * 100;
    return { bytes, volume, free: Math.max(0, Math.min(free, volume - bytes)), percent,
      level: percent > 85 ? 'suspend' : percent > 75 ? 'review' : percent > 60 ? 'alert' : 'normal' };
  } catch { return { level: 'unknown' }; }
}

// A daily sample of physical size, including transient files. Never remove historical prices.
function dailyGrowth(store) {
  return store.attach(db => {
    db.exec('CREATE TABLE IF NOT EXISTS warehouse_size (day INTEGER PRIMARY KEY, bytes INTEGER NOT NULL)');
    const insert = db.prepare('INSERT OR IGNORE INTO warehouse_size VALUES (?, ?)');
    const trim = db.prepare('DELETE FROM warehouse_size WHERE day < ?');
    const samples = db.prepare('SELECT day, bytes FROM warehouse_size ORDER BY day');
    let recorded;
    return {
      observe(now, bytes) {
        const day = Math.floor(now / 86_400_000);
        if (day === recorded || !Number.isSafeInteger(bytes)) return;
        insert.run(day, bytes);
        trim.run(day - 30);
        recorded = day;
      },
      summary() {
        const list = samples.all();
        if (list.length < 2) return null;
        const first = list[0], last = list.at(-1), previous = list.at(-2);
        return { days: last.day - first.day, daily: last.day - previous.day === 1 ? last.bytes - previous.bytes : null,
          monthly: Math.round(30 * (last.bytes - first.bytes) / (last.day - first.day)) };
      },
    };
  });
}

const USABLE = new Set(['normal', 'alert', 'review']);

export function warehouseService({ config, store, pilot, availableAfterMinutes, log = () => {}, capacity = () => capacityOf(config) }) {
  // What keeps the maintenance from working, as a code for the Monitor. `startup` lasts until the next restart.
  let startup = config.problem, growth = null, runner = null, growthFailed = false;
  if (startup) log('Warehouse off: ' + startup);
  const measure = () => { try { return capacity() ?? { level: 'unknown' }; } catch { return { level: 'unknown' }; } };
  const safe = () => {
    const sample = measure();
    if (!USABLE.has(sample.level)) return false;
    // The size samples only feed a projection: losing one never matters more than the work itself.
    try { growth?.observe(Date.now(), sample.bytes); }
    catch (error) { if (!growthFailed) log('Warehouse size sample: ' + internalCode(error)); growthFailed = true; }
    return true;
  };
  if (!startup && config.mode !== 'off') {
    try {
      // First, since it refuses a damaged load record before anything is written.
      runner = createWarehouseRunner({ store, pilot, log, availableAfterMinutes, initialLoad: config.mode === 'initial',
        loadId: config.loadId, capacity: safe });
      growth = dailyGrowth(store);
    } catch (error) {
      startup = error?.problem ?? 'queue-unavailable';
      runner = null;
      log(`Warehouse off: ${startup}, ${internalCode(error)}`);
    }
  }

  /** What the worker is doing: off, suspended, failed, complete, paused, cancelled, yielding, working or waiting. */
  function activityOf(status, progress, sample) {
    if (startup) return 'suspended';
    if (!status) return 'off';
    if (status.state !== 'running') return status.state;
    if (!USABLE.has(sample.level)) return 'suspended';
    if (!status.running) return 'off';
    if (status.lastResult?.reason === 'traffic') return 'yielding';
    return status.planning.length || progress?.remaining ? 'working' : 'waiting';
  }
  return {
    start() {
      try { runner?.start(); } catch (error) { startup = 'queue-unavailable'; log('Warehouse off: ' + internalCode(error)); }
    },
    stop: () => runner?.stop(),
    /**
     * Never throws because of the warehouse: a part that cannot be read is left out and named in `problem`, which alone
     * does not mean that the maintenance stopped (`activity` does). `loadUnavailable`: there may be a load, but its
     * record cannot be read; without it, `load: null` means that none ever ran.
     */
    snapshot() {
      const traffic = pilot.warehouseTraffic(), sample = measure();
      let unread;
      const read = (work, code, failed) => {
        try { return work(); }
        catch (error) {
          const internal = internalCode(error);
          unread ??= internal === 'internal-error' ? code : internal;
          return failed;
        }
      };
      const status = runner?.status(), progress = runner ? read(() => runner.progress(), 'queue-unread') : undefined;
      const activity = activityOf(status, progress, sample);
      // Every part is read before `problem` is decided.
      const summary = growth ? read(() => growth.summary(), 'growth-unread') ?? null : null;
      const reviews = store ? read(() => store.review(), 'reviews-unread') ?? [] : [];
      const unverified = store ? read(() => store.unverified().length, 'coverage-unread') ?? 0 : 0;
      const UNREAD = {};
      const recorded = status?.failure === 'load-unread' ? UNREAD : status?.load ?? (store ? read(() => readLoads(store).at(-1), 'load-unread', UNREAD) : undefined);
      const loadUnavailable = recorded === UNREAD;
      const problem = startup ?? status?.failure ?? unread ?? (runner && status.state === 'running' && !USABLE.has(sample.level)
        ? sample.level === 'suspend' ? 'capacity-full' : 'capacity-unread' : null);
      // The latest initial load, also after its mode was turned off. One left open by any other state is interrupted.
      const load = !loadUnavailable && recorded && { ...recorded, state: recorded.state === 'active' && !['working', 'yielding', 'waiting'].includes(activity)
        || recorded.state === 'active' && config.mode !== 'initial' ? 'interrupted' : recorded.state };
      return { mode: config.mode, configured: config.configured ?? config.mode, activity, problem, load: load || null, loadUnavailable, reviews, unverified,
        capacity: sample, growth: summary, runner: status, progress,
        traffic: { ...traffic.warehouse, pages: traffic.pagesByPriority.warehouse.pages,
          totalPagesLastMinute: traffic.pagesLastMinute, sharedLimit: traffic.perMinute } };
    },
  };
}

// Offline operator only, with the service stopped and the intended store already open. No control over HTTP.
export function warehouseControl(store, action) {
  if (!['pause', 'resume', 'cancel', 'retryFailed'].includes(action)) throw new Error('Invalid warehouse command');
  const queue = openWarehouseQueue(store, { enabled: true });
  queue[action]();
  return queue.progress();
}
