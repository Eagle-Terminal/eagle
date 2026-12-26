// node scripts/chart-bench/compare.mjs [--base=b7c3bd4] [--rounds=3] [--only=...] [--out=docs/chart-performance/compare.json]
// Two builds measured in turns on the same machine, and the median of the rounds: a single run of the same build may
// differ by a factor of two on a laptop. Exits with 1 when a time of the current build is more than --limit (1.3) times
// the base's and at least 2 ms above it, or when a trip through the history leaves candles missing for 100 ms more.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map(arg => { const [key, value = true] = arg.replace(/^--/, '').split('='); return [key, value]; }));
const base = String(args.base ?? 'b7c3bd4'), rounds = Number(args.rounds ?? 3), limit = Number(args.limit ?? 1.3);
const dir = mkdtempSync(join(tmpdir(), 'eagle-compare-'));
const runs = { base: [], work: [] };
for (let round = 0; round < rounds; round++) for (const side of round % 2 ? ['work', 'base'] : ['base', 'work']) {
  const out = join(dir, side + round + '.json');
  console.error(`round ${round + 1}/${rounds} ${side}, after ${Math.round(performance.now() / 1000)} s`);
  const { status } = spawnSync(process.execPath, [join(import.meta.dirname, 'run.mjs'), ...(side === 'base' ? ['--ref=' + base] : []),
    ...(round || args.built ? ['--no-build'] : []), ...['throttle', 'data', 'headless', 'latencies'].flatMap(key => args[key] ? ['--' + key + (args[key] === true ? '' : '=' + args[key])] : []), '--progress', ...(args.only ? ['--only=' + args.only] : []), ...(args.latency ? ['--latency=' + args.latency] : []), '--out=' + out], { stdio: ['ignore', 'ignore', 'inherit'], timeout: Number(args.minutes ?? 10) * 60_000 });
  if (status !== 0) throw new Error(`The run of ${side} failed or passed its limit`);
  runs[side].push(JSON.parse(readFileSync(out, 'utf8')));
}
rmSync(dir, { recursive: true, force: true });

const flat = (value, path = '', into = {}) => {
  for (const [key, item] of Object.entries(value ?? {})) {
    if (typeof item === 'number') into[path + key] = item;
    else if (item && typeof item === 'object' && !Array.isArray(item)) flat(item, path + key + '.', into);
  }
  return into;
};
const median = values => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
const sides = Object.fromEntries(Object.entries(runs).map(([side, list]) => [side, list.map(run => flat(run.scenarios))]));
const rows = {}, worse = [];
for (const key of Object.keys(sides.work[0])) {
  const [before, after] = ['base', 'work'].map(side => median(sides[side].map(run => run[key]).filter(value => value !== undefined)));
  if (before === undefined) continue;
  rows[key] = { before, after, runs: ['base', 'work'].map(side => sides[side].map(run => run[key])) };
  // `response` also holds the wait for the display, 0 to 16.7 ms at random; `arrival` the time older bars are held on
  // purpose until the chart stands still, which `blank` and `cold` watch over.
  if (/median$|cpuPer|cpuMs$|\.last$/.test(key) && !/response|gap|arrival/.test(key) && after > before * limit && after - before >= 2) worse.push(`${key}: ${before} -> ${after}`);
  if (/(blank|cold)\.ms$/.test(key) && after - before >= 100) worse.push(`${key}: ${before} -> ${after}`);
}
const { cpu, browser, viewport, latencyMs, data, throttle, refreshMs } = runs.work[0];
const errors = [...runs.base, ...runs.work].flatMap(run => run.consoleErrors);
if (args.out) writeFileSync(args.out, JSON.stringify({ base, rounds, cpu, browser, viewport, latencyMs, data, throttle, refreshMs, consoleErrors: errors.length, rows }, null, 1) + '\n');
for (const [key, { before, after, runs }] of Object.entries(rows)) if (/median$|p95$|PerFrame$|cpuPer|cpuMs$|last$|lateFrames|requests$|heap|blank|cold|longTasks\.(n|max)|barsLoaded|unused|jumps/.test(key) && !/\.(gap|arrival)\.(n|p99|max)$/.test(key)) console.log(key.padEnd(48), before, '->', after, args.runs ? '   ' + runs.map(list => list.join(' ')).join(' | ') : '');
console.log(errors.length ? 'console errors: ' + errors.length : 'no console errors', '|', worse.length ? 'slower:\n' + worse.join('\n') : 'nothing slower');
process.exitCode = worse.length ? 1 : 0;
