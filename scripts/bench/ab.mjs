// Compares two builds taking turns, so a busy moment of the machine reaches both. Writes docs/bench/{before,after}-<name>.json.
// node scripts/bench/ab.mjs --name load [--rounds 5] [--base artifacts/bench-base] [--dist artifacts/bench] -- <options of run.mjs>
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const cut = process.argv.indexOf('--');
const { values: options } = parseArgs({ args: process.argv.slice(2, cut), options: { name: { type: 'string' }, rounds: { type: 'string', default: '5' },
  base: { type: 'string', default: 'artifacts/bench-base' }, dist: { type: 'string', default: 'artifacts/bench' } } });
const sides = { before: [], after: [] };
await mkdir('artifacts/ab', { recursive: true });
for (let round = 0; round < Number(options.rounds); round++) for (const side of round % 2 ? ['after', 'before'] : ['before', 'after']) {
  const out = `artifacts/ab/${options.name}-${side}.json`;
  const { status } = spawnSync(process.execPath, ['--import', './test/register-tsx.mjs', 'scripts/bench/run.mjs', '--dist', side === 'before' ? options.base : options.dist,
    '--out', out, '--runs', '1', ...process.argv.slice(cut + 1)], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (status) process.exit(status);
  sides[side].push(JSON.parse(await readFile(out, 'utf8')));
}
const middle = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
/** Median of each measure over the rounds, with every value kept beside it. */
const merge = items => typeof items[0] === 'number' ? { median: middle(items), all: items } : typeof items[0] !== 'object' || !items[0] ? items[0] :
  'median' in items[0] ? merge(items.map(item => item.median)) : Array.isArray(items[0]) ? items[0] : Object.fromEntries(Object.keys(items[0]).map(key => [key, merge(items.map(item => item[key]))]));
for (const [side, rounds] of Object.entries(sides)) await writeFile(`docs/bench/${side}-${options.name}.json`, JSON.stringify({
  environment: { ...rounds[0].environment, rounds: rounds.length, busy: rounds.map(item => item.environment.busyBefore) }, results: merge(rounds.map(item => item.results)) }, null, 2));
