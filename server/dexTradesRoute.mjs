import { createSwapReader, pools } from './engine/research/poolSwaps.mjs';

export const networks = new Map([
  ['WETH', ['eth', '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2']],
  ['WBTC', ['eth', '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599']],
  ['SOL', ['solana', 'So11111111111111111111111111111111111111112']],
  ['LINK', ['eth', '0x514910771af9ca656af840dff83e8264ecf986ca']],
  ['UNI', ['eth', '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984']],
  ['AAVE', ['eth', '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9']],
  ['ARB', ['arbitrum', '0x912ce59144191c1204e64559fe8253a0e49e6548']],
  ['PEPE', ['eth', '0x6982508145454ce325ddbe47a25d4ec3d2311933']],
]);
const thresholds = { '100K': 100_000, '500K': 500_000, '1M': 1_000_000 };

export function poolTrades(rows, tokenAddress, network) {
  const normalize = address => typeof address === 'string' ? network === 'solana' ? address : address.toLowerCase() : undefined;
  const token = normalize(tokenAddress);
  const trades = [...new Map(rows.flatMap(row => {
    const item = row?.attributes;
    if (!row?.id || !item || item.is_anomalous) return [];
    const buy = normalize(item.to_token_address) === token;
    if (!buy && normalize(item.from_token_address) !== token) return [];
    const at = Date.parse(item.block_timestamp);
    const volume = Number(item.volume_in_usd);
    const price = Number(buy ? item.price_to_in_usd : item.price_from_in_usd);
    if (!Number.isFinite(at) || !Number.isFinite(volume) || volume <= 0) return [];
    return [[row.id, { at, volume, buy, price: Number.isFinite(price) && price > 0 ? price : undefined }]];
  })).values()].sort((a, b) => a.at - b.at);
  return aggregate(trades);
}

function aggregate(trades) {
  const hours = new Map();
  const large = Object.fromEntries(Object.keys(thresholds).map(tier => [tier, new Map()]));
  for (const trade of trades) {
    const hour = new Date(Math.floor(trade.at / 3_600_000) * 3_600_000).toISOString();
    const bucket = hours.get(hour) ?? { at: hour, buy: 0, sell: 0 };
    const side = trade.buy ? 'buy' : 'sell';
    bucket[side] += trade.volume;
    if (trade.price !== undefined) bucket.price = trade.price;
    hours.set(hour, bucket);
    for (const [tier, threshold] of Object.entries(thresholds)) {
      if (trade.volume < threshold) continue;
      const big = large[tier].get(hour) ?? { at: hour, buy: 0, sell: 0, trades: 0 };
      big[side] += trade.volume;
      big.trades++;
      large[tier].set(hour, big);
    }
  }
  return {
    count: trades.length,
    start: trades.length ? new Date(trades[0].at).toISOString() : undefined,
    end: trades.length ? new Date(trades.at(-1).at).toISOString() : undefined,
    flow: [...hours.values()],
    large: Object.fromEntries(Object.entries(large).map(([tier, entries]) => [tier, [...entries.values()]])),
  };
}

export function createDexTradesRoute(fetch = globalThis.fetch) {
  const cache = new Map();
  const pending = new Map();
  const firstPages = new Map();
  const swaps = createSwapReader(fetch);
  let requests = [];
  async function get(path) {
    requests = requests.filter(time => Date.now() - time < 60_000);
    if (requests.length >= 8) throw new Error('Public DEX feed budget used');
    requests.push(Date.now());
    const out = await fetch('https://api.geckoterminal.com/api/v2' + path, {
      headers: { Accept: 'application/json;version=20230203' },
      signal: AbortSignal.timeout(8_000), redirect: 'error',
    });
    if (!out.ok) throw new Error('GeckoTerminal HTTP ' + out.status);
    return (await out.json()).data;
  }
  async function load(token, kind, extended) {
    const [network, address] = networks.get(token);
    const [poolAddress, pool] = pools[token];
    const path = `/networks/${network}/pools/${poolAddress}`;
    if (kind === 'volume') {
      const series = path + '/ohlcv/hour?aggregate=1&limit=1000&currency=usd&include_empty_intervals=true';
      if (!(firstPages.get(token)?.until > Date.now())) {
        const page = get(series).then(data => {
          const rows = data?.attributes?.ohlcv_list;
          if (!Array.isArray(rows) || !rows.length) throw new Error('Invalid pool OHLCV');
          return rows;
        }).catch(error => { firstPages.delete(token); throw error; });
        firstPages.set(token, { page, until: Date.now() + 900_000 });
      }
      const candles = [...await firstPages.get(token).page];
      // 30 daily points plus up to 30 trailing days per point exceed a page.
      const first = Math.min(...candles.map(row => row[0]));
      if (extended && candles.length >= 999 && Number.isSafeInteger(first)) {
        try {
          const previous = await get(series + '&before_timestamp=' + first);
          const older = previous?.attributes?.ohlcv_list;
          if (Array.isArray(older)) candles.push(...older.filter(row => row[0] < first));
        } catch { /* The first page still covers all periods with a shorter trailing profile. */ }
      }
      const lastComplete = Math.floor(Date.now() / 3_600_000) * 3600;
      const volume = candles.flatMap(([time, , , , , usd]) =>
        Number.isSafeInteger(time) && time > 0 && time < lastComplete && Number.isFinite(usd) && usd >= 0
          ? [{ at: new Date(time * 1000).toISOString(), volume: usd }] : [])
        .sort((a, b) => a.at.localeCompare(b.at));
      const unique = [...new Map(volume.map(row => [row.at, row])).values()];
      if (!unique.length) throw new Error('No pool history');
      return { token, network, pool, poolAddress, source: 'GeckoTerminal',
        stale: Date.now() - Date.parse(unique.at(-1).at) > 2 * 3600_000,
        start: unique[0]?.at, end: unique.at(-1)?.at, count: unique.length, volume: unique };
    }
    if (network === 'eth') {
      try {
        const { trades, source } = await swaps(token);
        return { token, network, pool, poolAddress, source, ...aggregate(trades) };
      } catch { /* The same pool's recent GeckoTerminal sample is still useful. */ }
    }
    const trades = await get(path + '/trades');
    if (!Array.isArray(trades)) throw new Error('Invalid pool trades');
    const sample = poolTrades(trades, address, network);
    if (trades.length && !sample.count) throw new Error('No valid trades');
    return { token, network, pool, poolAddress, source: 'GeckoTerminal', ...sample };
  }
  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': status === 200 ? 'public, max-age=60' : 'no-store',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const token = query.get('token');
    const kind = query.get('kind') ?? 'trades';
    if (!networks.has(token)) return reply(400, { error: 'Unsupported DEX token' });
    if (kind !== 'trades' && kind !== 'volume') return reply(400, { error: 'Unsupported DEX data' });
    const extended = kind === 'volume' && query.get('history') !== 'short';
    const key = token + ':' + kind + (extended ? ':extended' : '');
    const saved = cache.get(key);
    if (saved && Date.now() < saved.until) return reply(200, saved.body);
    if (!pending.has(key)) pending.set(key, load(token, kind, extended).then(body => {
      cache.set(key, { body, until: kind === 'volume' ? firstPages.get(token).until : Date.now() + 180_000 });
      return body;
    }).finally(() => pending.delete(key)));
    try { return reply(200, await pending.get(key)); } catch {
      return saved && Date.now() < saved.until + 3_600_000
        ? reply(200, { ...saved.body, stale: true }) : reply(502, { error: 'DEX trades unavailable' });
    }
  };
}
