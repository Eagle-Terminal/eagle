// Standalone chart history service for the Eagle pilot (Railway test service).
// Environment: ALPACA_API_KEY_ID, ALPACA_API_SECRET, EAGLE_HISTORY_TOKEN (>= 32 chars),
// optional PORT (8787), HOST (127.0.0.1; use :: on Railway), EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES (30),
// EAGLE_DAILY_SYNC=1 enables automatic closed daily bars on the SQLite service,
// EAGLE_HISTORY_CACHE_MB (24, serialized bars kept for all series), EAGLE_HISTORY_MAX_LOADS (4, Alpaca loads at once),
// EAGLE_HISTORY_DB (SQLite file on a persistent volume; without it nothing is stored), EAGLE_HISTORY_DB_CACHE_KB (2048),
// EAGLE_HISTORY_PAGES_PER_MINUTE (180, Alpaca pages in any minute, every caller together),
// EAGLE_HISTORY_NOTICES_MAX (2000, chart notices kept in SQLite), EAGLE_HISTORY_NOTICES_WINDOW_MINUTES (60, the window in
// which an equivalent notice adds to the count of its row).
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createAssetNamesRoute } from './assetNamesRoute.mjs';
import { resolve } from 'node:path';
import { openPrivateStore, alertWorker } from './engine/private/store.mjs';
import { createPrivateRoute, privateOwners } from './engine/private/route.mjs';
import { createEagleEngine } from './engine/index.mjs';
import { dailyQueryResponse } from './engine/marketData/dailyQuery.mjs';
import { MAX_NOTICE_BYTES, historyLiveResponse, historyResponse, noticeResponse, noticesResponse, storedBarsResponse } from './historyRoute.mjs';
import { NOTICE_DEFAULTS, openHistoryStore } from './historyStore.mjs';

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
if (!['0', '1'].includes(env.EAGLE_DAILY_SYNC ?? '0')) fail('EAGLE_DAILY_SYNC must be 0 or 1');
if (env.EAGLE_DAILY_SYNC === '1' && !env.EAGLE_HISTORY_DB) fail('Daily sync requires EAGLE_HISTORY_DB');
const store = env.EAGLE_HISTORY_DB ? openHistoryStore(env.EAGLE_HISTORY_DB, { cacheKiB: dbCacheKiB, maxNotices,
  noticeWindowMs: noticeWindowMinutes * 60_000 }) : undefined;

const engine = createEagleEngine({
  dailySync: env.EAGLE_DAILY_SYNC === '1',
  store,
  headers: { 'APCA-API-KEY-ID': env.ALPACA_API_KEY_ID, 'APCA-API-SECRET-KEY': env.ALPACA_API_SECRET },
  availableAfterMinutes,
  maxCacheBytes: Math.round(cacheMiB * 2 ** 20),
  maxConcurrentLoads,
  maxPagesPerMinute,
  log: message => console.warn(new Date().toISOString(), message),
});
const { history: pilot, daily, query } = engine.marketData;
if (!!env.EAGLE_PRIVATE_DB !== !!env.EAGLE_PRIVATE_OWNERS) fail('Set both private database and owners');
if (env.EAGLE_PRIVATE_DB && env.EAGLE_HISTORY_DB && resolve(env.EAGLE_PRIVATE_DB) === resolve(env.EAGLE_HISTORY_DB))
  fail('Use a separate private database');
const owners = env.EAGLE_PRIVATE_OWNERS && privateOwners(env.EAGLE_PRIVATE_OWNERS);
const privateStore = env.EAGLE_PRIVATE_DB && openPrivateStore(env.EAGLE_PRIVATE_DB, Date.now, new Set(owners.values()));
const privateRoute = privateStore && createPrivateRoute({ store: privateStore, keys: owners });
const alerts = privateStore && alertWorker(privateStore, pilot);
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
  if (url.pathname === '/api/private-workspace') {
    if (!authorized(req)) { unauthorized++; return reply(401, '{}'); }
    return privateRoute ? privateRoute(req, res) : reply(503, '{}');
  }
  const notice = url.pathname === '/api/chart-notice';
  if (req.method !== (notice ? 'POST' : 'GET')) return reply(405, '{"error":"Method not allowed"}', { Allow: notice ? 'POST' : 'GET' });
  if (url.pathname === '/health') return reply(200, '{"ok":true}');
  if (!authorized(req)) { unauthorized++; return reply(401, '{"error":"Unauthorized"}'); }
  if (url.pathname === '/api/market-daily') {
    const { status, body } = await dailyQueryResponse(query, url.searchParams);
    return reply(status, body);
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
      return reply(200, JSON.stringify({ ...pilot.stats(), dailySync: daily?.stats() ?? null, analytics: engine.analytics.stats(), dailyReads: query.stats(), alerts: alerts?.stats() ?? null, unauthorized, uptimeSeconds: Math.round(process.uptime()),
        memoryMiB: { rss: mib(memory.rss), heapUsed: mib(memory.heapUsed), external: mib(memory.external), container: containerMiB() } }));
    } catch (error) {
      return reply(500, JSON.stringify({ error: error.message }));
    }
  }
  if (url.pathname === '/stats/bars') {
    const { status, body } = storedBarsResponse(pilot, url.searchParams);
    return reply(status, body);
  }
  if (url.pathname === '/api/chart-live') {
    const { status, body, headers } = await historyLiveResponse(pilot, url.searchParams);
    return reply(status, body, headers);
  }
  if (url.pathname !== '/api/chart-history') return reply(404, '{"error":"Not found"}');
  const gone = new AbortController();
  res.once('close', () => { if (!res.writableFinished) gone.abort(); });
  const { status, body, headers } = await historyResponse(pilot, url.searchParams, gone.signal);
  reply(status, body, headers);
}

const server = createServer((req, res) => handle(req, res).catch(error => {
  console.warn(new Date().toISOString(), 'Request failed:', error.message);
  if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
  res.end('{"error":"Internal error"}');
}));

const port = Number(env.PORT ?? 8787);
const host = env.HOST ?? '127.0.0.1';
server.listen(port, host, () => {
  console.log(`Eagle history service listening on ${host}:${port}`);
  engine.start();
  alerts?.start();
});
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => {
  const stopped = Promise.resolve(alerts?.stop()).then(() => engine.stop());
  server.close(async () => { await stopped; privateStore?.close(); store?.close(); process.exit(0); });
});
