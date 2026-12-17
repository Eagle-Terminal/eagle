import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChainRoute } from './research/onChain.mjs';
import { readDepth } from './research/publicChain.mjs';
import { createSwapReader, decodeSwap, pools } from './research/poolSwaps.mjs';
import { createDexTradesRoute, networks } from '../dexTradesRoute.mjs';
import { depthCurve, depthTotals } from '../../src/dashboard/liquidityDepth.ts';

const now = Date.parse('2026-12-17T02:00:00Z');
const hour = 3600_000;
async function request(route, query) {
  let code, data;
  await route({ method: 'GET', headers: {}, url: '/?' + query }, {
    writeHead(status) { code = status; return this; },
    end(body) { data = JSON.parse(body); },
  });
  return { code, data };
}

test('constant product reserves yield incremental depth for all four price ranges and reject v3 TVL', async () => {
  const pair = { chainId: 'ethereum', dexId: 'uniswap', labels: ['v2'], pairAddress: '0xb4e16d0168e52d35cacd2c6185b44281ec28c9dc',
    baseToken: { address: networks.get('WETH')[1] }, quoteToken: { symbol: 'USDC' }, priceUsd: '1000',
    liquidity: { base: 1000, quote: 1000000, usd: 2000000 } };
  const fetch = async () => Response.json({ pairs: [pair] });
  const { book } = await readDepth(fetch, 'WETH', () => now);
  for (const bps of [100, 200, 500, 1000]) {
    const { bid, ask } = depthTotals(depthCurve(book, bps));
    assert.ok(Math.abs((1 + ask / 1e6) ** 2 - (1 + bps / 10000)) < 1e-10);
    assert.ok(Math.abs(1 / (1 + bid / 1e6) ** 2 - (1 - bps / 10000)) < 1e-10);
  }
  pair.labels = ['v3'];
  await assert.rejects(readDepth(fetch, 'WETH', () => now), /Invalid pool/);
});

test('the public transfer reader checks token, log identity, exchange tags, units and tier; duplicate requests share the page', async () => {
  const address = networks.get('WBTC')[1];
  const from = { hash: '0x' + '1'.repeat(40) }, to = { hash: '0x' + '2'.repeat(40),
    metadata: { tags: [{ tagType: 'generic', name: 'Exchange' }] } };
  const event = { type: 'ERC-20', status: 'success', token: { address_hash: address },
    total: { decimals: '8', value: '1000000000' }, timestamp: new Date(now - 30000).toISOString(),
    hash: '0x' + 'a'.repeat(64), token_transfer_index: 1, from, to };
  let calls = 0;
  const route = createChainRoute('', () => now, async url => {
    calls++;
    if (url.includes('/tokens/')) return Response.json({ address_hash: address, exchange_rate: '50000' });
    const params = new URL(url).searchParams;
    assert.equal(params.get('token_contract_address_hashes_to_include'), address);
    assert.equal(Number(params.get('amount_from')), 10);
    return Response.json({ items: [event, event, { ...event, token_transfer_index: 2, to: from, from: to },
      { ...event, token_transfer_index: 3, total: { decimals: '8', value: '999999999' } }] });
  });
  const query = 'token=WBTC&kind=transfers&tier=500K';
  const [a, b] = await Promise.all([request(route, query), request(route, query)]);
  assert.deepEqual(a, b);
  assert.equal(a.code, 200);
  assert.equal(a.data.sample, true);
  assert.deepEqual(a.data.transfers, [{ at: new Date(now - hour).toISOString(), count: 2, toExchange: 500000, fromExchange: 500000, between: 0 }]);
  assert.equal(calls, 2);
  assert.equal((await request(route, 'token=SOL&kind=transfers&tier=500K')).code, 503);
});

test('signed Uniswap v3 swap amounts follow the selected asset on either side, with the correct decimals and exchange rate', () => {
  const encode = amount => BigInt.asUintN(256, amount).toString(16).padStart(64, '0');
  const row = { address: pools.WETH[0], blockTimestamp: '0x' + (now / 1000).toString(16),
    transactionHash: '0x' + '1'.repeat(64), logIndex: '0xa',
    topics: ['0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67'],
    data: '0x' + encode(1000000000n) + encode(-1000000000000000000n) + '0'.repeat(192) };
  const buy = decodeSwap(row, 'WETH', new Map([[now, 0.99]]));
  assert.equal(buy.buy, true);
  assert.equal(buy.price, 990);
  row.address = pools.WBTC[0];
  const sell = decodeSwap(row, 'WBTC', new Map([[now, 2000]]));
  assert.equal(sell.buy, false);
  assert.equal(sell.price, 200);
  assert.throws(() => decodeSwap(row, 'WBTC', new Map()), /valuation/);
});

test('a failed indexer falls back to ERC-20 logs without inventing exchange labels and defaults to the 100K tier', async () => {
  const route = createChainRoute('', () => now, async (url, init) => {
    if (url.includes('blockscout')) return Response.json({}, { status: 503 });
    if (url.includes('dexscreener')) return Response.json({ pairs: [{ chainId: 'arbitrum', dexId: 'uniswap', labels: ['v2'],
      pairAddress: '0x103b03051bf073c44decfaf8dfd12275254ab97e', baseToken: { address: networks.get('ARB')[1] },
      quoteToken: { symbol: 'WETH' }, priceUsd: '1', liquidity: { base: 10000, quote: 5, usd: 20000 } }] });
    const { method, params } = JSON.parse(init.body);
    if (method === 'eth_blockNumber') return Response.json({ result: '0x20000' });
    if (method === 'eth_getBlockByNumber') return Response.json({ result: { timestamp: now / 1000 - 20 } });
    const row = { address: params[0].address, topics: [...params[0].topics, '0x' + '1'.repeat(64), '0x' + '2'.repeat(64)],
      blockNumber: '0x1ffff', blockTimestamp: '0x0', transactionHash: '0x' + '3'.repeat(64), logIndex: '0x1',
      data: '0x' + (100000n * 10n ** 18n).toString(16).padStart(64, '0') };
    return Response.json({ result: [row, row, { ...row, removed: true }] });
  });
  const result = await request(route, 'token=ARB&kind=transfers');
  assert.equal(result.code, 200);
  assert.equal(result.data.tier, '100K');
  assert.deepEqual(result.data.transfers, [{ at: new Date(now - hour).toISOString(), count: 1, toExchange: 0, fromExchange: 0, between: 100000 }]);
});

test('GeckoTerminal remains available on RPC denial, and pool OHLCV deduplicates overlaps and excludes the open hour', async () => {
  const end = Math.floor(Date.now() / hour) * 3600;
  let pages = 0;
  const route = createDexTradesRoute(async url => {
    if (url.includes('publicnode')) return Response.json({ error: 'unavailable' }, { status: 403 });
    if (url.endsWith('/trades')) return Response.json({ data: [{ id: 'a', attributes: {
      block_timestamp: new Date(now).toISOString(), from_token_address: networks.get('WETH')[1], volume_in_usd: '200000',
    } }] });
    const offset = url.includes('before_timestamp') ? 999 : 0;
    pages++;
    return Response.json({ data: { attributes: { ohlcv_list: Array.from({ length: 1000 }, (_, i) =>
      [end - (offset + i) * 3600, 1, 1, 1, 1, 1]) } } });
  });
  const trades = await request(route, 'token=WETH');
  assert.equal(trades.data.large['100K'][0].sell, 200000);
  const short = await request(route, 'token=WETH&kind=volume&history=short');
  assert.equal(short.data.volume.length, 999);
  assert.equal(pages, 1);
  const volume = await request(route, 'token=WETH&kind=volume');
  assert.equal(pages, 2);
  assert.equal(volume.data.volume.length, 1998);
  assert.equal(Date.parse(volume.data.end), end * 1000 - hour);
});

test('refresh re-reads the tip, keeps distinct swaps and ignores truncated historical pages', async () => {
  const end = Math.floor(Date.now() / hour) * 3600;
  const row = { address: pools.WETH[0], blockTimestamp: end - 300, blockNumber: 19999,
    transactionHash: '0x' + '1'.repeat(64), logIndex: '0x1',
    topics: ['0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67'],
    data: '0x' + '1'.padStart(64, '0') + 'f'.repeat(64) + '0'.repeat(192) };
  let pages = 0;
  const read = createSwapReader(async (url, init) => {
    if (url.includes('blockscout')) {
      pages++;
      const blockNumber = Number(new URL(url).searchParams.get('toBlock'));
      const old = { ...row, timeStamp: end - 24 * 3600, blockNumber, logIndex: '0x2' };
      return Response.json({ result: pages === 1 ? Array(1000).fill(old) : [old] });
    }
    if (url.includes('kraken')) return Response.json({ result: { USDCUSD: [[end - 3600, 0, 0, 0, 1], [end - 86400, 0, 0, 0, 1]] } });
    const { method } = JSON.parse(init.body);
    return Response.json({ result: method === 'eth_blockNumber' ? 20000 : [row, row] });
  });
  assert.equal((await read('WETH')).trades.length, 1);
  assert.equal((await read('WETH')).trades.length, 1);
  const full = await read('WETH');
  assert.equal(full.trades.length, 2);
  assert.match(full.source, /Blockscout/);
});
