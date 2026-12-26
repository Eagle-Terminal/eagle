import { statSync, statfsSync } from 'node:fs';
import { createWarehouseRunner } from './warehouseRunner.mjs';
import { openWarehouseQueue } from './warehouseQueue.mjs';

export function warehouseConfig(env, maxLoads) {
  const mode = env.EAGLE_WAREHOUSE_MODE ?? 'off';
  const path = env.EAGLE_HISTORY_DB;
  const volume = Number(env.EAGLE_WAREHOUSE_VOLUME_MB) * 1_000_000;
  if (mode === 'off') return { mode, path, volume };
  const pages = Number(env.EAGLE_WAREHOUSE_PAGES_PER_MINUTE ?? 60);
  if (!['recurring', 'initial'].includes(mode)) throw new Error('Invalid warehouse mode');
  if (!path?.trim() || path === ':memory:' || path.startsWith('file:') || maxLoads < 2) {
    throw new Error('The warehouse requires a persistent database and at least two load slots');
  }
  if (!Number.isSafeInteger(volume) || volume <= 0) throw new Error('Missing or invalid warehouse volume');
  if (!Number.isInteger(pages) || pages < 60 || pages > 90) throw new Error('Invalid warehouse page budget');
  return { mode, path, volume, pages };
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

export function warehouseService({ config, store, pilot, availableAfterMinutes, log, capacity = () => capacityOf(config) }) {
  const enabled = config.mode !== 'off';
  const growth = enabled && dailyGrowth(store);
  const safe = () => {
    const sample = capacity();
    if (!['normal', 'alert', 'review'].includes(sample.level)) return false;
    growth.observe(Date.now(), sample.bytes);
    return true;
  };
  const runner = enabled ? createWarehouseRunner({ store, pilot, log, availableAfterMinutes,
    initialLoad: config.mode === 'initial', capacity: safe }) : null;
  return {
    start: () => runner?.start(),
    stop: () => runner?.stop(),
    snapshot() {
      const traffic = pilot.warehouseTraffic();
      return { mode: config.mode, capacity: capacity(), growth: enabled ? growth.summary() : null,
        runner: runner?.status(), progress: runner?.progress(),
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
