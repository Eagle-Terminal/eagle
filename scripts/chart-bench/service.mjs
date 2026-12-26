// node --import ./test/register-tsx.mjs scripts/chart-bench/service.mjs [--symbols=20]
// The history service without the network: the real route, pilot and SQLite over the tests' Alpaca stand-in. Times per
// request in ms: `cold` (empty SQLite; the stand-in answers at once, so Alpaca's own time is not here), `sqlite` (a
// restarted service over the same file), `memory` (its cache), and what the browser then does with the answer.
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createHistoryPilot, newYorkInstant } from '../../server/historyPilot.mjs';
import { historyResponse } from '../../server/historyRoute.mjs';
import { openHistoryStore } from '../../server/historyStore.mjs';
import { timeframeBars } from '../../src/chart/historyPilot.ts';
import { alpacaMarket } from '../../test/alpacaMarket.mjs';

const symbols = ['AAPL', 'NVDA', 'MSFT', 'TSLA', 'META', 'AMZN', 'GOOGL', 'AMD', 'NFLX', 'PLTR'];
const now = newYorkInstant('2026-12-08', 12 * 60);
const dir = mkdtempSync(join(tmpdir(), 'eagle-service-bench-'));
const file = join(dir, 'history.sqlite');
const round = value => Math.round(value * 100) / 100;
const stats = values => { const s = [...values].sort((a, b) => a - b); return { median: round(s[Math.floor((s.length - 1) / 2)]), p95: round(s[Math.ceil(s.length * 0.95) - 1]) }; };
const open = () => {
  const store = openHistoryStore(file);
  const pilot = createHistoryPilot({ headers: {}, fetch: alpacaMarket({ clock: { t: now } }).fetch, now: () => now, liveIntervalMs: 0, store });
  return { pilot, close() { pilot.close?.(); store.close(); } };
};
async function each(pilot, interval, extra = {}) {
  const times = [], bodies = [];
  for (const symbol of symbols) {
    const start = performance.now();
    const answer = await historyResponse(pilot, new URLSearchParams({ symbol, interval, ...extra }));
    times.push(performance.now() - start);
    if (answer.status !== 200) throw new Error(symbol + ' ' + interval + ' ' + answer.status);
    bodies.push(answer.body);
  }
  return { times: stats(times), bodies };
}

const intervals = ['1D', '30m', '5m', '1m'];
const table = {};
let service = open();
for (const interval of intervals) table[interval] = { cold: (await each(service.pilot, interval)).times };
service.close();
service = open();
for (const interval of intervals) {
  table[interval].sqlite = (await each(service.pilot, interval)).times;
  const { times, bodies } = await each(service.pilot, interval);
  const zipped = bodies.map(body => gzipSync(body));
  const timed = run => stats(bodies.flatMap((body, i) => Array.from({ length: 5 }, () => { const start = performance.now(); run(body, i); return performance.now() - start; })));
  Object.assign(table[interval], { memory: times, kB: round(bodies[0].length / 1000), gzipKB: round(zipped[0].length / 1000),
    gzip: timed(body => gzipSync(body)), gunzip: timed((_, i) => gunzipSync(zipped[i])), parse: timed(body => JSON.parse(body)) });
}
const bars = JSON.parse((await each(service.pilot, '5m')).bodies[0]).bars, daily = JSON.parse((await each(service.pilot, '1D')).bodies[0]).bars;
const grouping = (list, timeframe) => stats(Array.from({ length: 50 }, () => { const start = performance.now(); timeframeBars(list, timeframe, 'regular', -Infinity, Infinity); return performance.now() - start; }));
table.grouping = { '5m': grouping(bars, '5m'), '15m': grouping(bars, '15m'), '1W': grouping(daily, '1W'), '1M': grouping(daily, '1M') };
// Ten charts at once over a restarted service: each ticker in the four series.
service.close();
service = open();
const start = performance.now();
await Promise.all(symbols.flatMap(symbol => intervals.map(interval => historyResponse(service.pilot, new URLSearchParams({ symbol, interval })))));
table.concurrent40 = { totalMs: round(performance.now() - start) };
table.sqliteFileMB = round(statSync(file).size / 1e6);
service.close();
console.log(JSON.stringify(table, null, 1).replace(/\n\s{3,}/g, ' '));
rmSync(dir, { recursive: true, force: true });
