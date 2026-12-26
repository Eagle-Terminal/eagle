import { HISTORY_SEARCH, historySymbolFor } from '../src/chart/historyUniverse.ts';

const DAY = 24 * 60 * 60 * 1000;
const catalog = new Map(HISTORY_SEARCH.map(({ ticker }) => [historySymbolFor(ticker), ticker]));

/** One server-side request per refresh, shared by every search on the preview. */
export function createAssetNamesRoute({
  key = process.env.ALPACA_API_KEY_ID,
  secret = process.env.ALPACA_API_SECRET,
  fetch = globalThis.fetch,
} = {}) {
  let cached;
  let nextRefresh = 0;
  let refreshFailed = false;
  let pending;
  async function refresh() {
    const host = key.startsWith('PK') ? 'paper-api.alpaca.markets' : 'api.alpaca.markets';
    const response = await fetch(`https://${host}/v2/assets?asset_class=us_equity`, {
      headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret },
      signal: AbortSignal.timeout(10_000), redirect: 'error',
    });
    if (!response.ok) throw new Error('Asset catalog unavailable');
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Invalid asset catalog');
    const names = new Map();
    for (const row of rows) {
      const ticker = catalog.get(row?.symbol);
      if (ticker && typeof row.name === 'string' && row.name.trim()) names.set(ticker, row.name.trim());
    }
    if (!names.size) throw new Error('Empty asset catalog');
    cached = JSON.stringify(Object.fromEntries(names));
    refreshFailed = false;
    nextRefresh = Date.now() + DAY;
  }
  return async (req, res) => {
    const reply = (status, body) => res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 && !req.eaglePrivate ? 'private, max-age=3600' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(body);
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, '{}');
    if (key && secret && Date.now() >= nextRefresh) {
      pending ??= refresh().catch(() => { refreshFailed = true; nextRefresh = Date.now() + 60_000; }).finally(() => { pending = undefined; });
      await pending;
      if (!refreshFailed) res.setHeader?.('X-Eagle-Source-Status','fresh');
    }
    if (refreshFailed) res.setHeader?.('X-Eagle-Source-Status', cached ? 'stale' : 'failed');
    return cached ? reply(200, cached) : reply(503, '{}');
  };
}
