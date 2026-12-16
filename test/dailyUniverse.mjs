// Run with node test/dailyUniverse.mjs. Uses a temporary SQLite file, no credentials or provider requests.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HISTORY_SYMBOLS } from '../src/chart/historyUniverse.ts';
import { createEagleEngine } from '../server/engine/index.mjs';
import { openHistoryStore } from '../server/historyStore.mjs';
import { dailyBatches } from './dailyBatches.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-universe-'));
const path = join(dir, 'daily.sqlite');
const size = HISTORY_SYMBOLS.length;
async function run(date) {
  const start = performance.now();
  const provider = dailyBatches();
  const store = openHistoryStore(path);
  const engine = createEagleEngine({ store, dailySync: true, headers: {}, fetch: provider.fetch,
    now: () => Date.parse(date + 'T02:00:00Z') });
  try {
    engine.start();
    const result = await engine.marketData.daily.run();
    assert.equal(result.pending, 0);
    assert.equal(result.pages, provider.calls.length);
    assert.equal(result.updated + result.current, size);
    const before = Date.parse(date + 'T00:00:00Z') / 1000;
    const answer = await engine.marketData.history.range('AAPL', '1D', { before, bars: 260 });
    assert.equal(answer.entry.bars, 260);
    assert.equal(answer.entry.pages, 0);
    assert.equal(JSON.parse(answer.entry.json).bars.at(-1).time, before - 86400);
    return result;
  } finally {
    await engine.stop();
    store.close();
    console.log(date, provider.calls.length, 'pages,', Math.round(performance.now() - start), 'ms,', statSync(path).size, 'bytes');
  }
}
try {
  const first = await run('2026-12-15');
  assert.equal(first.updated, size);
  const second = await run('2026-12-16');
  assert.equal(second.updated, size);
  assert(second.pages < first.pages);
  assert.equal(second.rows, 6 * size);
  const third = await run('2026-12-16');
  assert.equal(third.pages, 0);
  assert.equal(third.rows, 0);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare('SELECT series, COUNT(*) AS n, MAX(time) AS last FROM bars GROUP BY series').all();
    assert.equal(rows.length, size);
    assert.equal(rows.reduce((total, row) => total + row.n, 0), first.rows + size);
    assert(rows.every(row => row.n >= 260 && row.last === Date.parse('2026-12-15') / 1000));
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    console.log('Verified', size, 'instruments,', first.rows + size, 'unique bars', second.markets);
  } finally { db.close(); }
} finally { rmSync(dir, { recursive: true, force: true }); }
