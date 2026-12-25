// Several builds taking turns, in rotated order, with every run kept: a repeated command measures only what is missing.
// node scripts/bench/rounds.mjs <name> <rounds> <folder,folder,...> -- <options of run.mjs>     (folders of artifacts/)
// A run that fails is kept apart as <build>-<round>.failed.json and never enters the medians. See breaker.mjs for when it stops trying.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { breaker } from './breaker.mjs';

const cut = process.argv.indexOf('--'), [name, rounds, list] = process.argv.slice(2, cut), options = process.argv.slice(cut + 1);
const dists = list.split(','), runs = Object.fromEntries(dists.map(dist => [dist, []])), dir = `artifacts/rounds/${name}`, stopped = `${dir}/stopped.json`;
const total = Number(rounds) * dists.length, clock = () => new Date().toLocaleTimeString('pt-BR');
mkdirSync(dir, { recursive: true });
const guard = breaker(existsSync(stopped) ? JSON.parse(readFileSync(stopped, 'utf8')).kind : undefined);
const measure = (dist, out) => new Promise(end => {
  let text = '';
  const run = spawn(process.execPath, ['--import', './test/register-tsx.mjs', 'scripts/bench/run.mjs', '--dist', 'artifacts/' + dist, '--out', out, ...options], { stdio: ['ignore', 'ignore', 'pipe'] });
  run.stderr.on('data', data => { text += data; });
  run.on('close', status => end({ status, text }));
});
let done = 0, reason;
const skipped = new Set();
for (let round = 0; round < Number(rounds) && !reason; round++) for (let i = 0; i < dists.length && !reason; i++) {
  const dist = dists[(i + round) % dists.length], out = `${dir}/${dist}-${round}.json`, started = Date.now(), say = (...text) => console.log(clock(), name, `${++done}/${total}`, dist, ...text);
  if (skipped.has(dist) && !existsSync(out)) { say('skipped: it already failed this way'); continue; }
  if (!existsSync(out)) {
    const { status, text } = await measure(dist, out + '.tmp'), seconds = Math.round((Date.now() - started) / 1000) + 's';
    if (status !== 0) {
      const why = text.split('\n').filter(line => /^Failed /.test(line)).join(' | ') || text.trim().slice(-300) || `exit ${status}`;
      if (existsSync(out + '.tmp')) renameSync(out + '.tmp', out.replace(/json$/, 'failed.json'));
      say('FAILED', seconds, why.slice(0, 300));
      const verdict = guard.failed(dist, why, status === 3);
      if (verdict === 'skip') { skipped.add(dist); console.log(`${clock()} ${name} ${dist} LEFT OUT: it keeps failing. Look into it before repeating.`); }
      if (verdict === 'stop') reason = status === 3 ? 'a run reached its time limit' : 'the same failure again';
      if (reason) { writeFileSync(stopped, JSON.stringify({ reason, kind: guard.kind, dist, why }, null, 2)); console.log(`${clock()} ${name} STOPPED: ${reason}. ${total - done} runs not started; look into it before repeating.`); }
      continue;
    }
    renameSync(out + '.tmp', out);
    guard.passed();
    say(seconds, text.trim().replace(/\s+/g, ' ').slice(0, 200));
  } else say('already measured');
  runs[dist].push(JSON.parse(readFileSync(out, 'utf8')));
}
if (!reason) rmSync(stopped, { force: true });
const middle = values => values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
const flat = (value, path = '', into = {}) => { for (const [key, item] of Object.entries(value ?? {})) if (typeof item === 'number' || typeof item === 'boolean') into[path + key] = Number(item); else if (item && typeof item === 'object') flat(item, path + key + '.', into); return into; };
const sides = Object.fromEntries(dists.map(dist => [dist, runs[dist].map(run => flat(run.results))])), rows = {};
for (const key of new Set(dists.flatMap(dist => sides[dist].flatMap(Object.keys)))) if (!/\.n$/.test(key)) rows[key] = Object.fromEntries(dists.map(dist => {
  const values = sides[dist].map(run => run[key]).filter(value => value !== undefined);
  return [dist, { median: values.length ? middle(values) : null, all: values }];
}));
writeFileSync(`${dir}.json`, JSON.stringify({ rounds: Number(rounds), options, ...(reason ? { stopped: reason } : {}), ...(skipped.size ? { leftOut: [...skipped] } : {}), measured: Object.fromEntries(dists.map(dist => [dist, runs[dist].length])), rows }, null, 1));
console.log(`== ${name}${reason ? ' (INCOMPLETE)' : ''} | ${dists.map(dist => `${dist} (${runs[dist].length})`).join(' ')}`);
for (const [key, row] of Object.entries(rows)) if (/median$|p95$|Pct|fps|cpu|api|requests|kB|heap|nodes|longest|first|held|commits|renders|errors|synced|calls|exceptions|select$|ms$/i.test(key) && !/cpu.*max|first.*max/i.test(key)) console.log(key.padEnd(46), dists.map(dist => String(row[dist].median).padStart(9)).join(' '));
process.exitCode = reason ? 2 : done && dists.some(dist => runs[dist].length < Number(rounds)) ? 1 : 0;
