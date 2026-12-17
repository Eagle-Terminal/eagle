import { HISTORY_SEARCH, historySymbolFor, isCryptoSymbol } from '../src/chart/historyUniverse.ts';

// The scan is fixed by the catalog, never by the user's watchlists or URL parameters.
// Only reference indexes are eligible. No CFD/ETF substitutes for missing benchmarks.
const indexes = {
  SPX: 'SP:SPX', NDX: 'NASDAQ:NDX', DJI: 'DJ:DJI', RUT: 'FTSE:RUT', TSX: 'TSX:TSX', TX60: 'TSX:TX60',
  IBOV: 'BMFBOVESPA:IBOV', SMLL: 'BMFBOVESPA:SMLL', IPC: 'BMV:ME', IPSA: 'BCS:MXIPSAPC', COLCAP: 'BVC:ICAP',
  SPBLPGPT: 'BVL:MXNUAMPEGEN', UKX: 'FTSE:UKX', MCX: 'FTSE:MCX', DAX: 'XETR:DAX', MDAX: 'XETR:MDAX', SDAX: 'XETR:SDXP',
  CAC: 'EURONEXT:PX1', SBF120: 'EURONEXT:PX4', FTSEMIB: 'INDEX:FTSEMIB', IBEX: 'BME:IBC', AEX: 'EURONEXT:AEX',
  SMI: 'SIX:SMI', OMXS30: 'OMXSTO:OMXS30', OBX: 'OSL:OBX', OMXC25: 'OMXCOP:OMXC25', OMXH25: 'OMXHEX:OMXH25',
  BEL20: 'EURONEXT:BEL20', ATX: 'VIE:ATX', ISEQ: 'EURONEXT:ISE20', PSI: 'EURONEXT:PSI20', ASE: 'ATHEX:GD',
  WIG20: 'GPW:WIG20', PX: 'PSECZ:PX', BUX: 'BET:BUX', XU100: 'BIST:XU100', RTSI: 'RUS:RTSI',
  NKY: 'TVC:NI225', TPX: 'TSE:TOPIX', SHCOMP: 'SSE:000001', CSI300: 'SSE:000300', SZCOMP: 'SZSE:399001',
  HSI: 'HSI:HSI', HSCEI: 'HSI:HSCEI', TWSE: 'TWSE:IX0001', KOSPI: 'KRX:KOSPI', KOSDAQ: 'KRX:KOSDAQ',
  NIFTY: 'NSE:NIFTY', SENSEX: 'BSE:SENSEX', STI: 'TVC:STI', KLCI: 'FTSEMYX:FBMKLCI', JCI: 'IDX:COMPOSITE',
  SET: 'SET:SET', PSEI: 'PSE:PSEI', VNINDEX: 'HOSE:VNINDEX', KSE100: 'PSX:KSE100', TA35: 'TASE:TA35',
  TASI: 'TADAWUL:TASI', ADXGI: 'ADX:FADGI', DFMGI: 'DFM:DFMGI', QSI: 'QSE:GNRI', TOP40: 'JSE:J200',
  JALSH: 'JSE:J203', EGX30: 'EGX:EGX30', NGX30: 'NSENG:NGX30', MASI: 'CSEMA:MASI', AS51: 'SP:XJO', NZ50: 'NZX:NZ50G',
};
const byIndex = new Map(Object.entries(indexes).map(([key, ticker]) => [ticker, key]));
const byTicker = new Map(HISTORY_SEARCH.flatMap(({ ticker }) => {
  const symbol = historySymbolFor(ticker);
  return symbol && !isCryptoSymbol(symbol) ? [[symbol, ticker]] : [];
}));
const world = {
  columns: ['type', 'time', 'change', 'Perf.W', 'Perf.1M', 'Perf.YTD'],
  symbols: { tickers: Object.values(indexes) },
};
const companies = {
  columns: ['type', 'time', 'currency', 'sector', 'industry', 'market_cap_basic', 'earnings_per_share_diluted_ttm',
    'dividends_yield_current', 'premarket_time', 'premarket_change_abs', 'premarket_close', 'postmarket_time', 'postmarket_close', 'close'],
  filter: [
    { left: 'name', operation: 'in_range', right: [...byTicker.keys()] },
    { left: 'exchange', operation: 'in_range', right: ['NYSE', 'NASDAQ', 'AMEX', 'CBOE'] },
    { left: 'type', operation: 'in_range', right: ['stock', 'dr', 'fund'] },
  ],
  range: [0, byTicker.size],
};

// The ids predate this feed. These are index groups themselves, never ETF holdings.
const constituents = {
  SPY: ['SP:SPX', 495, 515], QQQ: ['NASDAQ:NDX', 99, 110], DIA: ['DJ:DJI', 30, 30], IWM: ['TVC:RUT', 1700, 2200],
};
const indices = {
  columns: ['name', 'indexes'],
  symbols: { groups: [{ type: 'index', values: Object.values(constituents).map(([index]) => index) }] },
  range: [0, 3000],
};
function composition(rows, at) {
  const data = {};
  for (const [id, [index, min, max]] of Object.entries(constituents)) {
    const names = new Set(rows.flatMap(row => {
      if (!Array.isArray(row?.d)) return [];
      const [symbol, memberships] = row.d;
      return typeof symbol === 'string' && /^[A-Z0-9.\-]{1,12}$/.test(symbol) && Array.isArray(memberships)
        && memberships.some(entry => entry?.proname === index) ? [symbol] : [];
    }));
    if (names.size < min || names.size > max) continue;
    const symbols = [...names].flatMap(name => byTicker.get(name) ?? []).sort();
    if (symbols.length) data[id] = { symbols, total: names.size };
  }
  if (!Object.keys(data).length) throw new Error('Empty index composition');
  return { feed: 'indices', at, source: 'TradingView', data };
}

const day = 86_400_000;
const finite = value => Number.isFinite(value) ? value : undefined;
const label = value => typeof value === 'string' && value.trim() && value.length < 120 ? value.trim() : undefined;
const ny = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' });
const sessionDate = seconds => Number(ny.format(seconds * 1000).replaceAll('-', ''));
function extendedSession(session, time, price, reference, at) {
  if (!Number.isSafeInteger(time) || time * 1000 > at || time * 1000 < at - 5 * day ||
      !Number.isFinite(price) || !Number.isFinite(reference) || price <= 0 || reference <= 0) return {};
  return { [session + '_DATE']: sessionDate(time), [session + '_PRICE']: price, [session + '_REFERENCE']: reference };
}

function normalize(feed, rows, at) {
  const data = {};
  for (const row of rows) {
    if (!Array.isArray(row?.d) || typeof row.s !== 'string') continue;
    const [type, time, ...fields] = row.d;
    // Some venues close for several days. Reject dormant series and future sessions.
    if (!Number.isSafeInteger(time) || time * 1000 < at - 5 * day || time * 1000 > at + day) continue;
    const future = time * 1000 > at + 60_000;
    if (feed === 'world') {
      if (future) continue;
      const symbol = byIndex.get(row.s);
      const [today, week, month, year] = fields;
      if (!symbol || type !== 'index' || !fields.some(Number.isFinite)) continue;
      data[symbol] = { time, '1D': finite(today), '1W': finite(week), '1M': finite(month), YTD: finite(year) };
    } else {
      const [exchange, name] = row.s.split(':');
      const symbol = byTicker.get(name);
      const [currency, sector, industry, cap, eps, yieldPct, premarket, change, prePrice, postmarket, postPrice, close] = fields;
      if (!symbol || !['NYSE', 'NASDAQ', 'AMEX', 'CBOE'].includes(exchange) ||
          !['stock', 'dr', 'fund'].includes(type) || currency !== 'USD') continue;
      const pre = extendedSession('PRE', premarket, prePrice, Number.isFinite(change) ? prePrice - change : undefined, at);
      const post = extendedSession('POST', postmarket, postPrice, close, at);
      // A provider can pre-label the upcoming session. Only use non-price metadata until it starts.
      const metrics = future ? {} : {
        MARKET_CAP: cap > 0 ? finite(cap) : undefined, EPS: finite(eps), DIVIDEND_YIELD: finite(yieldPct),
        ...(pre.PRE_DATE >= sessionDate(time) ? { ...pre, CHANGE_PRE_MARKET: change } : {}),
        ...(post.POST_DATE === sessionDate(time) ? post : {}),
      };
      if (label(sector) || label(industry) || Object.values(metrics).some(Number.isFinite))
        data[symbol] = { sector: label(sector), industry: label(industry), metrics };
    }
  }
  if (!Object.keys(data).length) throw new Error('Empty market reference');
  return { feed, source: 'TradingView', at, data };
}

export function createMarketReferenceRoute({ fetch = globalThis.fetch, now = Date.now } = {}) {
  const cache = new Map();
  async function load(feed) {
    const market = feed === 'world' ? 'global' : 'america';
    const response = await fetch('https://scanner.tradingview.com/' + market + '/scan', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'Eagle/1.0' },
      body: JSON.stringify({ world, companies, indices }[feed]),
    });
    if (!response.ok) throw new Error('Reference service unavailable');
    const result = await response.json();
    if (!Array.isArray(result?.data)) throw new Error('Invalid reference response');
    if (feed === 'indices') {
      if (result.totalCount !== result.data.length) throw new Error('Truncated index composition');
      return JSON.stringify(composition(result.data, now()));
    }
    return JSON.stringify(normalize(feed, result.data, now()));
  }
  return async (req, res) => {
    const reply = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'private, max-age=60' : 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(body);
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, '{}');
    const feed = new URL(req.url, 'http://localhost').searchParams.get('feed');
    if (!['world', 'companies', 'indices'].includes(feed)) return reply(400, '{}');
    let cached = cache.get(feed);
    if (!cached || cached.until <= now()) {
      cached = { until: Infinity };
      cache.set(feed, cached);
      cached.pending = load(feed).then(body => {
        cached.until = now() + ({ world: 5, companies: 15, indices: 360 }[feed]) * 60_000;
        return body;
      }, () => { cached.until = now() + 30_000; });
    }
    const body = await cached.pending;
    return body ? reply(200, body) : reply(503, '{}');
  };
}
