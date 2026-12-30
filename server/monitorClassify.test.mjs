import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createAssetNamesRoute } from './assetNamesRoute.mjs';
import { createCotRoute } from './cotRoute.mjs';
import { createDexTradesRoute } from './dexTradesRoute.mjs';
import { createFmpResearchRoute } from './fmpResearchRoute.mjs';
import { createHistoryPilot } from './historyPilot.mjs';
import { createHistoryProxy } from './historyProxy.mjs';
import { historyLiveResponse, historyResponse } from './historyRoute.mjs';
import { createMarketCloseRoute } from './marketCloseRoute.mjs';
import { createMetricInputsRoute } from './metricInputsRoute.mjs';
import { classifyResponse } from './monitorClassify.mjs';
import { createNewsRoute } from './newsRoute.mjs';
import { createResearchRoute } from './researchRoute.mjs';

const MINUTE = 60_000, DAY = 1440 * MINUTE;
const NOW = Date.parse('2026-12-10T17:00:00Z'); // Thursday, 12:00 in New York.
const utc = date => Date.parse(date + 'T00:00:00Z');
const bar = (time, extra) => ({ time, open: 10, high: 11, low: 9, close: 10.5, volume: 100, ...extra });
const unknown = source => ({ source, state: 'unknown', origin: 'unknown' });
const classify = (url, status, data, headers = {}, now = NOW) => classifyResponse(url, status, data, headers, now);

/** The answer of a real route, as a browser reads it. */
async function answer(route, url) {
  const headers = {};
  const keep = sent => { for (const [name, value] of Object.entries(sent ?? {})) headers[name.toLowerCase()] = String(value); };
  let status, body;
  await route({ method: 'GET', url, headers: {} }, {
    setHeader(name, value) { keep({ [name]: value }); },
    writeHead(code, sent) { status = code; keep(sent); return this; },
    end(text) { body = text; },
  });
  return [url, status, JSON.parse(body), headers];
}
const read = async (route, url, now = NOW) => classifyResponse(...await answer(route, url), now);
const down = async () => new Response(null, { status: 503 });
const clock = t => t.mock.timers.enable({ apis: ['Date'], now: NOW });

/** Alpaca's bars API with one bar per symbol at `times[timeframe]`. */
function alpaca(times, state = {}) {
  return async url => {
    if (state.fail) return new Response(null, { status: state.fail });
    const params = new URL(url).searchParams;
    const bars = {};
    for (const symbol of params.get('symbols').split(',')) {
      if (state.without?.includes(symbol)) continue;
      const t = typeof times === 'function' ? times(symbol, params.get('timeframe')) : times;
      bars[symbol] = [{ t, o: 10, h: 11, l: 9, c: 10.5, v: 100 }];
    }
    return Response.json({ bars, next_page_token: null });
  };
}
async function history(pilot, url, respond = historyResponse) {
  const { status, body, headers } = await respond(pilot, new URL(url, 'http://localhost').searchParams);
  return classify(url, status, JSON.parse(body), Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])));
}

test('chart history: a load, a cache hit and an older copy served during a failure', async () => {
  const state = {};
  let now = NOW;
  const pilot = createHistoryPilot({ headers: {}, now: () => now, fetch: (...args) => alpaca(`${new Date(now - DAY).toISOString().slice(0, 10)}T05:00:00Z`, state)(...args) });
  const url = '/api/chart-history?symbol=NVDA&interval=1D';
  const dataAt = utc('2026-12-09');
  assert.deepEqual(await history(pilot, url), [{ source: 'stocks', state: 'ok', origin: 'upstream', dataAt }]);
  assert.deepEqual(await history(pilot, url), [{ source: 'stocks', state: 'ok', origin: 'cache', dataAt }]);
  now += DAY;
  state.fail = 429;
  assert.deepEqual(await history(pilot, url), [{ source: 'stocks', state: 'stale', origin: 'cache', dataAt }]);
  assert.deepEqual(await history(pilot, '/api/chart-history?symbol=AAPL&interval=1D'), [{ source: 'stocks', state: 'error', origin: 'upstream' }]);
  pilot.close();
});

test('chart history: stock minutes are read on the New York clock and crypto in UTC', () => {
  const read = (symbol, date, utcTime) => classify(`/api/chart-history?symbol=${encodeURIComponent(symbol)}&interval=1m`, 200,
    { symbol, interval: '1m', session: date, complete: true, bars: [bar(Date.parse(`${date}T19:59:00Z`) / 1000)] }, {}, Date.parse(utcTime) + DAY)[0];
  assert.equal(read('NVDA', '2026-12-09', '2026-12-10T00:59:00Z').dataAt, Date.parse('2026-12-10T00:59:00Z'));
  assert.equal(read('NVDA', '2026-07-08', '2026-07-08T23:59:00Z').dataAt, Date.parse('2026-07-08T23:59:00Z'));
  assert.deepEqual(read('BTC/USD', '2026-12-09', '2026-12-09T19:59:00Z'),
    { source: 'crypto', state: 'ok', origin: 'unknown', dataAt: Date.parse('2026-12-09T19:59:00Z') });
});

test('chart history: ranges answered by SQLite are cache, and old dates the user asked for are not a delay', () => {
  const url = '/api/chart-history?symbol=NVDA&interval=1D&before=1546300800&bars=2';
  const data = { symbol: 'NVDA', interval: '1D', session: '2026-12-09', bars: [bar(utc('2018-12-28') / 1000), bar(utc('2018-12-31') / 1000)] };
  const range = pages => ({ 'x-eagle-history-cache': 'range', 'x-eagle-alpaca-pages': pages, 'x-eagle-history-complete': 'true' });
  assert.deepEqual(classify(url, 200, data, range('1')), [{ source: 'stocks', state: 'ok', origin: 'upstream' }]);
  assert.deepEqual(classify(url, 200, data, range('0')), [{ source: 'stocks', state: 'ok', origin: 'cache' }]);
  assert.deepEqual(classify(url + '&source=stored', 200, { ...data, stored: true }, { 'x-eagle-history-cache': 'stored' }), [{ source: 'stocks', state: 'ok', origin: 'cache' }]);
  assert.deepEqual(classify(url, 200, { ...data, bars: [] }, range('1')), [{ source: 'stocks', state: 'unknown', origin: 'upstream' }]);
  const recent = classify('/api/chart-history?symbol=NVDA&interval=1D&before=4102444799&bars=1', 200, { ...data, bars: [bar(utc('2026-12-09') / 1000)] }, range('1'));
  assert.equal(recent[0].dataAt, utc('2026-12-09'));
});

test('chart history: incomplete, malformed and failed answers', () => {
  const url = '/api/chart-history?symbol=NVDA&interval=1D';
  const data = { symbol: 'NVDA', interval: '1D', session: '2026-12-09', complete: true, bars: [bar(utc('2026-12-09') / 1000)] };
  assert.equal(classify(url, 200, { ...data, complete: false })[0].state, 'partial');
  for (const bad of [{}, null, [], 'text', { ...data, bars: [] }, { ...data, bars: {} }, { ...data, symbol: 'AAPL' }, { ...data, interval: '1m' },
    { ...data, bars: [null] }, { ...data, bars: [bar(utc('2026-12-09') / 1000, { close: null })] }, { ...data, bars: [data.bars[0], data.bars[0]] },
    { ...data, bars: [bar(utc('2027-12-09') / 1000)] }]) {
    assert.deepEqual(classify(url, 200, bad), [unknown('stocks')], JSON.stringify(bad));
  }
  for (const reason of ['alpaca-http-429', 'alpaca-http-500', 'timeout', 'invalid-response']) {
    assert.deepEqual(classify(url, 502, { reason }), [{ source: 'stocks', state: 'error', origin: 'upstream' }]);
  }
  // These may be Eagle's own service, queue or limits.
  for (const reason of [undefined, 'unavailable', 'page-limit', 'adjustment']) assert.deepEqual(classify(url, 502, { reason }), [unknown('stocks')]);
  assert.deepEqual(classify(url, 503, { error: 'Chart history unavailable' }), [unknown('stocks')]);
  assert.deepEqual(classify(url, 404, { reason: 'no-bars' }), [unknown('stocks')]);
});

test('mixed quote batches are judged by market', async () => {
  const url = '/api/chart-history?symbols=AAPL,BTC/USD,MSFT&interval=1D&fields=price';
  const state = { without: ['MSFT'] };
  const times = symbol => symbol === 'BTC/USD' ? '2026-12-09T00:00:00Z' : '2026-12-09T05:00:00Z';
  const pilot = createHistoryPilot({ headers: {}, now: () => NOW, fetch: alpaca(times, state) });
  const dataAt = utc('2026-12-09');
  assert.deepEqual(await history(pilot, url), [
    { source: 'stocks', state: 'partial', origin: 'unknown', dataAt }, { source: 'crypto', state: 'ok', origin: 'unknown', dataAt }]);
  const failed = createHistoryPilot({ headers: {}, now: () => NOW, fetch: alpaca(times, { fail: 429 }) });
  // The reason is the first symbol's (AAPL), so it says nothing certain about crypto.
  assert.deepEqual(await history(failed, url), [{ source: 'stocks', state: 'error', origin: 'upstream' }, unknown('crypto')]);
  const row = { symbol: 'AAPL', asOf: '2026-12-09', values: { price: 1 } };
  assert.deepEqual(classify(url, 200, { rows: [row] }).map(item => item.state), ['partial', 'unknown']);
  assert.deepEqual(classify(url, 200, { rows: [row, row, row] }).map(item => item.state), ['partial', 'unknown']);
  for (const rows of [undefined, {}, [], [null], [{ ...row, values: { price: null } }], [{ ...row, asOf: 'today' }], [{ ...row, symbol: 'TSLA' }]]) {
    assert.deepEqual(classify(url, 200, { rows }), [unknown('stocks'), unknown('crypto')]);
  }
  pilot.close();
  failed.close();
});

test('live minutes: loaded, failed and closed sessions from the service', async () => {
  const url = '/api/chart-live?symbols=AAPL,BTC/USD';
  const state = {};
  const pilot = createHistoryPilot({ headers: {}, now: () => NOW, liveIntervalMs: 0, fetch: alpaca('2026-12-10T16:30:00Z', state) });
  const dataAt = Date.parse('2026-12-10T16:30:00Z');
  assert.deepEqual(await history(pilot, url, historyLiveResponse), [
    { source: 'stocks', state: 'ok', origin: 'unknown', dataAt }, { source: 'crypto', state: 'ok', origin: 'unknown', dataAt }]);
  state.fail = 500;
  assert.equal((await history(pilot, '/api/chart-live?symbols=AAPL,MSFT', historyLiveResponse))[0].state, 'partial');
  assert.deepEqual(await history(pilot, '/api/chart-live?symbols=MSFT', historyLiveResponse), [{ source: 'stocks', state: 'error', origin: 'upstream' }]);
  assert.deepEqual(classify(url, 200, { session: null, symbols: {} }), [{ source: 'crypto', state: 'error', origin: 'upstream' }]);
  assert.deepEqual(classify(url, 502, { error: 'Chart history unavailable' }), [unknown('stocks'), unknown('crypto')]);
  assert.deepEqual(classify(url, 200, {}), [unknown('stocks'), unknown('crypto')]);
  pilot.close();
});

test('live minutes: a refresh that stopped advancing is stale', () => {
  const live = (symbol, through, more) => classify('/api/chart-live?symbols=' + symbol, 200, { session: '2026-12-10',
    symbols: { [symbol]: { session: '2026-12-10', bars: [bar(through - 60)], provisional: null, through, ...more } } })[0];
  const newYork = clock => Date.parse(`2026-12-10T${clock}:00Z`) / 1000;
  assert.equal(live('AAPL', newYork('11:44')).state, 'ok');
  assert.equal(live('AAPL', newYork('11:20')).state, 'stale');
  assert.equal(live('BTC/USD', newYork('16:59')).state, 'ok');
  assert.equal(live('BTC/USD', newYork('16:40')).state, 'stale');
  // Nothing newer than `after`: the daily bar so far still proves the data, without dating it.
  assert.deepEqual(live('AAPL', newYork('11:44'), { bars: [], provisional: bar(1) }), { source: 'stocks', state: 'ok', origin: 'unknown' });
  assert.equal(live('AAPL', newYork('11:44'), { bars: [] }).state, 'unknown');
});

test('a live refresh failure cannot be hidden by retained bars, an empty entry or another market',()=>{
  const session='2026-12-10', through=NOW/1000-60;
  const btc='BTC/USD', eth='ETH/USD', entry={session,through,bars:[bar(through-60)]};
  const live=(symbols,failedSymbols=[],names=Object.keys(symbols))=>classify(
    '/api/chart-live?symbols='+names.join(','),200,{session,symbols,failedSymbols}).map(x=>x.state);
  assert.deepEqual(live({[btc]:entry},[btc]),['stale']);
  assert.deepEqual(live({[btc]:entry,[eth]:entry},[eth]),['partial']);
  assert.deepEqual(live({[btc]:entry,AAPL:{...entry,through:through-18000,bars:[bar(through-18060)]}},[btc]),['stale','ok']);
  assert.deepEqual(live({[btc]:entry,[eth]:{...entry,bars:[]}}),['partial']);
  assert.deepEqual(live({[btc]:{...entry,bars:[]}},[btc]),['error']);
  assert.deepEqual(live({[btc]:entry},'bad'),['unknown']);
  assert.deepEqual(live({[btc]:{...entry,through:through+86400}}),['unknown']);
  assert.deepEqual(live({[btc]:entry},[eth]),['ok']);
  assert.deepEqual(live({[btc]:{...entry,bars:[],provisional:bar(1)}},[btc]),['stale']);
  assert.deepEqual(live({[btc]:{...entry,bars:[bar(through-3600)]}}),['ok'],'a quiet interval is not a request failure');
});

test('empty quote rows and missing requested fields count against coverage',()=>{
  const quote=(symbol,values)=>({symbol,values,asOf:'2026-12-09'});
  const read=(other)=>classify('/api/chart-history?symbols=AAPL,MSFT&fields=price,volume',200,
    {rows:[quote('AAPL',{price:10,volume:0}),quote('MSFT',other)]})[0].state;
  assert.equal(read({price:11,volume:0}),'ok');
  const stages=classify('/api/chart-history?symbols=AAPL&fields=stageAnalysis',200,
    {rows:[quote('AAPL',{stageAnalysis:'Stage 2'})]});
  assert.equal(stages[0].state,'ok');
  for (const other of [{price:null},{price:12},{price:11,volume:null},{price:'bad'},{}]) assert.equal(read(other),'partial');
});

test('metric inputs attribute only what a single provider writes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'eagle-monitor-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const route = createMetricInputsRoute(directory);
  const read1 = async data => {
    await writeFile(join(directory, 'AAPL.json'), JSON.stringify({ symbol: 'AAPL', ...data }));
    return read(route, '/api/metric-inputs?symbol=AAPL');
  };
  const nothing = [unknown('fmp'), unknown('short'), unknown('sec')];
  assert.deepEqual(await read(route, '/api/metric-inputs?symbol=MSFT'), nothing); // No snapshot: 200 {}.
  const statement = { date: '2026-09-30', published: '2026-10-30', revenue: 5, longTermDebt: 2 };
  assert.deepEqual(await read1({ quarter: [statement], annual: [statement], profile: { name: 'Apple', cik: '0000320193' }, guidance: [{ date: '2026-12-01', eps: 1 }],
    earnings: [], dividends: [], shortInterest: [], supplied: { 'LAB-3': 1 } }), nothing);
  assert.deepEqual(await read1({ quarter: [{ ...statement, totalDebt: 3 }], dividends: [{ date: '2027-02-01', amount: 1 }],
    shortInterest: [{ date: '2026-11-13', sharesShort: 9 }, { date: '2026-10-30', sharesShort: 8 }] }), [
    { source: 'fmp', state: 'ok', origin: 'cache', dataAt: utc('2026-09-30') },
    { source: 'short', state: 'ok', origin: 'cache', dataAt: utc('2026-11-13') }, unknown('sec')]);
  // An estimate's date is a forecast and its publication the day of the request: neither dates the data.
  assert.deepEqual((await read1({ estimates: [{ date: '2027-03-31', published: '2026-12-10', eps: 2 }] }))[0], { source: 'fmp', state: 'ok', origin: 'cache' });
  assert.equal((await read1({ shortInterest: [{ date: '2026-08-14', sharesShort: 9 }] }))[1].state, 'stale');
  assert.deepEqual(classify('/api/metric-inputs?symbol=AAPL', 502, { error: 'Snapshot unavailable' }), nothing);
  assert.deepEqual(classify('/api/metric-inputs?universe=1', 200, { AAPL: { sector: 'Technology' } }), []);
  assert.deepEqual(classify('/api/metric-inputs?symbol=BTCUSD', 200, {}), []);
});

test('macro headlines report each central bank on its own', async t => {
  clock(t);
  const url = '/api/research?feed=macro';
  const rss = address => new Response(`<rss><item><title>Notice</title><link>${new URL('/a', address)}</link><pubDate>Wed, 9 Dec 2026 19:00:00 GMT</pubDate></item></rss>`);
  const failing = new Set();
  const route = createResearchRoute(async address => [...failing].some(host => address.includes(host)) ? down() : rss(address));
  const dataAt = Date.parse('2026-12-09T19:00:00Z');
  const both = (state, origin) => ['fed', 'ecb'].map(source => ({ source, state, origin, dataAt }));
  assert.deepEqual(await read(route, url), both('ok', 'unknown'));
  t.mock.timers.tick(6 * MINUTE);
  failing.add('ecb').add('federalreserve');
  assert.deepEqual(await read(route, url), both('stale', 'cache'));
  failing.delete('federalreserve');
  assert.deepEqual(await read(route, url), [{ source: 'fed', state: 'ok', origin: 'unknown', dataAt }, { source: 'ecb', state: 'error', origin: 'upstream' }]);
  assert.deepEqual(await read(createResearchRoute(down), url), ['fed', 'ecb'].map(source => ({ source, state: 'error', origin: 'upstream' })));
  assert.deepEqual(classify(url, 200, {}), [unknown('fed'), unknown('ecb')]);
});

test('BEA, AAII and Fear & Greed', async t => {
  clock(t);
  const bea = createResearchRoute(async () => Response.json({ GDP: { release_dates: ['2027-01-28T08:30:00-05:00'] } }));
  assert.deepEqual(await read(bea, '/api/research?feed=bea'), [{ source: 'bea', state: 'ok', origin: 'unknown' }]);
  assert.deepEqual(await read(createResearchRoute(down), '/api/research?feed=bea'), [{ source: 'bea', state: 'error', origin: 'upstream' }]);
  const fear = createResearchRoute(async () => Response.json({ dates: ['2026-12-08', '2026-12-09'], values: [30, 28] }));
  assert.deepEqual(await read(fear, '/api/research?feed=fear-greed'), [{ source: 'fear', state: 'ok', origin: 'unknown', dataAt: utc('2026-12-09') }]);
  // A refused source is answered with the snapshot shipped with Eagle.
  for (const [feed, source] of [['aaii', 'aaii'], ['fear-greed', 'fear']]) {
    const [found] = await read(createResearchRoute(down), '/api/research?feed=' + feed, Date.parse('2027-01-10Z'));
    assert.deepEqual([found.source, found.state, found.origin, Number.isFinite(found.dataAt)], [source, 'stale', 'cache', true]);
  }
  const survey = date => classify('/api/research?feed=aaii', 200, { series: [{ date, bullish: 30, neutral: 30, bearish: 40 }] })[0].state;
  assert.equal(survey('2026-12-02'), 'ok');
  assert.equal(survey('2026-10-07'), 'stale');
  assert.deepEqual(classify('/api/research?feed=aaii', 200, { series: [{ date: '2026-12-02' }] }), [unknown('aaii')]);
});

test('FMP calendars and ratings', async t => {
  clock(t);
  const state = {};
  const route = createFmpResearchRoute({ key: 'dummy-key', fetch: async url => state.fail ? new Response(null, { status: state.fail })
    : Response.json(new URL(url).pathname.includes('grades') ? [{ symbol: 'AAPL', publishedDate: '2026-12-09T15:00:00Z', action: 'upgrade', gradingCompany: 'Firm' }]
      : new URL(url).pathname.includes('earnings') ? [{ symbol: 'AAPL', date: '2027-01-05' }] : []) });
  const url = '/api/fmp-research?feed=';
  assert.deepEqual(await read(route, url + 'earnings'), [{ source: 'fmpEarnings', state: 'ok', origin: 'unknown' }]);
  assert.deepEqual(await read(route, url + 'ratings'), [{ source: 'fmpRatings', state: 'ok', origin: 'unknown', dataAt: utc('2026-12-09') }]);
  assert.deepEqual(await read(route, url + 'economic'), [unknown('fmpEconomic')]); // An empty calendar proves nothing.
  t.mock.timers.tick(3 * 60 * MINUTE);
  state.fail = 402;
  assert.deepEqual(await read(route, url + 'ratings'), [{source:'fmpRatings',state:'stale',origin:'cache', dataAt:utc('2026-12-09')}]);
  assert.deepEqual(await read(createFmpResearchRoute({ key:'test', fetch:async()=>new Response(null,{status:402}) }), url + 'economic'),
    [{source:'fmpEconomic',state:'error',origin:'upstream',code:402}]);
  assert.deepEqual(await read(route, url + 'earnings'), [{ source: 'fmpEarnings', state: 'stale', origin: 'cache' }]);
  assert.deepEqual(await read(createFmpResearchRoute({ key: 'dummy-key', fetch: down }), url + 'earnings'), [{ source: 'fmpEarnings', state: 'error', origin: 'upstream' }]);
  assert.deepEqual(await read(createFmpResearchRoute({ key: '' }), url + 'earnings'), [unknown('fmpEarnings')]);
  assert.deepEqual(classify(url + 'other', 502, {}), []);
});

test('market close', async t => {
  clock(t);
  const state = {};
  let now = new Date(NOW);
  const route = createMarketCloseRoute({ key: 'dummy-key', now: () => now, fetch: async () => state.fail ? down()
    : Response.json({ results: [{ T: 'AAPL', o: 10, h: 11, l: 9, c: 10, v: 5 }] }) });
  const dataAt = utc('2026-12-09');
  assert.deepEqual(await read(route, '/api/market-close'), [{ source: 'close', state: 'ok', origin: 'unknown', dataAt }]);
  now = new Date(NOW + DAY);
  state.fail = true;
  assert.deepEqual(await read(route, '/api/market-close'), [{ source: 'close', state: 'stale', origin: 'cache', dataAt }]);
  // The remote service answers the same text when it cannot be reached.
  assert.deepEqual(await read(createMarketCloseRoute({ key: 'dummy-key', fetch: down }), '/api/market-close'), [unknown('close')]);
  assert.deepEqual(classify('/api/market-close', 200, { source: 'Massive', date: '2026-12-09', bars: {} }), [unknown('close')]);
});

test('company news and asset names', async t => {
  clock(t);
  const state = {};
  const article = { id: 1, headline: 'Title', created_at: '2026-12-10T16:00:00Z', symbols: ['AAPL'] };
  const credentials = { key: 'dummy-key', secret: 'dummy-secret' };
  const news = createNewsRoute({ ...credentials, fetch: async () => state.fail ? down() : Response.json({ news: state.empty ? [] : [article] }) });
  const dataAt = Date.parse(article.created_at);
  assert.deepEqual(await read(news, '/api/news'), [{ source: 'news', state: 'ok', origin: 'unknown', dataAt }]);
  state.empty = true;
  assert.deepEqual(await read(news, '/api/news?symbols=MSFT'), [unknown('news')]);
  t.mock.timers.tick(3 * MINUTE);
  state.fail = true;
  assert.deepEqual(await read(news, '/api/news'), [{ source: 'news', state: 'stale', origin: 'cache', dataAt }]);
  assert.deepEqual(await read(news, '/api/news?symbols=NVDA'), [{ source: 'news', state: 'error', origin: 'upstream' }]);
  assert.deepEqual(await read(createNewsRoute({ key: '', secret: '' }), '/api/news'), [unknown('news')]);

  const names = fetch => createAssetNamesRoute({ ...credentials, fetch });
  assert.deepEqual(await read(names(async () => Response.json([{ symbol: 'AAPL', name: 'Apple Inc.' }])), '/api/asset-names'), [{ source: 'assets', state: 'ok', origin: 'unknown' }]);
  assert.deepEqual(await read(names(down), '/api/asset-names'), [unknown('assets')]);
  assert.deepEqual(classify('/api/asset-names', 200, { error: 'text' }), [unknown('assets')]);
  assert.deepEqual(classify('/api/asset-names', 200, { AAPL: 'Apple Inc.' }, { age: '30' }), [{ source: 'assets', state: 'ok', origin: 'cache' }]);
});

test('COT reports', async t => {
  clock(t);
  const positions = Object.fromEntries(['comm', 'noncomm', 'nonrept'].flatMap(name => [[name + '_positions_long_all', '1'], [name + '_positions_short_all', '2']]));
  const row = { cftc_contract_market_code: '088691', market_and_exchange_names: 'GOLD', report_date_as_yyyy_mm_dd: '2026-12-01T00:00:00.000', ...positions };
  const route = createCotRoute(async () => Response.json([row]));
  assert.deepEqual(await read(route, '/api/cot'), [{ source: 'cot', state: 'ok', origin: 'unknown' }]);
  assert.deepEqual(await read(route, '/api/cot?market=088691'), [{ source: 'cot', state: 'ok', origin: 'unknown', dataAt: utc('2026-12-01') }]);
  // The route serves its last copy without saying so: only the report's age shows it.
  assert.equal((await read(route, '/api/cot?market=088691', NOW + 30 * DAY))[0].state, 'stale');
  assert.deepEqual(await read(route, '/api/cot?market=000000'), []);
  assert.deepEqual(await read(createCotRoute(down), '/api/cot'), [{ source: 'cot', state: 'error', origin: 'unknown' }]);
  assert.deepEqual(classify('/api/cot', 200, {}), [unknown('cot')]);
});

test('DEX trades and volume', async t => {
  clock(t);
  const token = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const state = {};
  const route = createDexTradesRoute(async url => {
    if (state.fail) return down();
    if (url.endsWith('/pools')) return Response.json({ data: [{ attributes: { address: '0x' + 'a'.repeat(40), name: 'WETH / USDC' } }] });
    if (url.includes('/ohlcv/')) return Response.json({ data: { attributes: { ohlcv_list: [[NOW / 1000 - 7200, 1, 1, 1, 1, 50]] } } });
    return Response.json({ data: [{ id: 'a', attributes: { block_timestamp: '2026-12-10T16:50:00Z', to_token_address: token, volume_in_usd: '200' } }] });
  });
  const trades = { source: 'dex', state: 'ok', origin: 'unknown', dataAt: Date.parse('2026-12-10T16:50:00Z') };
  assert.deepEqual(await read(route, '/api/dex-trades?token=WETH'), [trades]);
  assert.deepEqual(await read(route, '/api/dex-trades?token=WETH&kind=volume'), [{ ...trades, dataAt: NOW - 2 * 3_600_000 }]);
  t.mock.timers.tick(4 * MINUTE);
  state.fail = true;
  assert.deepEqual(await read(route, '/api/dex-trades?token=WETH'), [{ ...trades, state: 'stale', origin: 'cache' }]);
  assert.deepEqual(await read(route, '/api/dex-trades?token=LINK'), [unknown('dex')]); // Same text as Eagle's own budget.
  assert.deepEqual(classify('/api/dex-trades?token=WETH', 200, { token: 'WETH', count: 0, flow: [] }), [unknown('dex')]);
});

test('an unreachable remote service is not blamed on any provider', async () => {
  const proxy = options => createHistoryProxy({ base: 'https://history.example', token: 'x'.repeat(32), fetch: async () => { throw new TypeError('down'); }, ...options });
  for (const [options, url, sources] of [
    [{}, '/api/chart-history?symbol=NVDA&interval=1D', ['stocks']],
    [{}, '/api/chart-history?symbols=AAPL,BTC/USD&interval=1D&fields=price', ['stocks', 'crypto']],
    [{ live: true }, '/api/chart-live?symbols=BTC/USD', ['crypto']],
    [{ metrics: true }, '/api/metric-inputs?symbol=AAPL', ['fmp', 'short', 'sec']],
    [{ news: true }, '/api/news', ['news']], [{ assetNames: true }, '/api/asset-names', ['assets']],
    [{ marketClose: true }, '/api/market-close', ['close']], [{ fmpResearch: true }, '/api/fmp-research?feed=ratings', ['fmpRatings']],
  ]) assert.deepEqual(await read(proxy(options), url), sources.map(unknown), url);
  // The service's reason code passes through the proxy.
  const refused = proxy({ fetch: async () => Response.json({ reason: 'alpaca-http-403' }, { status: 502 }) });
  assert.deepEqual(await read(refused, '/api/chart-history?symbol=NVDA&interval=1D'), [{ source: 'stocks', state: 'error', origin: 'upstream' }]);
});

const EVERY_ROUTE = ['/api/chart-history?symbol=NVDA&interval=1D', '/api/chart-history?symbols=AAPL,BTC/USD&interval=1D&fields=price', '/api/chart-live?symbols=AAPL,BTC/USD',
  '/api/metric-inputs?symbol=AAPL', '/api/asset-names', '/api/news', '/api/market-close', '/api/fmp-research?feed=earnings', '/api/fmp-research?feed=economic',
  '/api/fmp-research?feed=ratings', '/api/research?feed=macro', '/api/research?feed=bea', '/api/research?feed=aaii', '/api/research?feed=fear-greed',
  '/api/cot', '/api/cot?market=088691', '/api/dex-trades?token=WETH', '/api/dex-trades?token=WETH&kind=volume'];

test('unrelated routes, cancelled requests and the user\'s own errors give no signal', () => {
  for (const url of ['/api/access', '/api/chart-notice', '/api/other', '/api/chart-history/x', 'https://outside.invalid/api/news', '//outside.invalid/api/news', '/news', '', undefined,
    '/api/chart-history', '/api/chart-history?symbol=NOTLISTED&interval=1D', '/api/research?feed=constructor', '/api/fmp-research']) {
    for (const status of [200, 502]) assert.deepEqual(classify(url, status, {}), [], String(url));
  }
  for (const url of EVERY_ROUTE) for (const status of [0, undefined, 204, 304, 400, 401, 403, 404, 405, 413, 429, 499]) {
    assert.deepEqual(classify(url, status, { error: 'text' }), [], url + ' ' + status);
  }
});

test('empty and malformed answers never count as success, and nothing from the answer leaks', () => {
  const secret = 'SECRET-https://leak.invalid';
  const values = [undefined, null, {}, [], '', 'text', 7, true, [null], { rows: [null], bars: [null], items: [null], data: [null], series: [null], contracts: [null],
    reports: [null], symbols: { AAPL: null, 'BTC/USD': 7 }, sources: [null], volume: [null], flow: [null], quarter: [null], shortInterest: [null], profile: null, session: null },
  { error: secret, reason: secret, source: secret, symbol: secret, date: secret, bars: { [secret]: secret }, stale: true }];
  for (const url of EVERY_ROUTE) for (const status of [200, 500, 502, 503, 504]) for (const data of values) {
    for (const item of classifyResponse(url, status, data, undefined, NOW)) {
      assert.deepEqual(Object.keys(item), ['source', 'state', 'origin'], url);
      assert.equal(item.state, 'unknown', `${url} ${status} ${JSON.stringify(data)}`);
      assert.equal(JSON.stringify(item).includes(secret), false);
    }
  }
});

test('metric snapshots identify saved statements only by explicit provenance and never as a live fetch', () => {
  const url = '/api/metric-inputs?symbol=AAPL';
  const date = '2026-09-30';
  const statement = { date, revenue: 10 };
  const data = { quarter:[statement], earnings:[{ date, eps:1 }], shortInterest:[{date:'2026-12-01', sharesShort:4}] };
  const tagged = (tags, body = data) => classify(url, 200, body, { 'x-eagle-metric-sources': tags });
  assert.deepEqual(tagged('fmp:'+NOW+',short:'+NOW+',sec:'+(NOW-86_400_001)), [
    {source:'fmp', state:'ok', origin:'cache', dataAt:utc(date)},
    {source:'short', state:'ok', origin:'cache', dataAt:utc('2026-12-01')},
    {source:'sec', state:'stale', origin:'cache', dataAt:utc(date)},
  ]);
  assert.equal(tagged('sec:'+NOW)[2].state, 'ok');
  assert.equal(tagged('fmp:'+NOW, {quarter:[statement]})[0].state,'ok');
  for (const tag of [undefined, 'sec:invalid', 'sec:'+(NOW+86_400_000), 'sec:'+NOW+',bogus:42']) {
    assert.deepEqual(tagged(tag)[2],unknown('sec'));
  }
  assert.deepEqual(tagged('sec:'+NOW+',short:'+NOW+',fmp:'+NOW, {quarter:[{ date }], shortInterest:[{}]}),
    [unknown('fmp'),unknown('short'),unknown('sec')]);
});
