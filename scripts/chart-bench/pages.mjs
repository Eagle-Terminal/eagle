// node --import ./test/register-tsx.mjs scripts/chart-bench/pages.mjs
// What a trip of 2,000 older bars costs the history service, by block size: the real route, pilot and SQLite over the
// tests' Alpaca stand-in, which answers at once and fills whole pages. `pages`: Alpaca pages the first time; `again`: the
// same trip over a restarted service, from SQLite. Times in ms, for the whole trip.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHistoryPilot, newYorkInstant } from '../../server/historyPilot.mjs';
import { historyResponse } from '../../server/historyRoute.mjs';
import { openHistoryStore } from '../../server/historyStore.mjs';
import { mergeSegment } from '../../src/chart/historyPilot.ts';
import { alpacaMarket } from '../../test/alpacaMarket.mjs';

const now = newYorkInstant('2026-12-08', 12 * 60), WANTED = 2000;
const round = value => Math.round(value * 10) / 10;
const market = alpacaMarket({ clock: { t: now } });
for (const interval of ['1D', '30m', '5m', '1m']) for (const block of [160, 500, 1000, 2000]) {
  const dir = mkdtempSync(join(tmpdir(), 'eagle-pages-')), file = join(dir, 'history.sqlite');
  const row = { interval, block };
  for (const pass of ['first', 'again']) {
    const store = openHistoryStore(file), pilot = createHistoryPilot({ headers: {}, fetch: market.fetch, now: () => now, liveIntervalMs: 0, store });
    const ask = async extra => JSON.parse((await historyResponse(pilot, new URLSearchParams({ symbol: 'AAPL', interval, ...extra }))).body);
    let bars = (await ask({})).bars;
    let segments = [{ from: bars[0].time, to: Infinity, bars }];
    const start = performance.now(), calls = market.calls.length;
    let loaded = 0, merge = 0, bytes = 0, requests = 0;
    while (loaded < WANTED) {
      const before = segments[0].bars[0].time;
      const page = await ask({ before, bars: block });
      requests++;
      if (!page.bars.length) break;
      loaded += page.bars.length;
      bytes += gzipSync(JSON.stringify(page)).length;
      const at = performance.now();
      segments = mergeSegment(segments, { from: page.bars[0].time, to: before, bars: page.bars });
      merge += performance.now() - at;
      if (page.reachedStart) break;
    }
    Object.assign(row, pass === 'first' ? { requests, pages: market.calls.length - calls } :
      { againPages: market.calls.length - calls, sqliteMs: round(performance.now() - start), mergeMs: Math.round(merge * 1000) / 1000, gzKB: round(bytes / 1000), bars: loaded });
    pilot.close?.(); store.close();
  }
  rmSync(dir, { recursive: true, force: true });
  console.log(JSON.stringify(row));
}
