import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';
import { createHistoryProxy, MAX_HEADS } from './historyProxy.mjs';
import { createReporter } from './monitor.mjs';
import { HISTORY_SEARCH, isHistorySeries } from '../src/chart/historyUniverse.ts';

const TOKEN = 't'.repeat(64);
const bars = [{ time: 1_766_448_000, open: 1, high: 2, low: 1, close: 2, volume: 3 }];
const body = symbol => JSON.stringify({ symbol, interval: '1D', session: '2025-12-23', complete: true, bars }, null, 1);

/** The proxy on a real socket, so streaming, compression and disconnections are the real ones. */
async function serve(t, answer, before = () => {}) {
  const calls = [];
  const proxy = createHistoryProxy({ base: 'https://history.example', token: TOKEN, fetch: async (url, init) => {
    const symbol = new URL(url).searchParams.get('symbol');
    calls.push({ url: String(url), init, symbol });
    return answer(symbol, init.signal);
  } });
  const server = createServer((req, res) => { before(req, res); void proxy(req, res); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { calls, url: `http://127.0.0.1:${server.address().port}/api/chart-history` };
}
const ok = symbol => new Response(body(symbol), { status: 200, headers: { 'X-Eagle-History-TTL': '1000', 'X-Eagle-History-Cache': 'hit', 'X-Internal': 'secret' } });
const parse = text => text.trimEnd().split('\n').map(line => { const tab = line.indexOf('\t'); return { ...JSON.parse(line.slice(0, tab)), body: JSON.parse(line.slice(tab + 1)) }; });

describe('several heads in one request', () => {
  it('asks the service for each series as its own request does, and returns each with its own status and headers', async t => {
    const { calls, url } = await serve(t, symbol => symbol === 'MSFT' ? new Response('{"error":"x","reason":"alpaca-http-429","detail":"private"}', { status: 502 })
      : symbol === 'NVDA' ? new Response('{"error":"No chart history","reason":"no-bars"}', { status: 404, headers: { 'X-Eagle-History-TTL': '600000' } }) : ok(symbol));
    const response = await fetch(url + '?heads=AAPL,MSFT,NVDA&interval=1D');
    assert.equal(response.headers.get('Content-Type'), 'application/x-ndjson');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Content-Encoding'), 'gzip');
    const text = await response.text(), lines = Object.fromEntries(parse(text).map(line => [line.symbol, line]));
    assert.deepEqual(lines.AAPL.body.bars, bars);
    assert.deepEqual(lines.AAPL.headers, { 'X-Eagle-History-TTL': '1000', 'X-Eagle-History-Cache': 'hit' });
    assert.deepEqual([lines.MSFT.status, lines.MSFT.body], [502, { error: 'Chart history unavailable', reason: 'alpaca-http-429' }]);
    assert.deepEqual([lines.NVDA.status, lines.NVDA.body.reason, lines.NVDA.headers['X-Eagle-History-TTL']], [404, 'no-bars', '600000']);
    assert.doesNotMatch(text, /secret|private|tttt/);
    assert.deepEqual(calls.map(call => call.url).sort(), ['AAPL', 'MSFT', 'NVDA'].map(symbol => `https://history.example/api/chart-history?symbol=${symbol}&interval=1D`));
    assert.ok(calls.every(call => call.init.headers.Authorization === 'Bearer ' + TOKEN));
  });

  it('delivers each series when it is ready: a slow one holds no other back', async t => {
    let release;
    const { url } = await serve(t, symbol => symbol === 'AAPL' ? new Promise(done => { release = () => done(ok(symbol)); }) : ok(symbol));
    const response = await fetch(url + '?heads=AAPL,MSFT,NVDA&interval=1D');
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    while (text.split('\n').length < 3) text += (await reader.read()).value;
    assert.deepEqual(parse(text).map(line => line.symbol).sort(), ['MSFT', 'NVDA']);
    release();
    for (let part; !(part = await reader.read()).done;) text += part.value;
    assert.equal(parse(text).length, 3);
  });

  it('asks at most six at once, and withdraws them when the browser goes away', async t => {
    const symbols = HISTORY_SEARCH.map(item => item.ticker).filter(ticker => isHistorySeries(ticker, '1D')).slice(0, 12);
    let started, aborted = 0;
    const busy = new Promise(done => { started = done; });
    const { calls, url } = await serve(t, (_, signal) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => { aborted++; reject(signal.reason); });
      if (calls.length === 6) started();
    }));
    const gone = new AbortController();
    const request = fetch(url + '?interval=1D&heads=' + symbols.join(','), { signal: gone.signal }).then(response => response.text());
    await busy;
    await new Promise(done => setTimeout(done, 30));
    assert.equal(calls.length, 6);
    gone.abort();
    await assert.rejects(request);
    for (let i = 0; i < 100 && aborted < 6; i++) await new Promise(done => setTimeout(done, 10));
    assert.equal(aborted, 6);
    assert.equal(calls.length, 6, 'the series still waiting are not asked for');
  });

  it('refuses what a request of its own would, any other parameter and too many series', async t => {
    const { calls, url } = await serve(t, ok);
    const many = HISTORY_SEARCH.map(item => item.ticker).filter(ticker => isHistorySeries(ticker, '1D')).slice(0, MAX_HEADS + 1).join(',');
    for (const query of ['heads=&interval=1D', 'heads=AAPL,<script>&interval=1D', 'heads=AAPL&interval=7D', 'heads=AAPL', 'heads=AAPL&interval=1D&bars=5', `heads=${many}&interval=1D`]) {
      assert.equal((await fetch(url + '?' + query)).status, 400, query);
    }
    assert.equal((await fetch(url + '?heads=AAPL&interval=1D', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal(calls.length, 0);
  });

  it('tells the Monitor what the requests of each series would have told', async t => {
    const written = [];
    const reporter = createReporter(async (_, samples) => { written.push(...samples); }, () => Date.parse('2025-12-24T12:00:00Z'), task => task);
    const { url } = await serve(t, symbol => symbol === 'MSFT' ? new Response('{"reason":"alpaca-http-500"}', { status: 502 }) : ok(symbol),
      (req, res) => reporter.observe(req, res, ['user']));
    await (await fetch(url + '?heads=AAPL,MSFT&interval=1D')).text();
    await new Promise(done => setTimeout(done, 20));
    assert.deepEqual(written.map(({ source, state, origin, http }) => ({ source, state, origin, http })), [{ source: 'stocks', state: 'error', origin: 'upstream', http: 502 }]);
  });
});
