import { HISTORY_SEARCH, historySymbolFor, isCryptoSymbol } from '../src/chart/historyUniverse.ts';

const endpoint = 'https://data.alpaca.markets/v1beta1/news';
const ttl = 120_000;
const limit = 50;
const appTickers = new Map(HISTORY_SEARCH.map(({ ticker, alias }) => [alias ?? ticker, ticker]));

export function newsSymbols(query) {
  if (query === null) return [];
  const values = query.split(',');
  if (values.length > limit || values.some(symbol => !/^[A-Z\d.-]{1,12}$/.test(symbol) || !historySymbolFor(symbol))) return null;
  return [...new Set(values)].sort();
}

function normalizeArticle(row) {
  const id = typeof row?.id === 'number' || typeof row?.id === 'string' ? String(row.id).slice(0, 64) : '';
  const title = typeof row?.headline === 'string' ? row.headline.trim().slice(0, 240) : '';
  if (!id || !title || typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at))) return undefined;
  let link;
  if (typeof row.url === 'string' && row.url.length <= 500) {
    try { if (new URL(row.url).protocol === 'https:') link = row.url; } catch { /* No valid source link. */ }
  }
  const symbols = Array.isArray(row.symbols) ? [...new Set(row.symbols.flatMap(symbol =>
    typeof symbol === 'string' && /^[A-Z\d.-]{1,12}$/.test(symbol) ? [appTickers.get(symbol) ?? symbol] : []))] : [];
  return {
    id, title, at: row.created_at, source: typeof row.source === 'string' ? row.source.slice(0, 48) : 'Alpaca',
    feed: 'companies', symbols, link,
  };
}

export function createNewsRoute({
  key = process.env.ALPACA_API_KEY_ID,
  secret = process.env.ALPACA_API_SECRET,
  fetch = globalThis.fetch,
} = {}) {
  const cache = new Map();
  const pending = new Map();
  async function load(symbols) {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({
      limit: String(limit), sort: 'desc', include_content: 'false',
      start: new Date(Date.now() - 7 * 86_400_000).toISOString(),
    });
    if (symbols.length) url.searchParams.set('symbols', symbols.map(ticker => {
      const canonical = historySymbolFor(ticker);
      return isCryptoSymbol(canonical) ? ticker : canonical;
    }).join(','));
    const response = await fetch(url, {
      headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret },
      signal: AbortSignal.timeout(12_000), redirect: 'error',
    });
    if (!response.ok) throw new Error('Alpaca News HTTP ' + response.status);
    const body = await response.json();
    if (!Array.isArray(body?.news)) throw new Error('Invalid Alpaca News response');
    return [...new Map(body.news.flatMap(row => {
      const item = normalizeArticle(row);
      return item ? [[item.id, item]] : [];
    })).values()];
  }

  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const symbols = newsSymbols(new URL(req.url ?? '/', 'http://localhost').searchParams.get('symbols'));
    if (!symbols) return reply(400, { error: 'Invalid news symbols' });
    if (!key || !secret) return reply(503, { error: 'Alpaca News unavailable' });
    const cacheKey = symbols.join(',');
    const saved = cache.get(cacheKey);
    if (saved && Date.now() < saved.until) return reply(200, { items: saved.items });
    if (!pending.has(cacheKey)) {
      if (pending.size >= 6) return reply(503, { error: 'Alpaca News busy' });
      pending.set(cacheKey, load(symbols).then(items => {
        if (!cache.has(cacheKey) && cache.size >= 64) cache.delete(cache.keys().next().value);
        cache.set(cacheKey, { items, until: Date.now() + ttl });
        return items;
      }).finally(() => pending.delete(cacheKey)));
    }
    try {
      const fresh = { items: await pending.get(cacheKey) };
      res.setHeader?.('X-Eagle-Source-Status','fresh');
      return reply(200, fresh);
    } catch {
      if (!saved || Date.now() >= saved.until + 3_600_000) res.setHeader?.('X-Eagle-Source-Status', 'failed');
      return saved && Date.now() < saved.until + 3_600_000
        ? reply(200, { items: saved.items, stale: true }) : reply(502, { error: 'Alpaca News unavailable' });
    }
  };
}
