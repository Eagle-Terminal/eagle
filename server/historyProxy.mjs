// Same-origin middleware for the chart history service.
// The token is added here, on the server, and never reaches the browser. A series without bars passes through as 404
// { reason: "no-bars" }, and a failure as 502 with the service's reason code only; POST /api/chart-notice (notice: true)
// forwards a chart's notice, at most 2 KB.
import { createHistoryRelay, headBarsQuery } from './historyRelay.mjs';
import { promisify } from 'node:util';
import { brotliCompress, gzip, createGzip, constants as zlib } from 'node:zlib';
import { parseProviders } from './metricHealth.mjs';
import { quoteParams } from '../src/eagle/quoteSpec.ts';
import { isHistorySeries, isHistorySymbol } from '../src/chart/historyUniverse.ts';
import { createMetricInputsRoute } from './metricInputsRoute.mjs';
import { createAssetNamesRoute } from './assetNamesRoute.mjs';
import { createCotRoute } from './cotRoute.mjs';
import { createNewsRoute, newsSymbols } from './newsRoute.mjs';
import { createResearchRoute } from './researchRoute.mjs';
import { createMarketCloseRoute } from './marketCloseRoute.mjs';
import { createDexTradesRoute } from './dexTradesRoute.mjs';
import { createFmpResearchRoute, isFmpResearchFeed } from './fmpResearchRoute.mjs';

export const HISTORY_HEADERS = [
  'X-Eagle-History-Cache', 'X-Eagle-History-Symbol', 'X-Eagle-History-Interval', 'X-Eagle-History-Session',
  'X-Eagle-History-Complete', 'X-Eagle-History-Attempts', 'X-Eagle-History-Bars', 'X-Eagle-History-TTL', 'X-Eagle-History-Retry',
  'X-Eagle-Alpaca-Requests', 'X-Eagle-Alpaca-Requests-Series', 'X-Eagle-Alpaca-Pages', 'Server-Timing',
];

// Heads asked together (?heads=): at most this many in a request, and this many at once to the service.
export const MAX_HEADS = 25;
const HEADS_AT_ONCE = 6;
const brotli = promisify(brotliCompress);
const deflate = promisify(gzip);
const RANGE_PARAMS = ['before', 'after', 'bars', 'priority', 'source'];
const UNAVAILABLE = '{"error":"Chart history unavailable"}';
const NO_BARS = '{"error":"No chart history","reason":"no-bars"}';
const REASON = /^[a-z0-9-]{1,40}$/;
const MAX_NOTICE_BYTES = 2048;

/** The reason code of a failed service answer, when it is one; never other text from the service. */
function upstreamReason(body) {
  try {
    const reason = JSON.parse(body)?.reason;
    return typeof reason === 'string' && REASON.test(reason) ? reason : undefined;
  } catch { return undefined; }
}

// Deployment identity comes from the proxy, never from browser-supplied headers.
export function historyEnvironment(env) {
  if (env.NODE_ENV === 'test' || env.NODE_TEST_CONTEXT) return 'test';
  if (env.VERCEL_ENV === 'preview') return 'staging';
  return ['production', 'staging', 'local'].includes(env.EAGLE_ACCESS_ENV) ? env.EAGLE_ACCESS_ENV : 'unknown';
}

/** Validates the service address: HTTPS, or plain HTTP on the loopback interface for local tests. */
export function historyServiceUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('EAGLE_HISTORY_REMOTE_URL is not a valid URL'); }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw new Error('EAGLE_HISTORY_REMOTE_URL must use HTTPS');
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error('EAGLE_HISTORY_REMOTE_URL must be the service origin only');
  }
  return url;
}

/**
 * `live`: forwards /api/chart-live (symbols and after) instead of /api/chart-history. `notice`: forwards POST
 * /api/chart-notice, the service validating the notice.
 */
export function createHistoryProxy({ base, token, fetch = globalThis.fetch, timeoutMs = 90_000, log = () => {}, live = false, notice = false, metrics = false, assetNames = false, news = false, marketClose = false, fmpResearch = false }) {
  if (!token || token.length < 32) throw new Error('The remote chart history requires EAGLE_HISTORY_TOKEN in the server environment');
  const origin = historyServiceUrl(String(base));
  const environment = historyEnvironment(process.env);
  const relay = createHistoryRelay();
  const unavailable = news ? '{"error":"Company news unavailable"}'
    : marketClose ? '{"error":"Market close unavailable"}'
    : fmpResearch ? '{"error":"FMP research unavailable"}' : UNAVAILABLE;
  return async function historyProxy(req, res) {
    const reply = (code, body) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(code, { 'Content-Type': 'application/json',
        'Cache-Control': assetNames && code === 200 && !req.eaglePrivate ? 'private, max-age=3600' : 'no-store' });
      res.end(body);
    };
    if (req.method !== (notice ? 'POST' : 'GET') || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
      return reply(403, '{"error":"Request refused"}');
    }
    if (notice) return forwardNotice(req, reply);
    if (assetNames) return forward('/api/asset-names', new URLSearchParams(), 'asset names', reply, res);
    if (marketClose) return forward('/api/market-close', new URLSearchParams(), 'market close', reply, res);
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    if (fmpResearch) {
      const feed = params.get('feed');
      if (!isFmpResearchFeed(feed)) return reply(400, '{"error":"Invalid FMP research feed"}');
      return forward('/api/fmp-research', new URLSearchParams({ feed }), 'FMP research ' + feed, reply, res);
    }
    if (news) {
      const symbols = newsSymbols(params.get('symbols'));
      if (!symbols) return reply(400, '{"error":"Invalid news symbols"}');
      return forward('/api/news', new URLSearchParams(symbols.length ? { symbols: symbols.join(',') } : {}), 'news', reply, res);
    }
    if (metrics) {
      if (params.get('universe') === '1' && params.size === 1) {
        return forward('/api/metric-inputs', new URLSearchParams({ universe: '1' }), 'catalog', reply, res);
      }
      if (params.has('universe')) return reply(400, '{"error":"Invalid universe"}');
      const ticker = params.get('symbol');
      if (!ticker || !/^(?=.*[A-Z0-9])[A-Z0-9.-]{1,12}$/.test(ticker)) return reply(400, '{"error":"Invalid symbol"}');
      return forward('/api/metric-inputs', new URLSearchParams({ symbol: ticker }), 'metrics ' + ticker, reply, res);
    }
    if (live) return forward('/api/chart-live', liveParams(params), 'live', reply, res);
    const headBars = headBarsQuery(params);
    if (headBars === null) return reply(400, '{"error":"Invalid headBars"}');
    if (params.has('symbols')) {
      const query = quoteParams(params);
      if (!query || !query.symbols.every(isHistorySymbol)) return reply(400, '{"error":"Invalid quote batch"}');
      return forward('/api/chart-history', params, 'daily quotes', reply, res);
    }
    if (params.has('heads')) {
      const symbols = [...new Set(params.get('heads').split(','))], interval = params.get('interval');
      if (params.size !== 2 || symbols.length > MAX_HEADS || !symbols.every(symbol => isHistorySeries(symbol, interval))) {
        return reply(400, '{"error":"Invalid history batch"}');
      }
      return forwardHeads(symbols, interval, req, res);
    }
    const symbol = params.get('symbol');
    const interval = params.get('interval');
    if (!isHistorySymbol(symbol)) return reply(400, '{"error":"Unsupported symbol"}');
    if (!isHistorySeries(symbol, interval)) return reply(400, '{"error":"Unsupported interval"}');
    // Only the series and the range parameters go to the service, which validates the range itself.
    const forwarded = new URLSearchParams({ symbol, interval });
    for (const name of RANGE_PARAMS) if (params.has(name)) forwarded.set(name, params.get(name).slice(0, 16));
    if (headBars) forwarded.set('headBars', String(headBars));
    // Negotiate only single chart series. Batched heads already have a streaming encoder.
    async function sendSeries(code, body) {
      if (code !== 200 || body.length < 8192 || (res.eagleGate && req.headers['x-eagle-standard'] === '1') || res.destroyed || res.writableEnded) return reply(code, body);
      const accept = (req.headers['accept-encoding'] ?? '').toLowerCase().split(',').map(s => s.trim());
      const encoding = accept.includes('br') ? 'br' : accept.includes('gzip') ? 'gzip' : undefined;
      if (!encoding) return reply(code, body);
      let packed;
      try {
        packed = encoding === 'br' ? await brotli(body, { params: { [zlib.BROTLI_PARAM_QUALITY]: 5 } }) : await deflate(body);
      } catch { return reply(code, body); }
      if (res.destroyed || res.writableEnded) return;
      if (packed.length >= body.length) return reply(code, body);
      if (res.getHeaders) res.monitorAnswers = [{ url: '/api/chart-history?' + forwarded, status: code, body, headers: res.getHeaders() }];
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', packed.length);
      reply(code, packed);
    }
    return forward('/api/chart-history', forwarded, `${symbol} ${interval}` + (forwarded.has('before') ? ` before ${forwarded.get('before')}` : ''), sendSeries, res);
  };
  /**
   * The newest bars of several series over one browser connection and one access check. Each is asked of the service
   * exactly as a request of its own, and written as soon as it is answered: a slow or failed one holds no other back.
   * One line per series: { symbol, status, headers } as JSON, a tab, and the body its own request would have had.
   */
  async function forwardHeads(symbols, interval, req, res) {
    const gone = new AbortController();
    res.once('close', () => { if (!res.writableFinished) gone.abort(); });
    // Compressed here, line by line: a host may hold a stream back to compress it, or not compress this type at all.
    const zip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '') ? createGzip({ flush: zlib.Z_SYNC_FLUSH }) : undefined;
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', ...(zip && { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }) });
    zip?.on('error', () => res.destroy()).pipe(res);
    const out = zip ?? res;
    // What each answer proves about the provider, for the Monitor: it cannot read it from a stream.
    const answers = res.monitorAnswers = [];
    let next = 0;
    async function worker() {
      while (next < symbols.length && !gone.signal.aborted) {
        const symbol = symbols[next++], headers = {}, query = new URLSearchParams({ symbol, interval });
        const answer = { eagleOrigin: res.eagleOrigin, setHeader(name, value) { headers[name] = value; }, once: (_, close) => gone.signal.addEventListener('abort', close, { once: true }) };
        await forward('/api/chart-history', query, `${symbol} ${interval}`, (status, body) => {
          if (gone.signal.aborted) return;
          answers.push({ url: '/api/chart-history?' + query, status, body, headers });
          // JSON has line breaks and tabs only between tokens.
          out.write(JSON.stringify({ symbol, status, headers }) + '\t' + body.replace(/[\r\n\t]/g, ' ') + '\n');
        }, answer);
      }
    }
    await Promise.all(Array.from({ length: Math.min(HEADS_AT_ONCE, symbols.length) }, worker));
    if (!gone.signal.aborted) out.end();
    else zip?.destroy();
  }
  // Only the symbols and `after` go to the service, which validates them itself.
  function liveParams(params) {
    const forwarded = new URLSearchParams({ symbols: (params.get('symbols') ?? '').slice(0, 400) });
    if (params.has('after')) forwarded.set('after', params.get('after').slice(0, 16));
    return forwarded;
  }
  async function forwardNotice(req, reply) {
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_NOTICE_BYTES) return reply(413, '{"error":"Notice too large"}');
        chunks.push(chunk);
      }
    } catch {
      return reply(400, '{"error":"Invalid notice"}');
    }
    try {
      const upstream = await fetch(new URL('/api/chart-notice', origin), {
        method: 'POST', body: Buffer.concat(chunks),
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000), redirect: 'error',
      });
      await upstream.arrayBuffer();
      if (upstream.status === 202) return reply(202, '{"ok":true}');
      if (upstream.status === 400) return reply(400, '{"error":"Invalid notice"}');
      log(`Chart notice: history service HTTP ${upstream.status}`);
      reply(502, '{"error":"Notice not recorded"}');
    } catch (error) {
      log(`Chart notice: history service unreachable (${error.name})`);
      reply(502, '{"error":"Notice not recorded"}');
    }
  }
  async function forward(path, forwarded, series, reply, res) {
    const start = Date.now();
    // Plain and sized heads are kept apart, each under its exact query.
    const key = path === '/api/chart-history' && !res.eagleOrigin && forwarded.size === (forwarded.has('headBars') ? 3 : 2) &&
      forwarded.has('symbol') && forwarded.has('interval') ? forwarded.toString() : undefined;
    const cached = key && relay.read(key);
    if (cached) {
      for (const [name, value] of Object.entries(cached.headers)) res.setHeader(name, value);
      if (res.eagleGate) res.setHeader('Server-Timing', res.eagleGate + ', relay;dur=0');
      return reply(200, cached.body);
    }
    const target = new URL(path, origin);
    target.search = forwarded.toString();
    // The browser closing its request closes the service's, so a load nobody waits for can be withdrawn.
    const gone = new AbortController();
    res.once?.('close', () => { if (!res.writableFinished) gone.abort(); });
    try {
      const sent = performance.now();
      const upstream = await fetch(target, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json',
          ...(path === '/api/chart-history' || path === '/api/chart-live' ? { 'X-Eagle-Environment': environment } : {}) },
        signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), gone.signal]), redirect: 'error',
      });
      const first = performance.now();
      const body = await upstream.text();
      const end = performance.now();
      if (assetNames || news || marketClose || fmpResearch) {
        const outcome = upstream.headers?.get?.('X-Eagle-Source-Status');
        if (outcome === 'fresh' || outcome === 'stale' || outcome === 'failed') res.setHeader('X-Eagle-Source-Status', outcome);
      }
      if (live && path === '/api/chart-live') {
        res.monitorMarkets = upstream.headers?.get?.('X-Eagle-Live-Proof')?.split(',');
      }
      if (metrics && path === '/api/metric-inputs') {
        res.monitorProviders = parseProviders(upstream.headers?.get?.('x-eagle-collector'));
        const tags = upstream.headers?.get?.('x-eagle-metric-sources');
        if (tags && /^(?:fmp|sec|short):\d{13}(?:,(?:fmp|sec|short):\d{13}){0,2}$/.test(tags)) {
          res.setHeader('X-Eagle-Metric-Sources',tags);
        }
      }
      if (!upstream.ok) {
        if (upstream.status === 400 && path === '/api/chart-history' && forwarded.has('symbols')) {
          return reply(400, '{"error":"Invalid quote batch"}');
        }
        const reason = upstreamReason(body);
        if (upstream.status === 404 && reason === 'no-bars') {
          const ttl = upstream.headers.get('X-Eagle-History-TTL');
          if (ttl !== null && /^\d{1,10}$/.test(ttl)) res.setHeader('X-Eagle-History-TTL', ttl);
          return reply(404, NO_BARS);
        }
        log(`Chart history ${series}: history service HTTP ${upstream.status}` + (reason ? ` (${reason})` : ''));
        return reply(502, reason ? JSON.stringify({ ...JSON.parse(unavailable), reason }) : unavailable);
      }
      for (const name of HISTORY_HEADERS) {
        const value = upstream.headers.get(name);
        if (value !== null) res.setHeader(name, value);
      }
      if (key && upstream.status === 200) relay.save(key, forwarded, upstream.headers, body, start);
      if (res.eagleGate) {
        const timings = [res.eagleGate, 'remote;dur=' + (first - sent).toFixed(1),
          'read;dur=' + (end - first).toFixed(1), upstream.headers.get('Server-Timing')];
        res.setHeader('Server-Timing', timings.filter(Boolean).join(', '));
      }
      return reply(200, body);
    } catch (error) {
      log(`Chart history ${series}: history service unreachable (${error.name})`);
      reply(502, unavailable);
    }
  }
}

/** Same-origin API routes for the development server and the built site. */
export function createHistoryRoutes({
  base, token, log,
  remoteMetrics = process.env.EAGLE_METRICS_REMOTE === '1',
  metricsBase = process.env.EAGLE_METRICS_REMOTE_URL,
  metricsToken = process.env.EAGLE_METRICS_REMOTE_TOKEN,
} = {}) {
  // Keep the access API and the other service available during a partial
  // rollout. Never redirect a misconfigured service to another credential.
  function service(name, address, credential) {
    if (!address && !credential) return () => unavailableHistory;
    try {
      historyServiceUrl(address);
      if (typeof credential !== 'string' || credential.length < 32) throw new Error();
    } catch {
      log?.('Invalid Eagle ' + name + ' service configuration');
      return () => unavailableHistory;
    }
    return options => createHistoryProxy({ base: address, token: credential, log, ...options });
  }
  const make = service('history', base, token);
  const separateMetrics = Boolean(metricsBase || metricsToken);
  const makeMetrics = separateMetrics ? service('metrics', metricsBase, metricsToken) : make;
  // Optional staging override: never forward the regular credential to the isolated collector.
  const isolated = process.env.EAGLE_ACCESS_ENV === 'staging' &&
    (process.env.EAGLE_STAGING_INPUTS_URL || process.env.EAGLE_STAGING_INPUTS_TOKEN);
  const inputs = isolated
    ? service('metric inputs', process.env.EAGLE_STAGING_INPUTS_URL, process.env.EAGLE_STAGING_INPUTS_TOKEN)({ metrics: true })
    : separateMetrics || remoteMetrics ? makeMetrics({ metrics: true }) : createMetricInputsRoute();
  return new Map([
    ['/api/cot', createCotRoute()],
    ['/api/research', createResearchRoute()],
    ['/api/dex-trades', createDexTradesRoute()],
    ['/api/fmp-research', process.env.FMP_API_KEY ? createFmpResearchRoute() : makeMetrics({ fmpResearch: true, timeoutMs: 20_000 })],
    ['/api/market-close', process.env.MASSIVE_API_KEY ? createMarketCloseRoute() : makeMetrics({ marketClose: true, timeoutMs: 42_000 })],
    ['/api/news', process.env.ALPACA_API_KEY_ID && process.env.ALPACA_API_SECRET
      ? createNewsRoute() : makeMetrics({ news: true, timeoutMs: 20_000 })],
    ['/api/asset-names', process.env.ALPACA_API_KEY_ID && process.env.ALPACA_API_SECRET
      ? createAssetNamesRoute() : makeMetrics({ assetNames: true, timeoutMs: 15_000 })],
    ['/api/metric-inputs', inputs],
    ['/api/chart-history', make({})],
    ['/api/chart-live', make({ live: true })],
    ['/api/chart-notice', make({ notice: true })],
  ]);
}

/** Handles unexpected route errors for the standalone server and Vercel functions. */
export async function serveHistoryRoute(route, req, res) {
  try {
    return await route(req, res);
  } catch (error) {
    if (res.destroyed || res.writableEnded) return;
    console.error('Unable to serve Eagle chart data:', error.name);
    if (res.headersSent) return res.destroy();
    return res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(UNAVAILABLE);
  }
}

function unavailableHistory(_req, res) {
  res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(UNAVAILABLE);
}
