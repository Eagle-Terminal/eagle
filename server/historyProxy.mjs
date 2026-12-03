// Dev-server middleware that forwards /api/chart-history to the history-pilot service.
// The token is added here, on the server, and never reaches the browser.
const INTERVALS = new Set(['1D', '1h']);
// Response headers passed through to the chart, in their canonical spelling.
export const FORWARDED_HEADERS = [
  'X-Eagle-History-Cache', 'X-Eagle-History-Session', 'X-Eagle-History-Complete', 'X-Eagle-History-Attempts',
  'X-Eagle-History-TTL', 'X-Eagle-Alpaca-Requests', 'X-Eagle-Alpaca-Requests-Interval',
];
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

export function createHistoryProxy({ base, token, fetch = globalThis.fetch, timeoutMs = 20_000, log = () => {} }) {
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
    const interval = new URL(req.url ?? '/', 'http://localhost').searchParams.get('interval');
    if (!INTERVALS.has(interval)) return reply(400, '{"error":"Unsupported interval"}');
    const target = new URL('/api/chart-history', origin);
    target.searchParams.set('interval', interval);
    try {
      const upstream = await fetch(target, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
      });
      const body = await upstream.text();
      if (!upstream.ok) {
        log(`Chart history ${interval}: history service HTTP ${upstream.status}`);
        return reply(502, UNAVAILABLE);
      }
      for (const name of FORWARDED_HEADERS) {
        const value = upstream.headers.get(name);
        if (value !== null) res.setHeader(name, value);
      }
      reply(200, body);
    } catch (error) {
      log(`Chart history ${interval}: history service unreachable (${error.name})`);
      reply(502, UNAVAILABLE);
    }
  };
}
