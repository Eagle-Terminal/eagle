// Execution ledger of the warehouse: which planned tasks exist, who may run them and how they ended. It holds no bars
// and no credentials, and never calls a provider. It shares the history store's connection (the only database writer).
//
// Contract of the runner: acquire a lease, claim, re-evaluate the durable spans (evaluateTask), do at most one async
// call, commit the bars, evaluate again, then settle. A crash between the commit and settle() replays the task, and the
// evaluation of the replay finds the work already stored.
import { randomUUID } from 'node:crypto';
import DEFAULT_POLICY, { latestSession, PHASES, planTasks } from './warehousePolicy.mjs';

export const QUEUE_DEFAULTS = Object.freeze({
  leaseMs: 60_000, maxAttempts: 5, maxYields: 500, retryBaseMs: 30_000, retryMaxMs: 3_600_000,
  minDeferMs: 1000, chunk: 200, maxBatch: 100, etaWindowMs: 10 * 60_000, failedLimit: 50,
});

const PHASE_ORDER = { 'daily-close': 0, 'daily-depth': 1, intraday: 2, 'daily-full': 3, validate: 4, 'validate-recent': 4 };
const OUTCOMES = new Set(['done', 'yield', 'deferred', 'retry', 'blocked']);
// Only short codes are persisted: an error message could carry a URL, a header or a payload.
const reasonCode = reason => reason === undefined || reason === null ? null
  : /^[a-z0-9-]{1,40}$/.test(reason) ? reason : 'error';
// Statements take the phases as a JSON list, so work of another mode neither runs nor holds a series back.
const ALL_PHASES = [...new Set(Object.values(PHASES).flat())];
const IN_PHASES = 'IN (SELECT value FROM json_each(?1))';
const IDLE = "status IN ('pending', 'blocked', 'exhausted')"; // Not running and not finished.
const TASK = `id, phase, symbol, market, grp AS "group", interval, series AS key, session, version, attempts, cursor, solo`;

function createSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS warehouse_tasks (
      seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, version TEXT NOT NULL, phase TEXT NOT NULL, symbol TEXT NOT NULL,
      market TEXT NOT NULL, grp TEXT NOT NULL, interval TEXT NOT NULL, series TEXT NOT NULL, session TEXT NOT NULL,
      rank INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', cursor TEXT, attempts INTEGER NOT NULL DEFAULT 0,
      yields INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, solo INTEGER NOT NULL DEFAULT 0,
      reason TEXT, claim TEXT, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS warehouse_ready ON warehouse_tasks (rank, seq) WHERE status = 'pending';
    CREATE INDEX IF NOT EXISTS warehouse_open ON warehouse_tasks (series, rank, seq) WHERE status IN ('pending', 'running');
    CREATE INDEX IF NOT EXISTS warehouse_series ON warehouse_tasks (series, phase, session);
    CREATE INDEX IF NOT EXISTS warehouse_status ON warehouse_tasks (status, next_at);
    CREATE INDEX IF NOT EXISTS warehouse_finished ON warehouse_tasks (status, updated);
    CREATE TABLE IF NOT EXISTS warehouse_jobs (
      key TEXT PRIMARY KEY, market TEXT NOT NULL, session TEXT NOT NULL, planned INTEGER NOT NULL, complete INTEGER NOT NULL);
    -- Latest session and policy version per market, and the initial-plan markers.
    CREATE TABLE IF NOT EXISTS warehouse_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS warehouse_control (
      one INTEGER PRIMARY KEY CHECK (one = 1), state TEXT NOT NULL, cooldown INTEGER NOT NULL,
      token TEXT, expires INTEGER NOT NULL, fence INTEGER NOT NULL);
    INSERT OR IGNORE INTO warehouse_control VALUES (1, 'running', 0, NULL, 0, 0);
  `);
}

/**
 * The queue of a history store, on its connection. Creates the tables only when `enabled` is true; otherwise returns
 * null and touches nothing.
 */
export function openWarehouseQueue(store, { enabled = false, ...settings } = {}) {
  return enabled === true ? store.attach(db => createQueue(db, settings)) : null;
}

function createQueue(db, { clock = Date.now, ...settings }) {
  const config = { ...QUEUE_DEFAULTS, ...settings };
  createSchema(db);

  // The indexes are forced: without statistics SQLite may pick a status index, which sorts every pending task and makes
  // the per-series check quadratic.
  const eligible = extra => `SELECT ${TASK} FROM warehouse_tasks AS t INDEXED BY warehouse_ready
    WHERE t.status = 'pending' AND t.phase ${IN_PHASES} AND t.next_at <= ?2${extra}
    AND NOT EXISTS (SELECT 1 FROM warehouse_tasks AS e INDEXED BY warehouse_open
      WHERE e.series = t.series AND e.status IN ('pending', 'running') AND e.phase ${IN_PHASES}
      AND (e.rank < t.rank OR (e.rank = t.rank AND e.seq < t.seq)))
    ORDER BY t.rank, t.seq LIMIT ?`;
  const q = {
    control: db.prepare('SELECT state, cooldown, token, expires, fence FROM warehouse_control'),
    setState: db.prepare('UPDATE warehouse_control SET state = ?'),
    setLease: db.prepare('UPDATE warehouse_control SET token = ?, expires = ?, fence = ?'),
    cool: db.prepare('UPDATE warehouse_control SET cooldown = max(cooldown, ?)'),
    meta: db.prepare('SELECT value FROM warehouse_meta WHERE key = ?'),
    setMeta: db.prepare('INSERT OR REPLACE INTO warehouse_meta VALUES (?, ?)'),
    job: db.prepare('SELECT planned, complete FROM warehouse_jobs WHERE key = ?'),
    setJob: db.prepare('INSERT OR REPLACE INTO warehouse_jobs VALUES (?, ?, ?, ?, ?)'),
    add: db.prepare(`INSERT OR IGNORE INTO warehouse_tasks
      (id, version, phase, symbol, market, grp, interval, series, session, rank, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    // Runs once per added task, so it must seek by series.
    supersede: db.prepare(`UPDATE warehouse_tasks INDEXED BY warehouse_series SET status = 'superseded', updated = ?
      WHERE series = ? AND phase = ? AND session < ? AND ${IDLE}`),
    supersedeVersions: db.prepare(`UPDATE warehouse_tasks SET status = 'superseded', updated = ?
      WHERE market = ? AND version <> ? AND ${IDLE}`),
    pruneTasks: db.prepare("DELETE FROM warehouse_tasks WHERE market = ? AND session < ? AND status IN ('done', 'superseded')"),
    pruneJobs: db.prepare('DELETE FROM warehouse_jobs WHERE market = ? AND session < ?'),
    newer: db.prepare('SELECT 1 FROM warehouse_tasks WHERE series = ? AND phase = ? AND session > ? LIMIT 1'),
    running: db.prepare("SELECT * FROM warehouse_tasks INDEXED BY warehouse_status WHERE status = 'running'"),
    claimed: db.prepare("SELECT * FROM warehouse_tasks WHERE id = ? AND status = 'running' AND claim = ?"),
    first: db.prepare(eligible('')),
    // Daily closes own the ranks below 100, which bounds the scan when fewer than a full batch remain.
    batch: db.prepare(eligible(" AND t.rank < 100 AND t.phase = 'daily-close' AND t.market = ? AND t.session = ? AND t.solo = 0")),
    take: db.prepare("UPDATE warehouse_tasks SET status = 'running', claim = ?, updated = ? WHERE id = ?"),
    nextAt: db.prepare(`SELECT min(next_at) AS at FROM warehouse_tasks WHERE status = 'pending' AND phase ${IN_PHASES} AND next_at > ?2`),
    finish: db.prepare(`UPDATE warehouse_tasks SET status = ?, cursor = ?, attempts = ?, yields = ?, next_at = ?, solo = ?,
      reason = ?, claim = NULL, updated = ? WHERE seq = ?`),
    cancel: db.prepare("UPDATE warehouse_tasks SET status = 'cancelled', claim = NULL, updated = ? WHERE status IN ('pending', 'running')"),
    cancelled: db.prepare("SELECT seq, series, phase, session, version, market FROM warehouse_tasks WHERE status = 'cancelled'"),
    revive: db.prepare('UPDATE warehouse_tasks SET status = ?, next_at = 0, updated = ? WHERE seq = ?'),
    retryFailed: db.prepare(`UPDATE warehouse_tasks SET status = 'pending', attempts = 0, yields = 0, cursor = NULL,
      next_at = 0, reason = NULL, updated = ? WHERE status IN ('blocked', 'exhausted')`),
    counts: db.prepare('SELECT phase, status, count(*) AS count FROM warehouse_tasks GROUP BY phase, status'),
    sessions: db.prepare(`SELECT market, session, max(updated) AS lastAt, count(DISTINCT symbol) AS instruments,
      sum(status IN ('pending','running') AND phase ${IN_PHASES}) AS remaining
      FROM warehouse_tasks WHERE session = (SELECT value FROM warehouse_meta WHERE key = 'session|' || warehouse_tasks.market)
      GROUP BY market, session`),
    failures: db.prepare(`SELECT status, reason, count(*) AS count FROM warehouse_tasks
      WHERE reason IS NOT NULL AND status IN ('pending', 'blocked', 'exhausted') GROUP BY status, reason`),
    recent: db.prepare("SELECT count(*) AS count, min(updated) AS first FROM warehouse_tasks WHERE status = 'done' AND updated > ?"),
    failed: db.prepare(`SELECT symbol, interval, phase, session, attempts, next_at AS nextAt, reason FROM warehouse_tasks
      WHERE status IN ('blocked', 'exhausted') OR (status = 'pending' AND attempts > 0) ORDER BY updated DESC, seq LIMIT ?`),
    addPages: db.prepare(`INSERT INTO warehouse_meta VALUES ('pages', ?)
      ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + CAST(excluded.value AS INTEGER)`),
  };

  const transaction = work => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  /** The control row when `lease` is the current, unexpired one. */
  const held = lease => {
    const control = q.control.get();
    return lease && control.token === lease.token && control.expires > clock() ? control : null;
  };
  /** A newer target or policy replaced this task while it ran. */
  const replaced = row => !!q.newer.get(row.series, row.phase, row.session)
    || q.meta.get('version|' + row.market)?.value !== row.version;
  const delayOf = attempts => Math.min(config.retryMaxMs, config.retryBaseMs * 2 ** (attempts - 1));

  /** Writes the new state of a running task. */
  function finish(row, { status, cursor = row.cursor, attempts = row.attempts, yields = row.yields, nextAt = 0, solo = row.solo, reason = null }) {
    const final = status !== 'done' && replaced(row) ? 'superseded' : status;
    q.finish.run(final, cursor, attempts, yields, nextAt, solo, reason, clock(), row.seq);
  }
  /** Charges an attempt and returns when the backoff ends, which still holds for the others once exhausted. */
  function fail(row, reason, { solo = row.solo, retryAfterMs = 0, cursor } = {}) {
    const attempts = row.attempts + 1;
    const exhausted = attempts >= config.maxAttempts;
    const until = clock() + Math.max(delayOf(attempts), retryAfterMs);
    finish(row, { status: exhausted ? 'exhausted' : 'pending', attempts, nextAt: exhausted ? 0 : until, solo, reason, cursor });
    return until;
  }

  function apply(row, outcome) {
    const solo = outcome.fallback ? 1 : row.solo;
    const reason = reasonCode(outcome.reason);
    const cursor = outcome.cursor === undefined ? undefined : JSON.stringify(outcome.cursor);
    if (cursor?.length > 500) throw new Error('Warehouse cursor too large');
    const wait = outcome.retryAfterMs > 0 ? Math.ceil(outcome.retryAfterMs) : 0;
    let nextAt = 0;
    if (outcome.status === 'done') finish(row, { status: 'done', solo });
    else if (outcome.status === 'blocked') finish(row, { status: 'blocked', solo, reason, cursor });
    else if (outcome.status === 'retry') nextAt = fail(row, reason ?? 'error', { solo, retryAfterMs: wait, cursor });
    else if (outcome.status === 'deferred') {
      // Waiting for budget or a slot is not a failure: no attempt is charged.
      nextAt = clock() + Math.max(config.minDeferMs, wait);
      finish(row, { status: 'pending', nextAt, solo, reason, cursor });
    } else {
      const switched = solo && !row.solo;
      // The same cursor again means the block stored nothing new; counted as a failure so that it cannot spin.
      if (!switched && (cursor === undefined || cursor === row.cursor)) nextAt = fail(row, 'no-progress', { solo });
      else if (row.yields + 1 >= config.maxYields) finish(row, { status: 'exhausted', solo, reason: 'too-many-chunks', cursor });
      else {
        nextAt = wait ? clock() + wait : 0;
        finish(row, { status: 'pending', attempts: 0, yields: row.yields + 1, nextAt, solo, reason, cursor });
      }
    }
    // `global` holds every claim back (HTTP 429, page budget). Deferrals are global unless told otherwise.
    // A blocked or exhausted task has no next attempt, but the provider's wait still applies to the others.
    const until = nextAt || (wait ? clock() + wait : 0);
    if (until && (outcome.global ?? outcome.status === 'deferred')) q.cool.run(until);
  }

  return {
    /**
     * Stores the next `limit` tasks of one market's plan of its latest closed session, continuing where the last call
     * stopped. Call it again (yielding in between) until `complete`. Repeating a stored plan changes nothing, and a
     * task that already exists (the modes share ids) is left as it is.
     */
    enqueue({ market, mode = 'initial', now = clock(), symbols, policy = DEFAULT_POLICY, availableAfterMinutes, limit = config.chunk }) {
      if (market !== 'stock' && market !== 'crypto') throw new Error('Unknown market: ' + market);
      if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid enqueue limit');
      const session = latestSession(market === 'crypto', now, availableAfterMinutes).date;
      const key = [policy.version, mode, market, session, symbols ? JSON.stringify(symbols) : '*'].join('|');
      return transaction(() => {
        const result = { session, added: 0, complete: false };
        if (q.control.get().state === 'cancelled') return { ...result, refused: 'cancelled' };
        const previous = q.meta.get('session|' + market)?.value ?? '';
        if (session < previous) return { ...result, refused: 'stale-session' };
        const job = q.job.get(key);
        const versionChanged = q.meta.get('version|' + market)?.value !== policy.version;
        if (job?.complete && !versionChanged) return { ...result, complete: true };
        const offset = job && !job.complete ? job.planned : 0;
        const ranks = [...Object.keys(policy.groups), 'D'];
        let index = 0, planned = offset, more = false;
        for (const task of planTasks({ now, mode, symbols, markets: [market], policy, availableAfterMinutes })) {
          if (index++ < offset) continue;
          if (planned - offset === limit) { more = true; break; }
          planned++;
          const rank = PHASE_ORDER[task.phase] * 100 + ranks.indexOf(task.group);
          const { changes } = q.add.run(task.id, policy.version, task.phase, task.symbol, task.market, task.group,
            task.interval, task.key, task.session, rank, clock());
          if (!changes) continue;
          result.added++;
          q.supersede.run(clock(), task.key, task.phase, task.session);
        }
        if (versionChanged) q.supersedeVersions.run(clock(), market, policy.version);
        if (versionChanged || session !== previous) q.setMeta.run('start|' + market, String(clock()));
        q.setMeta.run('session|' + market, session);
        q.setMeta.run('version|' + market, policy.version);
        q.setJob.run(key, market, session, planned, more ? 0 : 1);
        if (!more) {
          // Only finished rows of past sessions are dropped; bars are never touched.
          q.pruneTasks.run(market, session);
          q.pruneJobs.run(market, session);
          // Marked only once the whole catalog is queued, so an interrupted deep load is planned again.
          if (mode === 'initial' && !symbols) q.setMeta.run(`initial|${policy.version}|${market}`, session);
        }
        return { ...result, complete: !more };
      });
    },
    /** The session whose full initial plan was queued, if any: afterwards schedule the recurring mode. */
    initialSession: (market, version = DEFAULT_POLICY.version) => q.meta.get(`initial|${version}|${market}`)?.value,

    state: () => q.control.get().state,
    /** The one global lease, or null while another holds it. Work left by an expired or lost lease is taken over. */
    acquire() {
      return transaction(() => {
        const control = q.control.get();
        if (control.token && control.expires > clock()) return null;
        for (const row of q.running.all()) fail(row, 'abandoned', { solo: 1 });
        const lease = { token: randomUUID(), fence: control.fence + 1 };
        q.setLease.run(lease.token, clock() + config.leaseMs, lease.fence);
        return lease;
      });
    },
    /** False when the lease is lost or the queue was cancelled: the runner must abort its call. */
    renew(lease) {
      return transaction(() => {
        const control = held(lease);
        if (!control || control.state === 'cancelled') return false;
        q.setLease.run(control.token, clock() + config.leaseMs, control.fence);
        return true;
      });
    },
    /** Gives the lease up; unsettled tasks return to the queue without a charge. */
    release(lease) {
      return transaction(() => {
        const control = held(lease);
        if (!control) return false;
        for (const row of q.running.all()) finish(row, { status: 'pending', reason: row.reason });
        q.setLease.run(null, 0, control.fence);
        return true;
      });
    },
    /**
     * The next eligible task, or up to `batch` daily-close tasks of one market and session. Returns { tasks } or
     * { tasks: [], blocked, waitMs? } where blocked is lease, paused, cancelled, outstanding, cooldown or idle. Only tasks
     * of `phases` are offered; idle without `waitMs` means that none of them is left.
     */
    claim(lease, { batch = 1, phases = ALL_PHASES } = {}) {
      if (!Number.isInteger(batch) || batch < 1 || batch > config.maxBatch) throw new Error('Unsupported batch size');
      const scope = JSON.stringify(phases);
      return transaction(() => {
        const none = (blocked, waitMs) => ({ tasks: [], blocked, ...(waitMs && { waitMs }) });
        const control = held(lease);
        if (!control) return none('lease');
        if (control.state !== 'running') return none(control.state);
        if (q.running.get()) return none('outstanding');
        const at = clock();
        if (control.cooldown > at) return none('cooldown', control.cooldown - at);
        let rows = q.first.all(scope, at, 1);
        if (!rows.length) {
          const next = q.nextAt.get(scope, at).at;
          return none('idle', next === null ? undefined : next - at);
        }
        const [first] = rows;
        if (batch > 1 && first.phase === 'daily-close' && !first.solo) rows = q.batch.all(scope, at, first.market, first.session, batch);
        for (const row of rows) q.take.run(lease.token, at, row.id);
        q.setLease.run(control.token, at + config.leaseMs, control.fence);
        return { tasks: rows.map(row => ({ ...row, cursor: row.cursor === null ? null : JSON.parse(row.cursor), solo: !!row.solo })) };
      });
    },
    /**
     * Records outcomes of claimed tasks, after their bars are committed: { id, status, reason?, cursor?, retryAfterMs?,
     * fallback?, global? } with status done, yield, deferred, retry or blocked. Returns how many applied, or false,
     * writing nothing, when the lease is stale. `pages` is what the whole call spent; it is counted only if an outcome
     * applied, so a repeated settlement adds nothing.
     */
    settle(lease, outcomes, { pages = 0 } = {}) {
      if (!outcomes.every(outcome => OUTCOMES.has(outcome.status))) throw new Error('Unknown warehouse outcome');
      if (!Number.isSafeInteger(pages) || pages < 0) throw new Error('Invalid page count');
      return transaction(() => {
        if (!held(lease)) return false;
        let applied = 0;
        for (const outcome of outcomes) {
          const row = q.claimed.get(outcome.id, lease.token);
          if (!row) continue;
          apply(row, outcome);
          applied++;
        }
        if (applied && pages) q.addPages.run(pages);
        return applied;
      });
    },

    // ---- Admin controls ----
    /** Stops new claims; the task in flight may still be settled. */
    pause: () => transaction(() => {
      if (q.control.get().state === 'running') q.setState.run('paused');
    }),
    /** Cancels every unfinished task, revokes the lease and refuses new plans until resume(). */
    cancel: () => transaction(() => {
      q.setState.run('cancelled');
      // A late settlement must not match a claim made after resume(); the fence keeps increasing.
      q.setLease.run(null, 0, q.control.get().fence);
      q.cancel.run(clock());
    }),
    /** Continues after a pause or a cancel; cancelled tasks return unless something newer replaced them. */
    resume: () => transaction(() => {
      q.setState.run('running');
      for (const row of q.cancelled.all()) q.revive.run(replaced(row) ? 'superseded' : 'pending', clock(), row.seq);
    }),
    /** Gives blocked and exhausted tasks a new set of attempts; returns how many. */
    retryFailed: () => transaction(() => Number(q.retryFailed.run(clock()).changes)),

    /**
     * Aggregates for monitoring. `remaining` counts the open tasks of `phases` and `held` the others, which wait for
     * their own mode. `etaMs` follows the recent completion rate and is null while there is none.
     */
    progress(phases = ALL_PHASES) {
      const at = clock();
      const control = q.control.get();
      const byStatus = {}, byPhase = {};
      let total = 0, remaining = 0, held = 0;
      for (const { phase, status, count } of q.counts.all()) {
        total += count;
        byStatus[status] = (byStatus[status] ?? 0) + count;
        (byPhase[phase] ??= {})[status] = count;
        if (status !== 'pending' && status !== 'running') continue;
        if (phases.includes(phase)) remaining += count;
        else held += count;
      }
      const recent = q.recent.get(at - config.etaWindowMs);
      const etaMs = !remaining ? 0 : control.state !== 'running' || !recent.count ? null
        : Math.round(remaining * Math.max(1000, at - recent.first) / recent.count);
      return {
        state: control.state, cooldownMs: Math.max(0, control.cooldown - at), leased: !!control.token && control.expires > at,
        total, remaining, held, byStatus, byPhase, failures: q.failures.all().map(row => ({ ...row })), etaMs,
        sessions: q.sessions.all(JSON.stringify(phases)).map(row => {
          const startedAt = Number(q.meta.get('start|' + row.market)?.value) || row.lastAt;
          return { ...row, startedAt, elapsedMs: Math.max(0, (row.remaining ? at : row.lastAt) - startedAt) };
        }),
        pages: Number(q.meta.get('pages')?.value ?? 0),
        failed: q.failed.all(config.failedLimit).map(row => ({ ...row })),
      };
    },
  };
}
