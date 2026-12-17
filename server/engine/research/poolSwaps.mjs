// token0/token1 and fee checked on each Uniswap v3 pool. Keep the same pool
// across the hourly candles, Ethereum logs and limited GeckoTerminal sample.
export const pools = {
  WETH: ['0x8ad599c3a0ff1de082011efddc58f1908eb6e6d8', 'USDC / WETH 0.3%'],
  WBTC: ['0x4585fe77225b41b697c938b018e2ac67ac5a20c0', 'WBTC / WETH 0.05%'],
  LINK: ['0xa6cc3c2531fdaa6ae1a3ca84c2855806728693e8', 'LINK / WETH 0.3%'],
  UNI: ['0x1d42064fc4beb5f8aaf85f4617ae8b3b5b8bd801', 'UNI / WETH 0.3%'],
  AAVE: ['0x5ab53ee1d50eef2c1dd3d5402789cd27bb52c1bb', 'AAVE / WETH 0.3%'],
  PEPE: ['0x11950d141ecb863f01007add7d1a342041227b58', 'PEPE / WETH 0.3%'],
  SOL: ['Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', 'SOL / USDC'],
  ARB: ['0xc6f780497a95e246eb9449f5e4770916dcd6396a', 'ARB / WETH 0.05%'],
};

const swap = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67';
const hour = 3600_000;

export function decodeSwap(row, token, rates) {
  const at = Number(row.blockTimestamp) * 1000;
  if (row.removed || row.address !== pools[token][0] || row.topics?.[0] !== swap ||
      !/^0x[0-9a-f]{320}$/i.test(row.data) || !Number.isSafeInteger(at) || at <= 0 ||
      !/^0x[0-9a-f]{64}$/i.test(row.transactionHash) || !/^0x[0-9a-f]+$/i.test(row.logIndex)) throw new Error('Invalid swap log');
  // Signed pool deltas: a negative amount left the pool, i.e. a buy.
  const amount = (i, decimals) => {
    const raw = BigInt.asIntN(256, BigInt('0x' + row.data.slice(2 + i * 64, 66 + i * 64)));
    return Number(raw.toString() + 'e-' + decimals);
  };
  const base = amount(token === 'WETH' ? 1 : 0, token === 'WBTC' ? 8 : 18);
  const quote = amount(token === 'WETH' ? 0 : 1, token === 'WETH' ? 6 : 18);
  if (!base || !quote) return;
  const volume = Math.abs(quote) * rates.get(Math.floor(at / hour) * hour);
  if (base * quote >= 0 || !Number.isFinite(volume) || volume <= 0) throw new Error('Invalid swap valuation');
  return { id: row.transactionHash + ':' + row.logIndex, at, volume, buy: base < 0, price: volume / Math.abs(base) };
}

// Backfill one older page per refresh in a warm process. Never put a
// truncated response into the middle of the series or delay initial display.
async function earlier(fetch, token, previous) {
  const { oldest, size } = previous;
  const query = new URLSearchParams({ module: 'logs', action: 'getLogs', address: pools[token][0],
    topic0: swap, fromBlock: String(oldest - size), toBlock: String(oldest - 1) });
  const r = await fetch('https://eth.blockscout.com/api?' + query, {
    signal: AbortSignal.timeout(4500), redirect: 'error',
  });
  if (!r.ok) return;
  const { result } = await r.json();
  if (!Array.isArray(result) || !result.length) return;
  return result;
}

export async function rpc(fetch, method, params, network = 'eth') {
  const url = network === 'arbitrum' ? 'https://arb1.arbitrum.io/rpc' : 'https://ethereum-rpc.publicnode.com';
  const r = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method, id: 1, params }), signal: AbortSignal.timeout(6000), redirect: 'error',
  });
  if (!r.ok) throw new Error('RPC unavailable');
  return (await r.json()).result;
}

export function createSwapReader(fetch) {
  const quotes = new Map(), history = new Map();
  async function prices(pair) {
    const r = await fetch('https://api.kraken.com/0/public/OHLC?interval=60&pair=' + pair, {
      signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    if (!r.ok) throw new Error('Quote history unavailable');
    const { result } = await r.json();
    return new Map((result.USDCUSD ?? result.XETHZUSD).map(row => [Number(row[0]) * 1000, Number(row[4])]));
  }
  return async token => {
    const pair = token === 'WETH' ? 'USDCUSD' : 'ETHUSD';
    const now = Date.now(), current = Math.floor(now / hour) * hour;
    const head = Number(await rpc(fetch, 'eth_blockNumber', []));
    if (!Number.isSafeInteger(head) || head < 7200) throw new Error('Invalid Ethereum head');
    if (!(quotes.get(pair)?.until > now)) {
      quotes.set(pair, { until: Math.min(now + 60_000, current + hour), promise: prices(pair) });
    }
    // At most 7,200 twelve-second slots in a day. On refresh re-read at least
    // two epochs to allow for reorgs. Retain up to 30 days in a warm process.
    const previous = history.get(token);
    const since = previous && previous.head >= head - 7000 && previous.head <= head ? previous : undefined;
    // Leave room for missed slots inside the provider's one-day public window.
    const from = since ? since.head - 64 : head - 7100;
    const [rows, rates, older] = await Promise.all([rpc(fetch, 'eth_getLogs', [{
      address: pools[token][0], topics: [swap], fromBlock: '0x' + from.toString(16), toBlock: '0x' + head.toString(16),
    }]), quotes.get(pair).promise, since && since.trades[0].at > now - 718 * hour
      ? earlier(fetch, token, since).catch(() => undefined) : undefined]);
    if (!Array.isArray(rows) || rows.length >= 10000) throw new Error('Incomplete swap logs');
    const trades = new Map((since?.trades ?? []).filter(t => t.block < from && t.at > now - 720 * hour).map(t => [t.id, t]));
    for (const row of rows) {
      const block = Number(row.blockNumber);
      if (!Number.isSafeInteger(block) || block < from || block > head) throw new Error('Invalid block');
      const trade = decodeSwap(row, token, rates);
      if (trade) trades.set(trade.id, { ...trade, block });
    }
    if (!trades.size) throw new Error('No swaps');
    let oldest = since?.oldest ?? from, size = since?.size ?? 3200, backed = since?.backed ?? false;
    if (older?.length >= 1000) size = Math.max(100, Math.floor(size / 2));
    else if (older) {
      try {
        const page = older.flatMap(row => {
          const block = Number(row.blockNumber);
          if (!Number.isSafeInteger(block) || block < oldest - size || block >= oldest) throw new Error('Invalid historical block');
          if (Number(row.timeStamp) * 1000 < current - 719 * hour) return [];
          const trade = decodeSwap({ ...row, blockTimestamp: row.timeStamp }, token, rates);
          return trade ? [{ ...trade, block }] : [];
        });
        for (const trade of page) trades.set(trade.id, trade);
        if (page.length) backed = true;
        oldest -= size;
        if (older.length < 400) size = Math.min(12000, size * 2);
      } catch { /* An invalid historical page must not invalidate the current observations. */ }
    }
    const result = [...trades.values()].sort((a, b) => a.at - b.at);
    history.set(token, { head, oldest, size, backed, trades: result });
    return { trades: result, source: (backed ? 'PublicNode + Blockscout' : 'PublicNode') + ' · Kraken hourly USD' };
  };
}
