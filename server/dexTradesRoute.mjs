const networks = new Map([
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

function isAddress(value, network) {
  return typeof value === 'string' && (network === 'solana' ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ : /^0x[0-9a-f]{40}$/i).test(value);
}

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
  const pools = new Map();
  let requests = [];
  async function get(path) {
    requests = requests.filter(time => Date.now() - time < 60_000);
    if (requests.length >= 8) throw Object.assign(new Error('Public DEX feed budget used'), { localLimit: true });
    requests.push(Date.now());
    const out = await fetch('https://api.geckoterminal.com/api/v2' + path, {
      headers: { Accept: 'application/json;version=20230203' },
      signal: AbortSignal.timeout(8_000), redirect: 'error',
    });
    if (!out.ok) throw new Error('GeckoTerminal HTTP ' + out.status);
    return (await out.json()).data;
  }
  async function load(token, kind) {
    const [network, address] = networks.get(token);
    let pool = pools.get(token);
    if (!pool || pool.until < Date.now()) {
      const available = await get(`/networks/${network}/tokens/${address}/pools`);
      if (!Array.isArray(available)) throw new Error('Invalid pool list');
      const choice = available.find(item => isAddress(item?.attributes?.address, network));
      if (!choice) throw new Error('No verified pool for token');
      pool = { address: choice.attributes.address, name: String(choice.attributes.name ?? token).slice(0, 100), until: Date.now() + 3_600_000 };
      pools.set(token, pool);
    }
    const path = `/networks/${network}/pools/${pool.address}`;
    if (kind === 'volume') {
      const candleData = await get(path + '/ohlcv/hour?aggregate=1&limit=1000&currency=usd&include_empty_intervals=true');
      const candles = candleData?.attributes?.ohlcv_list;
      if (!Array.isArray(candles)) throw new Error('Invalid pool OHLCV');
      const lastComplete = Math.floor(Date.now() / 3_600_000) * 3600;
      const volume = candles.flatMap(([time, , , , , usd]) =>
        Number.isSafeInteger(time) && time > 0 && time < lastComplete && Number.isFinite(usd) && usd >= 0
          ? [{ at: new Date(time * 1000).toISOString(), volume: usd }] : [])
        .sort((a, b) => a.at.localeCompare(b.at));
      return { token, network, pool: pool.name, volume };
    }
    const trades = await get(path + '/trades');
    if (!Array.isArray(trades)) throw new Error('Invalid pool trades');
    return { token, network, pool: pool.name, ...poolTrades(trades, address, network) };
  }
  return async (req, res) => {
    const reply = (status, data) => res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': status === 200 && !req.eaglePrivate ? 'public, max-age=60' : 'no-store',
    }).end(JSON.stringify(data));
    if (req.method !== 'GET' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return reply(403, {});
    const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const token = query.get('token');
    const kind = query.get('kind') ?? 'trades';
    if (!networks.has(token)) return reply(400, { error: 'Unsupported DEX token' });
    if (kind !== 'trades' && kind !== 'volume') return reply(400, { error: 'Unsupported DEX data' });
    const key = token + ':' + kind;
    const saved = cache.get(key);
    if (saved && Date.now() < saved.until) return reply(200, saved.body);
    if (!pending.has(key)) pending.set(key, load(token, kind).then(body => {
      cache.set(key, { body, until: Date.now() + (kind === 'volume' ? 900_000 : 180_000) });
      return body;
    }).finally(() => pending.delete(key)));
    try {
      const fresh = await pending.get(key);
      res.setHeader?.('X-Eagle-Source-Status','fresh');
      return reply(200, fresh);
    } catch (error) {
      if (!error.localLimit && (!saved || Date.now() >= saved.until + 3_600_000)) {
        res.setHeader?.('X-Eagle-Source-Status', 'failed');
      }
      return saved && Date.now() < saved.until + 3_600_000
        ? reply(200, { ...saved.body, stale: true }) : reply(502, { error: 'DEX trades unavailable' });
    }
  };
}
