import { networks } from '../../dexTradesRoute.mjs';
import { rpc } from './poolSwaps.mjs';
import { WHALE_TIERS } from '../../../src/dashboard/whaleFlow.ts';

// Only known constant-product pools. Applying this model to e.g. the largest
// Uniswap v3 pool's TVL would invent liquidity outside its active ticks.
const pairs = {
  WETH: '0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc',
  WBTC: '0xbb2b8038a1640196fbe3e38816f3e67cba72d940',
  LINK: '0xa2107fa5b38d9bbd2c461d6edf11b11a50f6b974',
  UNI: '0xd3d2e2692501a5c9ca623199d38826e513033a17',
  AAVE: '0xdfc14d2af169b0d36c4eff567ada9b2e0cae044f',
  ARB: '0x103b03051bf073c44decfaf8dfd12275254ab97e',
  PEPE: '0xa43fe16908251ee70ef74718545e4fe6c5ccec9f',
  SOL: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
};

async function get(fetch, url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8500), redirect: 'error', headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Public chain HTTP ' + res.status);
  return res.json();
}

export async function readDepth(fetch, token, now) {
  const [network, address] = networks.get(token);
  const chain = network === 'eth' ? 'ethereum' : network;
  const sol = network === 'solana';
  const same = (a, b) => typeof a === 'string' && (sol ? a === b : a.toLowerCase() === b.toLowerCase());
  const data = await get(fetch, 'https://api.dexscreener.com/latest/dex/pairs/' + chain + '/' + pairs[token]);
  const pair = data.pairs?.find(p => p.chainId === chain && same(p.pairAddress, pairs[token]) && same(p.baseToken?.address, address)
    && (sol ? p.dexId === 'raydium' : p.dexId === 'uniswap' && p.labels?.includes('v2')));
  const price = Number(pair?.priceUsd);
  const reserve = pair?.liquidity?.base * price;
  if (!(price > 0) || !(reserve > 0) || !Number.isFinite(reserve) || !(pair.liquidity.quote > 0) ||
      !(pair.liquidity.usd > 0) || Math.abs(2 * reserve / pair.liquidity.usd - 1) > 0.02) throw new Error('Invalid pool reserves');

  // x*y=k. At a marginal price P*(1+d), quote reserves are y*sqrt(1+d).
  // At P*(1-d), base reserves are x/sqrt(1-d). Value inputs at the mid,
  // before fees. The renderer sums *increments*, not cumulative depth.
  let prevBid = 0, prevAsk = 0;
  const steps = Array.from({ length: 200 }, (_, index) => {
    const bps = 5 * (index + 1), d = bps / 10000;
    const bid = reserve * (1 / Math.sqrt(1 - d) - 1), ask = reserve * (Math.sqrt(1 + d) - 1);
    const step = { bps, bid: bid - prevBid, ask: ask - prevAsk };
    prevBid = bid;
    prevAsk = ask;
    return step;
  });
  return { kind: 'depth', token, network, pool: (sol ? 'Raydium ' : 'Uniswap v2 ') + token + '/' + pair.quoteToken.symbol,
    source: 'DEX Screener · estimated before fees', book: { token, at: new Date(now()).toISOString(), price, steps } };
}

function isExchange(address) {
  return address.metadata?.tags?.some(tag => tag.tagType === 'generic' && /^(exchange|centralized exchange|cex)$/i.test(tag.name)) ?? false;
}

async function taggedTransfers(fetch, token, threshold) {
  const [network, address] = networks.get(token);
  const api = 'https://' + network + '.blockscout.com/api/v2/';
  const info = await get(fetch, api + 'tokens/' + address);
  const price = Number(info.exchange_rate);
  if (info.address_hash?.toLowerCase() !== address || !Number.isFinite(price) || price <= 0) throw new Error('Missing token rate');
  const query = new URLSearchParams({ transaction_types: 'ERC-20', token_contract_address_hashes_to_include: address,
    amount_from: (threshold / price).toFixed(12) });
  const { items } = await get(fetch, api + 'advanced-filters?' + query);
  if (!Array.isArray(items)) throw new Error('Invalid transfer page');
  const events = [];
  for (const row of items) {
    if (row.type !== 'ERC-20' || row.status !== 'success' || row.token?.address_hash?.toLowerCase() !== address ||
        !/^0x[0-9a-f]{64}$/i.test(row.hash) || !Number.isInteger(row.token_transfer_index) ||
        !/^\d+$/.test(row.total?.value) || !/^\d{1,2}$/.test(row.total?.decimals)) throw new Error('Invalid ERC-20 transfer');
    const from = row.from.hash.toLowerCase(), to = row.to.hash.toLowerCase();
    if (from === to || /^0x0{40}$/.test(from) || /^0x0{40}$/.test(to)) continue;
    const sent = isExchange(row.from), received = isExchange(row.to);
    const usd = Number(row.total.value + 'e-' + row.total.decimals) * price;
    events.push({ id: row.hash + ':' + row.token_transfer_index, at: row.timestamp, usd,
      direction: sent === received ? 'between' : received ? 'toExchange' : 'fromExchange' });
  }
  return { kind: 'transfers', token, network, events, source: 'Blockscout · recent sample · spot USD' };
}

// The explorer sometimes times out or declines the network. A bounded
// ERC-20 Transfer log scan has no exchange labels, so report only total moved.
async function transferLogs(fetch, token, threshold) {
  const [network, address] = networks.get(token);
  const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const count = network === 'arbitrum' ? 10000 : token === 'WETH' ? 128 : 1200;
  const [head, { book }] = await Promise.all([rpc(fetch, 'eth_blockNumber', [], network), readDepth(fetch, token, Date.now)]);
  if (!/^0x[0-9a-f]+$/i.test(head)) throw new Error('Invalid chain head');
  const fromBlock = '0x' + (Number(head) - count + 1).toString(16);
  const logs = await rpc(fetch, 'eth_getLogs', [{ address, fromBlock, toBlock: head, topics: [topic] }], network);
  if (!Array.isArray(logs) || logs.length >= 10000) throw new Error('Incomplete transfer logs');
  const moves = [];
  for (const log of logs) {
    const [signature, from, to] = log.topics;
    if (log.removed || from === to || /^0x0{64}$/.test(from) || /^0x0{64}$/.test(to)) continue;
    if (signature !== topic || log.address !== address || ![from, to, log.data].every(v => /^0x[0-9a-f]{64}$/i.test(v)) ||
        !/^0x[0-9a-f]{64}$/i.test(log.transactionHash) || !/^0x[0-9a-f]+$/i.test(log.logIndex)) throw new Error('Invalid ERC-20 log');
    // Scale the exact integer before converting to Number. Rounding wei
    // first can put an exact $100K transfer just below the tier threshold.
    const usd = Number(BigInt(log.data).toString() + (token === 'WBTC' ? 'e-8' : 'e-18')) * book.price;
    if (usd >= threshold) moves.push({ log, usd });
  }
  const times = new Map();
  const events = await Promise.all(moves.map(async ({ log, usd }) => {
    let timestamp = Number(log.blockTimestamp);
    if (!timestamp) {
      if (!times.has(log.blockNumber)) {
        if (times.size >= 8) throw new Error('Too many missing timestamps');
        times.set(log.blockNumber, rpc(fetch, 'eth_getBlockByNumber', [log.blockNumber, false], network));
      }
      timestamp = Number((await times.get(log.blockNumber)).timestamp);
    }
    if (!(timestamp > 0)) throw new Error('Missing block timestamp');
    return { id: log.transactionHash + ':' + log.logIndex, at: new Date(timestamp * 1000).toISOString(), usd, direction: 'between' };
  }));
  const source = (network === 'arbitrum' ? 'Arbitrum' : 'PublicNode') + ' · ' + count + ' blocks · DEX Screener spot USD';
  return { kind: 'transfers', token, network, events, source };
}

export async function readTransfers(fetch, token, tier) {
  const threshold = WHALE_TIERS.find(t => t.id === tier).over;
  const deadline = AbortSignal.timeout(22_000);
  const bounded = (url, options) => fetch(url, { ...options, signal: AbortSignal.any([options.signal, deadline]) });
  try { return await taggedTransfers(bounded, token, threshold); }
  catch { return transferLogs(bounded, token, threshold); }
}
