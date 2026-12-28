// Standalone chart history service for the Eagle pilot (Railway test service).
// Environment: ALPACA_API_KEY_ID, ALPACA_API_SECRET, EAGLE_HISTORY_TOKEN (>= 32 chars),
// optional PORT (8787), HOST (127.0.0.1; use :: on Railway), EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES (30),
// EAGLE_HISTORY_CACHE_MB (24, serialized bars kept for all series), EAGLE_HISTORY_MAX_LOADS (4, Alpaca loads at once),
// EAGLE_HISTORY_DB (SQLite file on a persistent volume; without it nothing is stored), EAGLE_HISTORY_DB_CACHE_KB (2048),
// EAGLE_HISTORY_PAGES_PER_MINUTE (180, Alpaca pages in any minute, every caller together),
// EAGLE_HISTORY_NOTICES_MAX (2000, chart notices kept in SQLite), EAGLE_HISTORY_NOTICES_WINDOW_MINUTES (60, the window in
// which an equivalent notice adds to the count of its row).
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startMonitorWorker } from './monitorWorker.mjs';
import { createServer } from 'node:http';
import { createAssetNamesRoute } from './assetNamesRoute.mjs';
import { createHistoryPilot } from './historyPilot.mjs';
import { MAX_NOTICE_BYTES, historyLiveResponse, historyResponse, noticeResponse, noticesResponse, storedBarsResponse } from './historyRoute.mjs';
import { NOTICE_DEFAULTS, openHistoryStore } from './historyStore.mjs';
import { warehouseService, warehouseSettings } from './warehouseService.mjs';
import { internalCode } from './warehouseRunner.mjs';
import { coverageReader, historyMeasurements } from './warehouseMonitor.mjs';

const env = process.env;
const fail = message => { console.error(message); process.exit(1); };
// node:sqlite and the measurements of this pilot: Node 24, as in package.json.
if (Number(process.versions.node.split('.')[0]) !== 24) fail(`The history service requires Node 24 (running ${process.versions.node})`);
if (!env.ALPACA_API_KEY_ID || !env.ALPACA_API_SECRET) fail('The history service requires Alpaca credentials in its environment');
if (!env.EAGLE_HISTORY_TOKEN || env.EAGLE_HISTORY_TOKEN.length < 32) fail('EAGLE_HISTORY_TOKEN must have at least 32 characters');
const availableAfterMinutes = Number(env.EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES ?? 30);
if (!Number.isInteger(availableAfterMinutes) || availableAfterMinutes < 0 || availableAfterMinutes > 720) {
  fail('EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES must be an integer from 0 to 720');
}
const cacheMiB = Number(env.EAGLE_HISTORY_CACHE_MB ?? 24);
if (!(cacheMiB > 0 && cacheMiB <= 512)) fail('EAGLE_HISTORY_CACHE_MB must be a number above 0 and up to 512');
const maxPagesPerMinute = Number(env.EAGLE_HISTORY_PAGES_PER_MINUTE ?? 180);
if (!Number.isInteger(maxPagesPerMinute) || maxPagesPerMinute < 10 || maxPagesPerMinute > 1000) fail('EAGLE_HISTORY_PAGES_PER_MINUTE must be an integer from 10 to 1000');
const maxConcurrentLoads = Number(env.EAGLE_HISTORY_MAX_LOADS ?? 4);
if (!Number.isInteger(maxConcurrentLoads) || maxConcurrentLoads < 1 || maxConcurrentLoads > 16) {
  fail('EAGLE_HISTORY_MAX_LOADS must be an integer from 1 to 16');
}

const dbCacheKiB = Number(env.EAGLE_HISTORY_DB_CACHE_KB ?? 2048);
if (!Number.isInteger(dbCacheKiB) || dbCacheKiB < 256 || dbCacheKiB > 65536) fail('EAGLE_HISTORY_DB_CACHE_KB must be an integer from 256 to 65536');
const maxNotices = Number(env.EAGLE_HISTORY_NOTICES_MAX ?? NOTICE_DEFAULTS.maxNotices);
if (!Number.isInteger(maxNotices) || maxNotices < 100 || maxNotices > 100_000) fail('EAGLE_HISTORY_NOTICES_MAX must be an integer from 100 to 100000');
const noticeWindowMinutes = Number(env.EAGLE_HISTORY_NOTICES_WINDOW_MINUTES ?? NOTICE_DEFAULTS.noticeWindowMs / 60_000);
if (!Number.isInteger(noticeWindowMinutes) || noticeWindowMinutes < 1 || noticeWindowMinutes > 1440) {
  fail('EAGLE_HISTORY_NOTICES_WINDOW_MINUTES must be an integer from 1 to 1440');
}
// Unlike the settings above, a bad warehouse setting only turns the maintenance off (EAGLE_WAREHOUSE_*, docs/warehouse.md).
const maintenance = warehouseSettings(env, maxConcurrentLoads);
const store = env.EAGLE_HISTORY_DB ? openHistoryStore(env.EAGLE_HISTORY_DB, { cacheKiB: dbCacheKiB, maxNotices,
  noticeWindowMs: noticeWindowMinutes * 60_000 }) : undefined;

const pilot = createHistoryPilot({
  store,
  headers: { 'APCA-API-KEY-ID': env.ALPACA_API_KEY_ID, 'APCA-API-SECRET-KEY': env.ALPACA_API_SECRET },
  availableAfterMinutes,
  maxCacheBytes: Math.round(cacheMiB * 2 ** 20),
  maxConcurrentLoads,
  maxPagesPerMinute,
  ...(maintenance.pages && { maxWarehousePagesPerMinute: maintenance.pages }),
  log: message => console.warn(new Date().toISOString(), message),
});
const warehouse = warehouseService({ config: maintenance, store, pilot, availableAfterMinutes,
  log: message => console.warn(new Date().toISOString(), message) });
const measurements = historyMeasurements();
const coverage = coverageReader(store, { availableAfterMinutes });
// Memory of the whole container (cgroup v2, then v1), when the service runs in one.
function containerMiB() {
  for (const file of ['/sys/fs/cgroup/memory.current', '/sys/fs/cgroup/memory/memory.usage_in_bytes']) {
    try { return +(Number(readFileSync(file, 'utf8').trim()) / 2 ** 20).toFixed(2); } catch {}
  }
  return undefined;
}
const digest = value => createHash('sha256').update(value).digest();
const expected = digest(env.EAGLE_HISTORY_TOKEN);
const assetNames = createAssetNamesRoute();
let unauthorized = 0;

/** The request body as text, or undefined past `limit` bytes. */
async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function authorized(req) {
  const header = req.headers.authorization ?? '';
  return header.startsWith('Bearer ') && timingSafeEqual(digest(header.slice(7)), expected);
}

async function handle(req, res) {
  const reply = (code, body, headers = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(body);
  };
  const url = new URL(req.url ?? '/', 'http://history.local');
  // Chart notices are the only writes, posted by the dev server's proxy with the token.
  const notice = url.pathname === '/api/chart-notice';
  if (req.method !== (notice ? 'POST' : 'GET')) return reply(405, '{"error":"Method not allowed"}', { Allow: notice ? 'POST' : 'GET' });
  if (url.pathname === '/health') return reply(200, '{"ok":true}');
  if (!authorized(req)) { unauthorized++; return reply(401, '{"error":"Unauthorized"}'); }
  const environment = req.headers['x-eagle-environment'];
  if (url.pathname === '/stats/warehouse') {
    const offset = Number(url.searchParams.get('offset') ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) return reply(400, '{"error":"Invalid offset"}');
    try {
      // The inventory walks the whole catalog: without it the rest of the diagnostics still answers.
      const inventory = await coverage.read(offset).catch(error => { console.warn(new Date().toISOString(), 'Warehouse inventory:', internalCode(error)); return null; });
      return reply(200, JSON.stringify({ ...warehouse.snapshot(), now: Date.now(), inventory, ...measurements.report(environment) }));
    }
    catch { return reply(503, '{"error":"Warehouse diagnostics unavailable"}'); }
  }
  if (url.pathname === '/api/asset-names') return assetNames(req, res);
  if (notice) {
    const body = await readBody(req, MAX_NOTICE_BYTES);
    if (body === undefined) return reply(413, '{"error":"Notice too large"}');
    const { status, body: answer } = noticeResponse(store, body);
    return reply(status, answer);
  }
  if (url.pathname === '/stats/notices') {
    const { status, body } = noticesResponse(store, url.searchParams);
    return reply(status, body);
  }
  if (url.pathname === '/stats') {
    const memory = process.memoryUsage();
    const mib = bytes => +(bytes / 2 ** 20).toFixed(2);
    try {
      return reply(200, JSON.stringify({ ...pilot.stats(), unauthorized, uptimeSeconds: Math.round(process.uptime()),
        memoryMiB: { rss: mib(memory.rss), heapUsed: mib(memory.heapUsed), external: mib(memory.external), container: containerMiB() } }));
    } catch (error) {
      return reply(500, JSON.stringify({ error: error.message }));
    }
  }
  if (url.pathname === '/stats/bars') {
    const { status, body } = storedBarsResponse(pilot, url.searchParams);
    return reply(status, body);
  }
  const live = url.pathname === '/api/chart-live';
  if (!live && url.pathname !== '/api/chart-history') return reply(404, '{"error":"Not found"}');
  const started = performance.now();
  const gone = new AbortController();
  res.once('close', () => { if (!res.writableFinished) gone.abort(); });
  const result = live ? await historyLiveResponse(pilot, url.searchParams) : await historyResponse(pilot, url.searchParams, gone.signal);
  measurements.observe(environment, url, result, performance.now() - started);
  reply(result.status, result.body, result.headers);
}

const server = createServer((req, res) => handle(req, res).catch(error => {
  console.warn(new Date().toISOString(), 'Request failed:', error.message);
  if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
  res.end('{"error":"Internal error"}');
}));

const port = Number(env.PORT ?? 8787);
const host = env.HOST ?? '127.0.0.1';
let stopMonitor;
server.listen(port, host, () => {
  console.log(`Eagle history service listening on ${host}:${server.address().port}`);
  warehouse.start();
  stopMonitor = startMonitorWorker(env, { service: 'history', budget: pilot.monitorSlot });
});
let closing = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => {
  if (closing) return;
  closing = true;
  await Promise.all([warehouse.stop(), coverage.stop(), stopMonitor?.(), new Promise(resolve => server.close(resolve))]);
  pilot.close();
  store?.close();
  process.exit(0);
});
