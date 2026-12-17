import { publishInputs } from './engine/research/revisions.mjs';
import { timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { historySymbolFor, isCryptoSymbol } from '../src/chart/historyUniverse.ts';
import { createHistoryRoutes, serveHistoryRoute } from './historyProxy.mjs';
import { createMetricInputsRoute } from './metricInputsRoute.mjs';
import { collectMetricInputs } from './metricProviders.mjs';
import { collectSecStatements } from './secMetricStatements.mjs';

const secret = process.env.EAGLE_PREVIEW_TOKEN;
const metricsSecret = process.env.EAGLE_METRICS_ACCESS_TOKEN;
const directory = process.env.EAGLE_METRICS_SNAPSHOT_DIR;
const upstream = process.env.EAGLE_UPSTREAM_HISTORY_URL;
const upstreamToken = process.env.EAGLE_UPSTREAM_HISTORY_TOKEN;
const fmpKey = process.env.FMP_API_KEY;
const massiveKey = process.env.MASSIVE_API_KEY;
const secAgent = process.env.SEC_EDGAR_USER_AGENT;
if (!secret || secret.length < 32 || (metricsSecret && metricsSecret.length < 32) || !directory || !upstream || !upstreamToken || !(fmpKey || massiveKey)) {
  throw new Error('Metrics service configuration is incomplete');
}
const token = Buffer.from('Bearer ' + secret);
const metricsToken = metricsSecret && Buffer.from('Bearer ' + metricsSecret);
const metricPaths = new Set(['/api/metric-inputs', '/api/asset-names', '/api/news', '/api/market-close', '/api/fmp-research']);
const matchesToken = (supplied, expected) => supplied.length === expected.length && timingSafeEqual(supplied, expected);
const disk = resolve(directory);
await mkdir(disk, { recursive: true });
const routes = createHistoryRoutes({ base: upstream, token: upstreamToken, log: message => console.warn(message) });
// collect() already owns this service's EDGAR requests and daily attempt budget.
const readMetrics = createMetricInputsRoute(disk, { userAgent: '' });
const pending = new Map();
const dayMs = 86_400_000;
const collectorVersion = 3;
let queue = Promise.resolve();
let secTickerIndex;
const secAttempts = new Map();

async function admit() {
  const date = new Date().toISOString().slice(0, 10);
  const file = resolve(disk, 'daily-budget.json');
  let attempts = 0;
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (saved.date === date) attempts = saved.attempts;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  // The unverified FMP Basic allowance is 250 calls/day. This updater uses at most
  // twelve FMP requests per ticker with premium expansions disabled.
  if (attempts >= 15) return false;
  await writeFile(file + '.tmp', JSON.stringify({ date, attempts: attempts + 1 }), { mode: 0o600 });
  await rename(file + '.tmp', file);
  return true;
}

function collect(symbol) {
  if (pending.has(symbol)) return pending.get(symbol);
  const task = queue.then(async () => {
    const target = resolve(disk, symbol + '.json');
    let existing;
    let recent = false;
    try {
      const info = await stat(target);
      existing = JSON.parse(await readFile(target, 'utf8'));
      recent = existing.collectorVersion === collectorVersion && Date.now() - info.mtimeMs < dayMs;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const fetchCommercial = !recent && await admit();
    const { snapshot, errors } = fetchCommercial
      ? await collectMetricInputs(symbol, { fmpKey, massiveKey, basicFmp: true }) : { snapshot: { symbol }, errors: [] };
    const sources = { ...existing?.sources };
    for (const field of Object.keys(snapshot)) if (field !== 'symbol' && snapshot[field] &&
        (!Array.isArray(snapshot[field]) || snapshot[field].length))
      sources[field] = ['shortInterest', 'guidance'].includes(field) ? 'Massive' : 'FMP';
    if (secAgent && (fetchCommercial || (!existing?.quarter?.length || !existing?.annual?.length)) &&
        Date.now() - (secAttempts.get(symbol) ?? 0) >= dayMs) {
      secAttempts.set(symbol, Date.now());
      try {
        const { index, snapshot: statements } = await collectSecStatements(symbol, secTickerIndex,
          { userAgent: secAgent, knownCik: snapshot.profile?.cik ?? existing?.profile?.cik });
        secTickerIndex = index;
        if (statements.quarter?.length > (snapshot.quarter?.length ?? 0)) { snapshot.quarter = statements.quarter; sources.quarter = 'SEC'; }
        if (statements.annual?.length > (snapshot.annual?.length ?? 0)) { snapshot.annual = statements.annual; sources.annual = 'SEC'; }
        if (statements.profile) sources.profile = snapshot.profile ? 'SEC/FMP' : 'SEC';
        if (statements.profile) snapshot.profile = {
          ...existing?.profile, ...statements.profile,
          ...Object.fromEntries(Object.entries(snapshot.profile ?? {}).filter(([, value]) => value != null)),
        };
        if (!statements.quarter?.length && !statements.annual?.length) errors.push({ dataset: 'SEC companyfacts', status: 'no-data' });
      } catch (error) {
        errors.push({ dataset: error.dataset ?? 'SEC companyfacts', status: error.status ?? 'unavailable' });
      }
    }
    const fields = Object.keys(snapshot).filter(key => key !== 'symbol' && (Array.isArray(snapshot[key])
      ? snapshot[key].length > 0 : Object.values(snapshot[key] ?? {}).some(value => value != null)));
    if (fields.length) {
      const data = Object.fromEntries(fields.map(key => [key, snapshot[key]]));
      await publishInputs(disk, { ...existing, ...data, sources, symbol, collectorVersion });
    }
    if (fetchCommercial || fields.length || errors.length) console.log(JSON.stringify({ kind: 'metric-sync', symbol, fields, errors }));
  }).catch(error => {
    console.error(JSON.stringify({ kind: 'metric-sync-error', symbol, reason: error.code ?? error.name }));
  }).finally(() => pending.delete(symbol));
  queue = task;
  pending.set(symbol, task);
  return task;
}

const server = createServer(async (req, res) => {
  const address = new URL(req.url ?? '/', 'http://localhost');
  if (req.method === 'GET' && address.pathname === '/health') return res.writeHead(204).end();
  const supplied = Buffer.from(req.headers.authorization ?? '');
  if (!matchesToken(supplied, token) && !(metricsToken && metricPaths.has(address.pathname) && matchesToken(supplied, metricsToken))) {
    return res.writeHead(401, { 'Cache-Control': 'no-store' }).end();
  }
  if (req.method === 'GET' && address.pathname === '/api/metric-inputs') {
    const symbol = address.searchParams.get('symbol');
    const listed = symbol && historySymbolFor(symbol);
    if (listed && !isCryptoSymbol(listed) && !address.searchParams.has('asOf')) await collect(symbol);
    return serveHistoryRoute(readMetrics, req, res);
  }
  const route = routes.get(address.pathname);
  return route ? serveHistoryRoute(route, req, res) : res.writeHead(404).end();
});
server.listen(Number(process.env.PORT ?? 8080), '::', () => {
  console.log('Eagle metrics service listening');
  const watch = [...new Set((process.env.EAGLE_RESEARCH_SYMBOLS ?? 'AAPL,MSFT,NVDA').split(',')
    .map(s => s.trim()).filter(s => historySymbolFor(s) && !isCryptoSymbol(historySymbolFor(s))))];
  // Rotate large lists to avoid spending the entire daily allowance on the first symbols.
  const refresh = () => {
    const start = watch.length ? Math.floor(Date.now() / dayMs) * 15 % watch.length : 0;
    for (const ticker of [...watch.slice(start), ...watch.slice(0, start)].slice(0, 15)) void collect(ticker);
  };
  refresh();
  setInterval(refresh, dayMs).unref();
});
