import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { publishInputs } from '../server/engine/research/revisions.mjs';
import { collectMetricInputs } from '../server/metricProviders.mjs';
import { collectSecStatements } from '../server/secMetricStatements.mjs';

const symbols = [...new Set(process.argv.slice(2).flatMap(value => value.toUpperCase().split(',')))];
const directory = process.env.EAGLE_METRICS_SNAPSHOT_DIR;
const fmpKey = process.env.FMP_API_KEY;
const massiveKey = process.env.MASSIVE_API_KEY;
const userAgent = process.env.SEC_EDGAR_USER_AGENT;
if (!symbols.length || symbols.some(symbol => !/^(?=.*[A-Z0-9])[A-Z0-9.-]{1,12}$/.test(symbol)) ||
    !directory || !(fmpKey || massiveKey || userAgent)) {
  console.error('Use EAGLE_METRICS_SNAPSHOT_DIR with FMP_API_KEY, MASSIVE_API_KEY or SEC_EDGAR_USER_AGENT, and one or more symbols.');
  process.exit(1);
}
await mkdir(directory, { recursive: true });
let tickerIndex;
for (const symbol of symbols) {
  const target = resolve(directory, symbol + '.json');
  const { snapshot, errors } = await collectMetricInputs(symbol, { fmpKey, massiveKey });
  const sources = Object.fromEntries(Object.keys(snapshot).filter(k => k !== 'symbol' && snapshot[k] &&
    (!Array.isArray(snapshot[k]) || snapshot[k].length)).map(field => [field, ['shortInterest', 'guidance'].includes(field) ? 'Massive' : 'FMP']));
  if (userAgent && (!snapshot.quarter || !snapshot.annual)) {
    try {
      const sec = await collectSecStatements(symbol, tickerIndex, { userAgent });
      tickerIndex = sec.index;
      if (sec.snapshot.quarter?.length && !snapshot.quarter) { snapshot.quarter = sec.snapshot.quarter; sources.quarter = 'SEC'; }
      if (sec.snapshot.annual?.length && !snapshot.annual) { snapshot.annual = sec.snapshot.annual; sources.annual = 'SEC'; }
      if (sec.snapshot.profile) sources.profile = snapshot.profile ? 'SEC/FMP' : 'SEC';
      snapshot.profile = { ...sec.snapshot.profile, ...snapshot.profile };
    } catch (error) {
      errors.push({ dataset: 'SEC companyfacts', status: error.status ?? 'unavailable' });
    }
  }
  let previous = {};
  try {
    previous = JSON.parse(await readFile(target, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const next = { ...previous, ...snapshot };
  next.profile = { ...previous.profile, ...Object.fromEntries(Object.entries(snapshot.profile ?? {}).filter(([, value]) => value != null)) };
  for (const name of ['quarter', 'annual', 'estimates', 'guidance', 'ownership', 'dividends', 'earnings', 'shortInterest']) {
    if (!snapshot[name]?.length && previous[name]?.length) next[name] = previous[name];
    if (!snapshot[name]?.length || !previous[name]?.length) continue;
    const key = row => [row.date, row.fiscalYear, row.quarter].join('|');
    const combined = new Map(previous[name].map(row => [key(row), row]));
    for (const row of snapshot[name]) {
      const id = key(row);
      const old = combined.get(id);
      if (!old || String(row.published ?? '') >= String(old.published ?? '')) combined.set(id, { ...old, ...row });
    }
    next[name] = [...combined.values()];
  }
  await publishInputs(directory, { ...next, sources: { ...previous.sources, ...sources } });
  console.log(symbol, errors.length ? errors : 'updated');
  if (errors.length) process.exitCode = 1;
}
