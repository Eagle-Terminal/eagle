// Dev-server middleware that forwards /api/chart-history to the history-pilot service.
// The token is added here, on the server, and never reaches the browser.
import { isHistorySeries, isHistorySymbol } from '../src/chart/historyUniverse.ts';
import { HISTORY_HEADERS } from './historyRoute.mjs';

// Response headers passed through to the chart, in their canonical spelling.
export const FORWARDED_HEADERS = HISTORY_HEADERS;
const RANGE_PARAMS = ['before', 'after', 'bars', 'priority', 'source'];
const UNAVAILABLE = '{"error":"Chart history unavailable"}';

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

/** `live`: forwards /api/chart-live (symbols and after) instead of /api/chart-history. */
export function createHistoryProxy({ base, token, fetch = globalThis.fetch, timeoutMs = 90_000, log = () => {}, live = false }) {
  if (!token || token.length < 32) throw new Error('The remote chart history requires EAGLE_HISTORY_TOKEN in the server environment');
  const origin = historyServiceUrl(String(base));
  return async function historyProxy(req, res) {
    const reply = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(body);
    };
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
      return reply(403, '{"error":"Request refused"}');
    }
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    if (live) return forward('/api/chart-live', liveParams(params), 'live', reply, res);
    const symbol = params.get('symbol');
    const interval = params.get('interval');
    if (!isHistorySymbol(symbol)) return reply(400, '{"error":"Unsupported symbol"}');
    if (!isHistorySeries(symbol, interval)) return reply(400, '{"error":"Unsupported interval"}');
    // Only the series and the range parameters go to the service, which validates the range itself.
    const forwarded = new URLSearchParams({ symbol, interval });
    for (const name of RANGE_PARAMS) if (params.has(name)) forwarded.set(name, params.get(name).slice(0, 16));
    return forward('/api/chart-history', forwarded, `${symbol} ${interval}` + (forwarded.has('before') ? ` before ${forwarded.get('before')}` : ''), reply, res);
  };
  // Only the symbols and `after` go to the service, which validates them itself.
  function liveParams(params) {
    const forwarded = new URLSearchParams({ symbols: (params.get('symbols') ?? '').slice(0, 400) });
    if (params.has('after')) forwarded.set('after', params.get('after').slice(0, 16));
    return forwarded;
  }
  async function forward(path, forwarded, series, reply, res) {
    const target = new URL(path, origin);
    target.search = forwarded.toString();
    // The browser closing its request closes the service's, so a load nobody waits for can be withdrawn.
    const gone = new AbortController();
    res.once?.('close', () => { if (!res.writableFinished) gone.abort(); });
    try {
      const upstream = await fetch(target, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), gone.signal]), redirect: 'error',
      });
      const body = await upstream.text();
      if (!upstream.ok) {
        log(`Chart history ${series}: history service HTTP ${upstream.status}`);
        return reply(502, UNAVAILABLE);
      }
      for (const name of FORWARDED_HEADERS) {
        const value = upstream.headers.get(name);
        if (value !== null) res.setHeader(name, value);
      }
      reply(200, body);
    } catch (error) {
      log(`Chart history ${series}: history service unreachable (${error.name})`);
      reply(502, UNAVAILABLE);
    }
  }
}
