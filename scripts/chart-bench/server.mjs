// Static files of a benchmark build and the /api routes the chart uses, over market.mjs, with a fixed latency.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { history, lastClose, provisional, LAST_SESSION } from './market.mjs';

const day = (offset = 0) => new Date((LAST_SESSION + offset * 86400) * 1000).toISOString().slice(0, 10);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.json': 'application/json' };

export function serveBench(outDir, { latencyMs = 120 } = {}) {
  // `latencyMs`: a number, or a function of the request's order (a connection that varies). `failing`: requests to refuse.
  // `providerMs`: added the first time a stretch is asked for, as when SQLite does not hold it yet.
  const state = { latencyMs, providerMs: 0, live: false, tick: 0, requests: [], active: 0, peak: 0, aborted: 0, bytes: 0, bars: 0, failing: 0 };
  const stored = new Map();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) {
      const path = normalize(url.pathname === '/' ? '/scripts/chart-bench/index.html' : url.pathname);
      try {
        const body = await readFile(join(outDir, path));
        res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(body);
      } catch { res.writeHead(404).end(); }
      return;
    }
    const q = url.searchParams;
    const reply = (code, value, headers = {}) => {
      const body = gzipSync(JSON.stringify(value), { level: 1 });
      state.bytes += body.length;
      res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store', ...headers });
      res.end(body);
    };
    if (url.pathname === '/api/chart-live') {
      const tick = ++state.tick;
      if (!state.live) return reply(200, { session: null, symbols: {} });
      return reply(200, { session: day(1), symbols: Object.fromEntries(q.get('symbols').split(',').map(symbol =>
        [symbol, { bars: [], provisional: provisional(symbol, tick), through: LAST_SESSION + 86400 + 10 * 3600 }])) });
    }
    if (url.pathname !== '/api/chart-history') return url.pathname === '/api/asset-names' ? reply(200, {}) : reply(503, { error: 'Not in the benchmark' });
    if (q.has('symbols')) {
      const fields = q.get('fields').split(',');
      return reply(200, { rows: q.get('symbols').split(',').map(symbol => ({ symbol, asOf: day(), revision: 0,
        values: Object.fromEntries(fields.map(field => [field, lastClose(symbol)])) })) }, { 'X-Eagle-History-TTL': '3600000' });
    }
    const request = { symbol: q.get('symbol'), interval: q.get('interval'), before: q.get('before'), bars: Number(q.get('bars')), priority: q.get('priority') };
    state.requests.push(request);
    state.peak = Math.max(state.peak, ++state.active);
    let gone = false;
    res.once('close', () => { if (!res.writableFinished) { gone = true; state.aborted++; } });
    const before = q.has('before') ? Number(q.get('before')) : undefined;
    const answer = history(request.symbol, request.interval, { before, after: q.has('after') ? Number(q.get('after')) : undefined,
      bars: q.has('bars') ? Number(q.get('bars')) : undefined });
    const series = request.symbol + '|' + request.interval, oldest = answer.bars[0]?.time ?? 0;
    const missing = oldest < (stored.get(series) ?? Infinity);
    if (missing) stored.set(series, oldest);
    const wait = typeof state.latencyMs === 'function' ? state.latencyMs(state.requests.length) : state.latencyMs;
    await new Promise(resolve => setTimeout(resolve, wait + (missing ? state.providerMs : 0)));
    state.active--;
    if (gone) return;
    if (before && state.failing > 0) { state.failing--; return reply(502, { error: 'Chart history unavailable', reason: 'alpaca-http-500' }); }
    state.bars += answer.bars.length;
    reply(200, { symbol: request.symbol, interval: request.interval, session: day(), complete: true, ...answer, revision: 0,
      ...(before ? { coveredUntil: before } : {}) }, { 'X-Eagle-History-TTL': '3600000', 'X-Eagle-History-Cache': 'hit' });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ state, url: `http://127.0.0.1:${server.address().port}`,
    close: () => { server.closeAllConnections(); server.close(); } })));
}
