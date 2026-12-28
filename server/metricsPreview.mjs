import { timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { startMonitorWorker } from './monitorWorker.mjs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { historySymbolFor, isCryptoSymbol } from '../src/chart/historyUniverse.ts';
import { createHistoryRoutes, serveHistoryRoute } from './historyProxy.mjs';
import { createMetricInputsRoute } from './metricInputsRoute.mjs';
import { commercialSignals, provenance } from './metricHealth.mjs';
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
// An isolated inputs collector needs no history credential or other market feeds.
const inputsOnly = process.env.EAGLE_METRIC_INPUTS_ONLY === '1';
const limit = Number(process.env.EAGLE_METRICS_DAILY_LIMIT ?? 15);
const credentials = inputsOnly ? metricsSecret?.length >= 32 :
  secret?.length >= 32 && upstream && upstreamToken && (!metricsSecret || metricsSecret.length >= 32);
if (!credentials || !directory || !(fmpKey || massiveKey) || !Number.isInteger(limit) || limit < 1 || limit > 15) {
  throw new Error('Metrics service configuration is incomplete');
}
const token = !inputsOnly && Buffer.from('Bearer ' + secret);
const metricsToken = metricsSecret && Buffer.from('Bearer ' + metricsSecret);
const metricPaths = new Set(['/api/metric-inputs', '/api/asset-names', '/api/news', '/api/market-close', '/api/fmp-research']);
const matchesToken = (supplied, expected) => supplied.length === expected.length && timingSafeEqual(supplied, expected);
const disk = resolve(directory);
await mkdir(disk, { recursive: true });
const routes = inputsOnly ? new Map() : createHistoryRoutes({ base: upstream, token: upstreamToken, log: message => console.warn(message) });
const readMetrics = createMetricInputsRoute(disk);
const pending = new Map();
const dayMs = 86_400_000;
const collectorVersion = 2;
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
  if (attempts >= limit) return false;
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
    const signals = fetchCommercial ? commercialSignals(snapshot,errors,!!fmpKey,!!massiveKey) : [];
    const secFields = new Set();
    if (secAgent && (!inputsOnly || fetchCommercial) && (fetchCommercial || (!existing?.quarter?.length || !existing?.annual?.length)) &&
        Date.now() - (secAttempts.get(symbol) ?? 0) >= dayMs) {
      secAttempts.set(symbol, Date.now());
      try {
        const { index, snapshot: statements } = await collectSecStatements(symbol, secTickerIndex,
          { userAgent: secAgent, knownCik: snapshot.profile?.cik ?? existing?.profile?.cik });
        secTickerIndex = index;
        signals.push({source:'sec', origin:'upstream',
          state:statements.quarter?.length && statements.annual?.length ? 'ok' : 'partial'});
        for (const key of ['quarter','annual']) {
          if (statements[key]?.length > (snapshot[key]?.length ?? 0)) secFields.add(key);
        }
        if (statements.quarter?.length > (snapshot.quarter?.length ?? 0)) snapshot.quarter = statements.quarter;
        if (statements.annual?.length > (snapshot.annual?.length ?? 0)) snapshot.annual = statements.annual;
        if (statements.profile) snapshot.profile = {
          ...existing?.profile, ...statements.profile,
          ...Object.fromEntries(Object.entries(snapshot.profile ?? {}).filter(([, value]) => value != null)),
        };
        if (!statements.quarter?.length && !statements.annual?.length) errors.push({ dataset: 'SEC companyfacts', status: 'no-data' });
      } catch (error) {
        signals.push({source:'sec',origin:'upstream',state:'error',
          code: Number.isInteger(error.status) ? error.status : undefined});
        errors.push({ dataset: error.dataset ?? 'SEC companyfacts', status: error.status ?? 'unavailable' });
      }
    }
    const fields = Object.keys(snapshot).filter(key => key !== 'symbol' && (Array.isArray(snapshot[key])
      ? snapshot[key].length > 0 : Object.values(snapshot[key] ?? {}).some(value => value != null)));
    if (fields.length) {
      const data = Object.fromEntries(fields.map(key => [key, snapshot[key]]));
      const monitorFields = provenance(existing?.monitorFields, fields, secFields, Date.now());
      await writeFile(target + '.tmp', JSON.stringify({ ...existing, ...data, symbol, collectorVersion, monitorFields }), { mode: 0o600 });
      await rename(target + '.tmp', target);
    }
    if (fetchCommercial || fields.length || errors.length) console.log(JSON.stringify({ kind: 'metric-sync', symbol, fields, errors }));
    return signals;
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
  const allowedPath = inputsOnly ? address.pathname === '/api/metric-inputs' : metricPaths.has(address.pathname);
  if (!(token && matchesToken(supplied, token)) && !(metricsToken && allowedPath && matchesToken(supplied, metricsToken))) {
    return res.writeHead(401, { 'Cache-Control': 'no-store' }).end();
  }
  if (req.method === 'GET' && address.pathname === '/api/metric-inputs') {
    // Group discovery is read-only, including malformed requests with both parameters.
    if (address.searchParams.has('universe')) return serveHistoryRoute(readMetrics, req, res);
    const symbol = address.searchParams.get('symbol');
    const listed = historySymbolFor(symbol);
    if (listed && !isCryptoSymbol(listed)) {
      const signals = await collect(symbol);
      if (signals?.length) res.setHeader('X-Eagle-Collector',JSON.stringify(signals));
    }
    return serveHistoryRoute(readMetrics, req, res);
  }
  const route = routes.get(address.pathname);
  return route ? serveHistoryRoute(route, req, res) : res.writeHead(404).end();
});
startMonitorWorker(process.env,{service:'metrics'});
server.listen(Number(process.env.PORT ?? 8080), '::', () => {
  console.log('Eagle metrics service listening');
  if (!inputsOnly && process.env.EAGLE_METRICS_ON_DEMAND !== '1') for (const ticker of ['AAPL', 'MSFT', 'NVDA']) void collect(ticker);
});
