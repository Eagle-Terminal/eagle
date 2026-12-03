import { defineConfig } from 'vite';
import { exchangeChartTime } from './src/chart/demoBars.ts';
import { createHistoryProxy } from './server/historyProxy.mjs';

const ALPACA_TIMEFRAMES = new Map([['1D', '1Day'], ['1h', '1Hour']]);
const SYMBOLS = ['AAPL', 'MSFT'];
const DAY = 86_400_000;
const HISTORY_LIMIT = 1000;
const MAX_PAGES = 6;
const CACHE_TTL = 5 * 60_000;
const FAILURE_TTL = 5_000;
const newYorkDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', dateStyle: 'short' });

async function loadBars(interval, date, headers, countRequest) {
  const end = Date.parse(date + 'T03:59:59Z');
  const days = interval === '1D' ? 550 : 30;
  const url = new URL('https://data.alpaca.markets/v2/stocks/bars');
  url.search = new URLSearchParams({
    symbols: SYMBOLS.join(','), timeframe: ALPACA_TIMEFRAMES.get(interval),
    feed: 'sip', adjustment: 'split', limit: String(HISTORY_LIMIT),
    start: new Date(end - days * DAY).toISOString(), end: new Date(end).toISOString(),
  });
  const grouped = { AAPL: [], MSFT: [] };
  const signal = AbortSignal.timeout(15_000);
  let remaining = HISTORY_LIMIT;
  for (let page = 1; page <= MAX_PAGES; page++) {
    countRequest();
    const response = await fetch(url, { headers, signal, redirect: 'error' });
    if (!response.ok) throw new Error(`Alpaca HTTP ${response.status}`);
    const data = await response.json();
    for (const symbol of SYMBOLS) {
      const source = data.bars?.[symbol] ?? [];
      if (!Array.isArray(source) || source.length > remaining) throw new Error('Invalid chart history response');
      grouped[symbol].push(...source);
      remaining -= source.length;
    }
    if (!data.next_page_token) break;
    if (page === MAX_PAGES || !remaining || data.next_page_token === url.searchParams.get('page_token')) {
      throw new Error('History exceeded the pilot batch size');
    }
    url.searchParams.set('page_token', data.next_page_token);
  }
  return Object.fromEntries(SYMBOLS.map(symbol => {
    const source = grouped[symbol];
    if (!source.length) throw new Error('Missing chart history');
    let previous = -Infinity;
    const bars = source.map(({ t, o: open, h: high, l: low, c: close, v: volume }) => {
      const time = exchangeChartTime(Date.parse(t) / 1000);
      if (!(time > previous) || ![open, high, low, close, volume].every(Number.isFinite) ||
        low <= 0 || volume < 0 || low > Math.min(open, close) || high < Math.max(open, close)) {
        throw new Error('Invalid chart history');
      }
      previous = time;
      return { time, open, high, low, close, volume };
    });
    return [symbol, bars];
  }));
}

function chartHistoryPilot(headers) {
  // One retained batch and at most one upstream request per interval, shared by every chart.
  const cache = new Map();
  const pending = new Map();
  let upstreamRequests = 0;
  return {
    name: 'eagle-local-chart-history',
    configureServer(server) {
      server.middlewares.use('/api/chart-history', async (req, res) => {
        const reply = (code, json) => {
          res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(json);
        };
        if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
          return reply(403, '{"error":"Request refused"}');
        }
        const interval = new URL(req.url, 'http://localhost').searchParams.get('interval');
        if (!ALPACA_TIMEFRAMES.has(interval)) return reply(400, '{"error":"Unsupported interval"}');
        const date = newYorkDate.format(Date.now());
        let cached = cache.get(interval);
        let state = 'hit';
        while (!cached || cached.date !== date || cached.expiresAt <= Date.now()) {
          let request = pending.get(interval);
          state = request ? 'joined' : 'miss';
          if (!request) {
            request = loadBars(interval, date, headers, () => { upstreamRequests++; }).then(bars => ({
              date, expiresAt: Date.now() + CACHE_TTL, json: JSON.stringify(bars), ok: true,
            }), error => {
              server.config.logger.warn(`Chart history ${interval}: ${error.message}`);
              return { date, expiresAt: Date.now() + FAILURE_TTL, json: '{"error":"Chart history unavailable"}', ok: false };
            }).then(entry => {
              cache.set(interval, entry);
              pending.delete(interval);
              return entry;
            });
            pending.set(interval, request);
          }
          cached = await request;
        }
        res.setHeader('X-Eagle-History-Cache', state);
        res.setHeader('X-Eagle-Alpaca-Requests', upstreamRequests);
        res.setHeader('X-Eagle-History-TTL', Math.max(0, cached.expiresAt - Date.now()));
        reply(cached.ok ? 200 : 502, cached.json);
      });
    },
  };
}

// Remote mode: the dev server forwards /api/chart-history to the history-pilot service and adds the token itself.
function chartHistoryRemote(base, token) {
  let logger;
  // Created with the config, so a missing token or an invalid address stops the server from starting.
  const proxy = createHistoryProxy({ base, token, log: message => logger?.warn(message) });
  return {
    name: 'eagle-remote-chart-history',
    configureServer(server) {
      logger = server.config.logger;
      server.middlewares.use('/api/chart-history', proxy);
      server.config.logger.info('Chart history: forwarding /api/chart-history to ' + new URL(base).origin);
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  const enabled = command === 'serve' && !isPreview && process.env.EAGLE_HISTORY_PILOT === '1';
  // EAGLE_HISTORY_REMOTE_URL selects the remote mode explicitly; without it the pilot calls Alpaca locally.
  const remote = enabled ? process.env.EAGLE_HISTORY_REMOTE_URL : undefined;
  let plugin;
  if (remote) {
    plugin = chartHistoryRemote(remote, process.env.EAGLE_HISTORY_TOKEN);
  } else if (enabled) {
    const key = process.env.ALPACA_API_KEY_ID;
    const secret = process.env.ALPACA_API_SECRET;
    if (!key || !secret) throw new Error('The chart pilot requires Alpaca credentials in the server environment');
    plugin = chartHistoryPilot({ 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret });
  }
  return {
    define: { 'import.meta.env.EAGLE_HISTORY_PILOT': JSON.stringify(enabled) },
    plugins: plugin ? [plugin] : [],
  };
});
