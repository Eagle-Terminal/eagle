// Serves the bench bundle and answers every /api route with synthetic, repeatable data. No provider is called.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHistoryProxy } from '../../server/historyProxy.mjs';
import { HISTORY_SEARCH } from '../../src/chart/historyUniverse.ts';
import { fixture } from './fixtures.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
const DAY = 86_400_000;
const sessions = [];
for (let t = Math.floor(Date.now() / DAY) * DAY - DAY; sessions.length < 1500; t -= DAY) if (new Date(t).getUTCDay() % 6) sessions.unshift(t);
const date = t => new Date(t).toISOString().slice(0, 10);
const seed = text => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function bar(symbol, i) {
  const h = seed(symbol), base = 20 + h % 780, at = n => base * (1 + 0.15 * Math.sin(n / 29 + h % 17) + 0.02 * Math.sin(n * 1.7 + h % 5));
  const open = at(i - 0.4), close = at(i), round = v => Math.round(v * 1e4) / 1e4;
  return { time: sessions[i] / 1000, open: round(open), high: round(Math.max(open, close) * 1.01), low: round(Math.min(open, close) * 0.99),
    close: round(close), volume: 1000 + (h + i * 7919) % 900_000 };
}
const range = (symbol, from, to) => Array.from({ length: Math.max(0, to - from) }, (_, i) => bar(symbol, from + i));
const last = sessions.length - 1;
let close;
function api(url) {
  const q = url.searchParams;
  if (url.pathname === '/api/asset-names') return {};
  if (url.pathname === '/api/market-close') return close ??= { date: date(sessions[last]), previous: date(sessions[last - 1]), source: 'Massive', universe: 'Eagle US',
    total: HISTORY_SEARCH.length, bars: Object.fromEntries(HISTORY_SEARCH.map(({ ticker }) => [ticker, [last - 1, last].map(i => {
      const { time, ...values } = bar(ticker, i); return { date: date(time * 1000), ...values }; })])) };
  if (url.pathname === '/api/metric-inputs') return { profile: { sector: 'Technology' } };
  if (url.pathname === '/api/chart-live') return { session: date(sessions[last]), symbols: {} };
  if (url.pathname !== '/api/chart-history') return;
  if (q.has('symbols')) return { rows: q.get('symbols').split(',').map(symbol => {
    const { close, open } = bar(symbol, last), h = seed(symbol);
    return { symbol, asOf: date(sessions[last]), values: Object.fromEntries(q.get('fields').split(',').map((field, i) =>
      [field, field === 'price' ? close : /Pct/.test(field) ? (close / open - 1) * 100 : Math.round((h >>> i) % 1e5) / 100])) };
  }) };
  const symbol = q.get('symbol'), end = q.has('before') ? sessions.findIndex(t => t / 1000 >= +q.get('before')) : sessions.length;
  const to = end < 0 ? sessions.length : end, from = Math.max(0, to - Number(q.get('bars') ?? 500));
  return { symbol, interval: q.get('interval'), session: date(sessions[last]), complete: true, bars: range(symbol, from, to),
    ...(q.has('before') ? { coveredUntil: +q.get('before'), reachedStart: from === 0 } : {}) };
}

export async function startServer(dist, port = 0, access) {
  const log = [];
  // `delayMs`: a number, or a function of the request's order (a connection that varies). `ttlMs`: how long answers hold.
  const state = { delayMs: 20, fail: false, ttlMs: 3_600_000, apiBytes: 0, upstream: 0, pending: 0 };
  const wait = part => new Promise(done => setTimeout(done, part * (typeof state.delayMs === 'function' ? state.delayMs(log.length) : state.delayMs)));
  // A batch goes through the real proxy: half of the delay on the way to it, half on each of its requests to the service.
  const proxy = createHistoryProxy({ base: 'http://127.0.0.1', token: 'bench-only-'.repeat(4), fetch: async target => {
    state.upstream++;
    await wait(0.5);
    return new Response(JSON.stringify(state.fail ? { error: 'Unavailable' } : api(new URL(target))), { status: state.fail ? 503 : 200, headers: { 'X-Eagle-History-TTL': String(state.ttlMs) } });
  } });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body, headers) => {
      const packed = gzipSync(body, { level: 1 });
      if (url.pathname.startsWith('/api/')) state.apiBytes += packed.length;
      res.writeHead(status, { 'Content-Encoding': 'gzip', 'Content-Length': packed.length, ...headers }).end(packed);
    };
    if (url.pathname.startsWith('/api/')) {
      log.push(url.pathname + url.search);
      if (access && url.pathname === '/api/access') return access(req, res);
      state.pending++;
      res.once('close', () => { state.pending--; });
      if (url.searchParams.has('heads')) {
        await wait(0.5);
        const write = res.write;
        res.write = function (chunk, ...rest) { state.apiBytes += chunk.length; return write.call(this, chunk, ...rest); };
        return proxy(req, res);
      }
      const body = state.fail ? undefined : api(url);
      if (url.pathname === '/api/chart-history') state.upstream++;
      await wait(1);
      return send(body ? 200 : 503, JSON.stringify(body ?? { error: 'Unavailable' }),
        { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Eagle-History-TTL': String(state.ttlMs) });
    }
    if (url.pathname === '/blank') return send(200, '<!doctype html><title>blank</title>', { 'Content-Type': 'text/html' });
    if (url.pathname === '/fixture') return send(200, fixture(url.searchParams.get('names').split(','), url.searchParams.get('active') ?? undefined), { 'Content-Type': 'text/plain' });
    try {
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (file.includes('..')) throw Error();
      send(200, await readFile(join(dist, file)), { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': file === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(port, '127.0.0.1', done));
  return { log, state, origin: 'http://127.0.0.1:' + server.address().port, close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }) };
}
