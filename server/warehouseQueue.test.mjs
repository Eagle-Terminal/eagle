import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { openHistoryStore } from './historyStore.mjs';
import { openWarehouseQueue } from './warehouseQueue.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-warehouse-queue-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const DAY1 = Date.parse('2026-11-30T12:00:00Z'); // Latest stock session: 2026-11-27.
const DAY2 = Date.parse('2026-12-01T12:00:00Z'); // Latest stock session: 2026-11-30.
let files = 0;

/** A queue on its own database file; `reopen` simulates a restart and `peer` is a second process. */
function setup(t, settings = {}) {
  const path = join(dir, `queue-${++files}.db`);
  const clock = { at: DAY1 };
  const stores = [];
  const open = () => {
    const store = openHistoryStore(path);
    stores.push(store);
    return openWarehouseQueue(store, { enabled: true, clock: () => clock.at, ...settings });
  };
  t.after(() => { for (const store of stores) store.close(); });
  const queue = open();
  const reopen = () => { stores.pop().close(); return open(); };
  return { path, clock, queue, peer: open, reopen };
}

const plan = (queue, options = {}) => queue.enqueue({ market: 'stock', mode: 'recurring', now: DAY1, symbols: ['A'], ...options });
const claimOne = (queue, lease) => queue.claim(lease).tasks[0];
const settle = (queue, lease, task, status, more) => queue.settle(lease, [{ id: task.id, status, ...more }]);

test('the schema exists only when the queue is enabled', () => {
  const path = join(dir, 'disabled.db');
  const store = openHistoryStore(path);
  assert.equal(openWarehouseQueue(store), null);
  assert.equal(openWarehouseQueue(store, { enabled: false }), null);
  store.close();
  const db = new DatabaseSync(path);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'warehouse%'").get().n, 0);
  db.close();
});

test('chunked enqueue is idempotent, survives a restart and marks the initial plan only when complete', t => {
  const { queue, reopen } = setup(t);
  const options = { mode: 'initial', symbols: ['AAPL'] };
  assert.deepEqual(plan(queue, { ...options, limit: 4 }), { session: '2026-11-27', added: 4, complete: false });
  const again = reopen();
  assert.equal(plan(again, { ...options, limit: 4 }).added, 4);
  assert.equal(plan(again, { ...options, limit: 4 }).complete, true);
  assert.equal(plan(again, options).added, 0);
  assert.equal(again.progress().total, 10);
  assert.equal(again.initialSession('stock'), undefined, 'a subset of symbols is not the initial load');
});

test('one fenced lease; a restart takes stale work over and rejects the old owner', t => {
  const { queue, peer, clock } = setup(t);
  plan(queue);
  const lease = queue.acquire();
  const task = claimOne(queue, lease);
  assert.equal(task.phase, 'daily-close');
  assert.equal(queue.claim(lease).blocked, 'outstanding');
  const other = peer();
  assert.equal(other.acquire(), null);
  clock.at += 50_000;
  assert.equal(queue.renew(lease), true);
  clock.at += 50_000;
  assert.equal(other.acquire(), null, 'renewed');
  clock.at += 20_000;
  assert.equal(queue.renew(lease), false);
  assert.equal(settle(queue, lease, task, 'done'), false);
  const next = other.acquire();
  assert.equal(next.fence, lease.fence + 1);
  assert.equal(other.claim(next).blocked, 'idle', 'the abandoned task backs off and validation waits for it');
  clock.at += 30_000;
  const retried = claimOne(other, next);
  assert.deepEqual([retried.id, retried.attempts, retried.solo], [task.id, 1, true]);
  assert.equal(settle(queue, lease, task, 'done'), false);
  assert.equal(settle(other, next, retried, 'done'), 1);
  assert.equal(claimOne(other, next).phase, 'validate-recent');
});

test('deferrals cost no attempt, failures back off and end exhausted', t => {
  // A long lease, so that advancing the clock through the backoffs does not expire it.
  const { queue, clock } = setup(t, { maxAttempts: 3, leaseMs: 3_600_000 });
  plan(queue);
  const lease = queue.acquire();
  let task = claimOne(queue, lease);
  settle(queue, lease, task, 'deferred', { retryAfterMs: 5000, reason: 'rate-limited' });
  assert.deepEqual(queue.claim(lease), { tasks: [], blocked: 'cooldown', waitMs: 5000 });
  clock.at += 5000;
  for (const [attempts, delay] of [[0, 30_000], [1, 60_000]]) {
    task = claimOne(queue, lease);
    assert.equal(task.attempts, attempts);
    settle(queue, lease, task, 'retry', { reason: 'Secret https://example.test/?key=1' });
    assert.deepEqual(queue.claim(lease), { tasks: [], blocked: 'idle', waitMs: delay });
    assert.deepEqual(queue.progress().failures, [{ status: 'pending', reason: 'error', count: 1 }]);
    clock.at += delay;
  }
  settle(queue, lease, claimOne(queue, lease), 'retry', { reason: 'provider' });
  assert.equal(queue.progress().byStatus.exhausted, 1);
  const validation = claimOne(queue, lease);
  assert.equal(validation.phase, 'validate-recent');
  settle(queue, lease, validation, 'blocked', { reason: 'unconfirmed' });
  assert.equal(queue.retryFailed(), 2);
  assert.equal(claimOne(queue, lease).attempts, 0);
});

test('yielded chunks resume from the cursor after a restart, and repeating a cursor is not progress', t => {
  const { queue, reopen, clock } = setup(t);
  plan(queue);
  const lease = queue.acquire();
  settle(queue, lease, claimOne(queue, lease), 'yield', { cursor: { before: 100 } });
  const again = reopen();
  const task = claimOne(again, lease);
  assert.deepEqual([task.cursor, task.attempts], [{ before: 100 }, 0]);
  settle(again, lease, task, 'yield', { cursor: { before: 100 } });
  assert.deepEqual(again.progress().failures, [{ status: 'pending', reason: 'no-progress', count: 1 }]);
  clock.at += 30_000;
  assert.equal(claimOne(again, lease).attempts, 1);
});

test('daily closes are claimed in batches and a fallback is claimed alone', t => {
  const { queue } = setup(t);
  plan(queue, { symbols: ['AAPL', 'MSFT', 'A'] });
  const lease = queue.acquire();
  const { tasks } = queue.claim(lease, { batch: 100 });
  assert.deepEqual(tasks.map(task => [task.phase, task.symbol]), [['daily-close', 'AAPL'], ['daily-close', 'MSFT'], ['daily-close', 'A']]);
  assert.equal(queue.settle(lease, [
    { id: tasks[0].id, status: 'yield', fallback: true, reason: 'unanchored' },
    { id: tasks[1].id, status: 'done' },
    { id: tasks[2].id, status: 'deferred', global: false, retryAfterMs: 1000 },
  ]), 3);
  const alone = queue.claim(lease, { batch: 100 }).tasks;
  assert.deepEqual(alone.map(task => [task.symbol, task.solo]), [['AAPL', true]]);
  assert.throws(() => queue.claim(lease, { batch: 101 }));
});

test('pause, cancel and resume', t => {
  const { queue } = setup(t);
  plan(queue);
  const lease = queue.acquire();
  let task = claimOne(queue, lease);
  queue.pause();
  assert.equal(settle(queue, lease, task, 'yield', { cursor: 1 }), 1, 'committed work is still acknowledged');
  assert.equal(queue.claim(lease).blocked, 'paused');
  queue.resume();
  task = claimOne(queue, lease);
  queue.cancel();
  assert.equal(queue.renew(lease), false);
  assert.equal(settle(queue, lease, task, 'done'), false);
  assert.equal(plan(queue, { now: DAY2 }).refused, 'cancelled');
  assert.equal(queue.progress().byStatus.cancelled, 2);
  queue.resume();
  assert.equal(queue.progress().byStatus.pending, 2);
  const next = queue.acquire();
  assert.equal(next.fence, lease.fence + 1);
  assert.equal(claimOne(queue, next).id, task.id);
  assert.equal(settle(queue, lease, task, 'done'), false, 'the revoked lease cannot settle the new claim');
  assert.equal(settle(queue, next, task, 'done'), 1);
});

test('pages are counted once per applied settlement and failed instruments are listed', t => {
  const { queue, reopen } = setup(t);
  plan(queue);
  const lease = queue.acquire();
  const task = claimOne(queue, lease);
  const outcomes = [{ id: task.id, status: 'retry', reason: 'provider' }];
  assert.equal(queue.settle(lease, outcomes, { pages: 3 }), 1);
  assert.equal(queue.settle(lease, outcomes, { pages: 3 }), 0);
  assert.equal(queue.settle({ token: 'stale' }, outcomes, { pages: 3 }), false);
  assert.throws(() => queue.settle(lease, outcomes, { pages: -1 }));
  const again = reopen();
  assert.equal(again.progress().pages, 3);
  assert.deepEqual(again.progress().sessions, [{ market: 'stock', session: '2026-11-27', instruments: 1,
    remaining: 2, startedAt: DAY1, lastAt: DAY1, elapsedMs: 0 }]);
  assert.deepEqual(again.progress().failed, [{
    symbol: 'A', interval: task.interval, phase: 'daily-close', session: '2026-11-27',
    attempts: 1, nextAt: DAY1 + 30_000, reason: 'provider',
  }]);
});

test('a global rate limit cools the queue down even when the task is exhausted', t => {
  for (const [retryAfterMs, waitMs] of [[90_000, 90_000], [undefined, 30_000]]) {
    const { queue } = setup(t, { maxAttempts: 1 });
    plan(queue);
    const lease = queue.acquire();
    settle(queue, lease, claimOne(queue, lease), 'retry', { reason: 'rate-limited', global: true, retryAfterMs });
    assert.equal(queue.progress().byStatus.exhausted, 1);
    assert.deepEqual(queue.claim(lease), { tasks: [], blocked: 'cooldown', waitMs });
  }
});

test('claiming stays fast with the whole catalog queued', t => {
  const { queue } = setup(t);
  for (const market of ['stock', 'crypto']) {
    while (!queue.enqueue({ market, mode: 'initial', now: DAY1 }).complete);
  }
  const lease = queue.acquire();
  const started = performance.now();
  assert.ok(queue.claim(lease, { batch: 100 }).tasks.length);
  assert.ok(performance.now() - started < 2000);
});

test('a new session replaces older incremental work but keeps the deep load and finished tasks', t => {
  const { queue } = setup(t);
  plan(queue, { mode: 'initial', symbols: ['AAPL'] });
  const lease = queue.acquire();
  const close = claimOne(queue, lease);
  settle(queue, lease, close, 'done');
  assert.equal(plan(queue, { symbols: ['AAPL'] }).added, 4, 'only validate-recent is new in the same session');
  assert.equal(queue.progress().byStatus.done, 1);
  const running = claimOne(queue, lease);
  assert.equal(running.phase, 'daily-depth');
  assert.equal(plan(queue, { now: DAY2, symbols: ['AAPL'] }).added, 8);
  settle(queue, lease, running, 'yield', { cursor: 1 });
  const { byPhase } = queue.progress();
  assert.deepEqual(byPhase['daily-depth'], { pending: 1 });
  assert.deepEqual(byPhase['daily-full'], { pending: 1 });
  assert.deepEqual(byPhase['daily-close'], { pending: 1 });
  assert.deepEqual(byPhase.intraday, { pending: 3 });
  assert.equal(claimOne(queue, lease).session, '2026-11-30');
  assert.equal(plan(queue, { symbols: ['AAPL'] }).refused, 'stale-session');
});

test('an incremental task replaced while running is not queued again', t => {
  const { queue } = setup(t);
  plan(queue);
  const lease = queue.acquire();
  const old = claimOne(queue, lease);
  plan(queue, { now: DAY2 });
  settle(queue, lease, old, 'retry', { reason: 'provider' });
  assert.equal(queue.progress().byStatus.superseded, 1);
  assert.equal(claimOne(queue, lease).session, '2026-11-30');
});
