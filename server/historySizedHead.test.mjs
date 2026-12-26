import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { createHistoryPilot } from './historyPilot.mjs';
import { createHistoryProxy } from './historyProxy.mjs';
import { createHistoryRelay } from './historyRelay.mjs';
import { historyResponse } from './historyRoute.mjs';
import { openHistoryStore } from './historyStore.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eagle-sized-'));
const stores = [];
after(() => {
  stores.forEach(store => store.close());
  try { rmSync(dir, { recursive: true, force: true }); } catch {} // Windows may still hold a WAL file.
});

const NOW = Date.parse('2026-12-03T22:00:00Z'); // The closed session is 2 December.
const DAY = 86_400_000;

/**
 * 30-minute bars on every weekday, 09:00 to 23:30 UTC (inside the extended New York day), newest first. `pageSize`:
 * the most bars Alpaca puts in one page.
 */
function alpaca({ oldest = 0, pageSize } = {}) {
  const calls = [];
  const state = { fail: false };
  async function fetch(url) {
    const params = new URL(url).searchParams;
    calls.push(new URLSearchParams(params));
    if (state.fail) return new Response('{}', { status: 500 });
    const start = Math.max(Date.parse(params.get('start')), oldest);
    const end = params.has('page_token') ? Number(params.get('page_token')) - 1 : Date.parse(params.get('end'));
    const limit = Math.min(Number(params.get('limit')), pageSize ?? Infinity), bars = [];
    for (let day = Math.floor(end / DAY) * DAY; day + DAY > start && bars.length < limit; day -= DAY) {
      if ([0, 6].includes(new Date(day).getUTCDay())) continue;
      for (let slot = 47; slot >= 18 && bars.length < limit; slot--) {
        const t = day + slot * 1_800_000;
        if (t >= start && t <= end) bars.push({ t: new Date(t).toISOString(), o: 10, h: 11, l: 9, c: 10, v: 1 });
      }
    }
    const next_page_token = pageSize && bars.length === limit ? String(Date.parse(bars.at(-1).t)) : null;
    return new Response(JSON.stringify({ bars: { [params.get('symbols')]: bars }, next_page_token }));
  }
  return { fetch, calls, state };
}
const pilotWith = (service, store, now = NOW) => createHistoryPilot({ headers: {}, fetch: service.fetch, now: () => now, store });
const body = result => JSON.parse(result.entry.json);
const newStore = () => {
  const store = openHistoryStore(join(dir, `${stores.length}.sqlite`));
  stores.push(store);
  return store;
};

describe('sized intraday head', () => {
  it('loads more when the cached head is smaller and keeps default answers at the default size', async () => {
    const service = alpaca();
    const pilot = pilotWith(service, newStore());
    const standard = body(await pilot.get('AAPL', '30m'));
    assert.equal(standard.bars.length, 640);
    assert.equal(body(await pilot.get('AAPL', '30m', 1000)).bars.length, 1000);
    const again = await pilot.get('AAPL', '30m');
    assert.equal(again.state, 'hit');
    assert.equal(again.entry.bars, 640);
    assert.deepEqual(body(again).bars, standard.bars, 'the newest bars only');
    assert.equal(body(again).reachedStart, false);
    assert.equal(body(await pilot.get('AAPL', '30m', 800)).bars.length, 800);
    assert.equal(service.calls.length, 2);
  });

  it('adds only what SQLite lacks to a stored head', async () => {
    const service = alpaca();
    const pilot = pilotWith(service, newStore());
    await pilot.get('AAPL', '30m');
    assert.equal(body(await pilot.get('AAPL', '30m', 1000)).bars.length, 1000);
    assert.equal(service.calls.length, 2);
    assert.equal(Number(service.calls[1].get('limit')), 365, '360 missing bars plus 5 of overlap');
  });

  it('serves different demands made together, waiting for a smaller load', async () => {
    const service = alpaca();
    const pilot = pilotWith(service, newStore());
    const answers = await Promise.all([undefined, 1000, 1750, 800].map(size => pilot.get('AAPL', '30m', size)));
    assert.deepEqual(answers.map(answer => body(answer).bars.length), [640, 1000, 1750, 800]);
    assert.equal(service.calls.length, 3, 'the 800 shares the load of 1000');
  });

  it('without a store serves the smaller head it has or is loading, asking Alpaca once', async () => {
    const service = alpaca();
    const pilot = pilotWith(service);
    const together = await Promise.all([undefined, 1000].map(size => pilot.get('AAPL', '30m', size)));
    const later = await pilot.get('AAPL', '30m', 1750);
    for (const answer of [...together, later]) {
      assert.deepEqual([body(answer).bars.length, body(answer).reachedStart], [640, false]);
    }
    assert.equal(later.state, 'hit');
    assert.equal(service.calls.length, 1);
  });

  it('serves a cold larger head without a store short at the page limit, once it holds a standard head', async () => {
    const within = alpaca({ pageSize: 300 });
    assert.equal(body(await pilotWith(within).get('AAPL', '30m', 1000)).bars.length, 1000);
    assert.equal(within.calls.length, 4);
    for (const [pageSize, held] of [[300, 1200], [160, 640]]) {
      const beyond = alpaca({ pageSize });
      const pilot = pilotWith(beyond);
      const cut = body(await pilot.get('AAPL', '30m', 1750));
      assert.deepEqual([cut.bars.length, cut.reachedStart, cut.complete], [held, false, true]);
      assert.equal((await pilot.get('AAPL', '30m', 1750)).state, 'hit');
      assert.equal(beyond.calls.length, 4);
    }
    // Short of a standard head, or a default head past the limit: still a failure.
    for (const [pageSize, size] of [[159, 1750], [100, undefined]]) {
      const short = alpaca({ pageSize });
      await assert.rejects(pilotWith(short).get('AAPL', '30m', size), /page limit/);
      assert.equal(short.calls.length, 4);
    }
  });

  it('serves the stored bars of a failed larger load without claiming to cover it', async () => {
    const service = alpaca();
    let clock = NOW;
    const pilot = createHistoryPilot({ headers: {}, fetch: service.fetch, now: () => clock, store: newStore() });
    await pilot.get('AAPL', '30m');
    service.state.fail = true;
    const cut = body(await pilot.get('AAPL', '30m', 1000));
    assert.deepEqual([cut.bars.length, cut.reachedStart], [640, false]);
    // Until the retry time, no head of any size asks Alpaca again.
    for (const size of [1000, 1750, undefined, 800]) {
      const answer = await pilot.get('AAPL', '30m', size);
      assert.deepEqual([answer.state, body(answer).bars.length, body(answer).reachedStart], ['hit', 640, false]);
    }
    assert.equal(service.calls.length, 2);
    clock += 30_000;
    assert.equal(body(await pilot.get('AAPL', '30m', 1000)).bars.length, 640, 'failed again');
    assert.equal((await pilot.get('AAPL', '30m', 1000)).state, 'hit');
    assert.equal(service.calls.length, 3);
    service.state.fail = false;
    clock += 30_000;
    assert.equal(body(await pilot.get('AAPL', '30m', 1000)).bars.length, 1000, 'asked again');
    assert.equal(service.calls.length, 4);
  });

  it('does not report the start of a stored history that the stale answer cuts', async () => {
    const service = alpaca({ oldest: NOW - 60 * DAY });
    const store = newStore();
    const all = body(await pilotWith(service, store).get('AAPL', '30m', 2000));
    assert.equal(all.reachedStart, true);
    service.state.fail = true;
    const restarted = pilotWith(service, store, NOW + DAY);
    for (const [size, bars, reachedStart] of [[undefined, 640, false], [2000, all.bars.length, true]]) {
      const answer = await restarted.get('AAPL', '30m', size);
      assert.deepEqual([answer.state, body(answer).bars.length, body(answer).reachedStart], ['stale', bars, reachedStart]);
    }
  });

  it('checks the size asked of the pilot itself', async () => {
    const service = alpaca();
    const pilot = pilotWith(service);
    for (const [interval, size] of [['30m', 640], ['30m', 5001], ['30m', 1000.5], ['30m', '1000'], ['1D', 1000]]) {
      await assert.rejects(pilot.get('AAPL', interval, size), /head size/);
    }
    assert.equal(service.calls.length, 0);
  });

  it('does not take the end of the lookback window for the start of the history', async () => {
    const service = alpaca({ oldest: NOW - 30 * DAY });
    const pilot = pilotWith(service);
    const first = body(await pilot.get('AAPL', '30m', 1000));
    assert.ok(first.bars.length < 1000);
    assert.equal(first.reachedStart, false);
    await pilot.get('AAPL', '30m', 1000);
    assert.equal(service.calls.length, 1);
  });

  it('refuses an invalid headBars in the service and in the proxy', async () => {
    const upstream = [];
    const proxy = createHistoryProxy({ base: 'https://history.example', token: 't'.repeat(64),
      fetch: async url => { upstream.push(url); return new Response('{}'); } });
    const status = url => new Promise(resolve => {
      const res = { setHeader() {}, writeHead(code) { this.code = code; }, end() { resolve(this.code); } };
      proxy({ url, method: 'GET', headers: {} }, res);
    });
    const invalid = ['interval=30m&headBars=640', 'interval=30m&headBars=5001', 'interval=30m&headBars=', 'interval=30m&headBars=1000.5',
      'interval=30m&headBars=1e3', 'interval=30m&headBars=01000', 'interval=30m&headBars=1000&headBars=1000', 'interval=1D&headBars=1000',
      'interval=1h&headBars=1000', 'interval=30m&interval=30m&headBars=1000', 'symbol=AAPL&interval=30m&headBars=1000',
      ...['before=1', 'after=1', 'bars=1', 'priority=background', 'source=stored', 'from=1', 'to=1', 'heads=AAPL', 'symbols=AAPL', 'other=1']
        .map(extra => 'interval=30m&headBars=1000&' + extra)];
    for (const query of invalid) {
      const params = 'symbol=AAPL&' + query;
      assert.equal((await historyResponse({}, new URLSearchParams(params))).status, 400, params);
      assert.equal(await status('/?' + params), 400, params);
    }
    assert.equal(upstream.length, 0);
    const result = await historyResponse(pilotWith(alpaca()), new URLSearchParams('symbol=AAPL&interval=30m&headBars=5000'));
    assert.equal(result.status, 200);
  });

  it('relays plain and sized heads apart', async () => {
    const pilot = pilotWith(alpaca(), newStore());
    const asked = [];
    const proxy = createHistoryProxy({ base: 'https://history.example', token: 't'.repeat(64), async fetch(url) {
      asked.push(url.search);
      const { status, body, headers } = await historyResponse(pilot, url.searchParams);
      return new Response(body, { status, headers });
    } });
    const call = url => new Promise(resolve => {
      const res = { setHeader() {}, writeHead() {}, end(text) { resolve(JSON.parse(text).bars.length); } };
      proxy({ url, method: 'GET', headers: {} }, res);
    });
    const plain = '/?symbol=AAPL&interval=30m', sized = plain + '&headBars=1000';
    assert.deepEqual([await call(plain), await call(sized), await call(plain), await call(sized)], [640, 1000, 640, 1000]);
    assert.deepEqual(asked, ['?symbol=AAPL&interval=30m', '?symbol=AAPL&interval=30m&headBars=1000']);
  });

  it('never serves a sibling head of an older adjustment from the relay', () => {
    const relay = createHistoryRelay({ now: () => 1000 });
    const save = (query, revision) => {
      const params = new URLSearchParams('symbol=AAPL&interval=30m' + query);
      const headers = new Headers(Object.entries({ TTL: '60000', Cache: 'miss', Complete: 'true', Symbol: 'AAPL', Interval: '30m',
        Session: '2026-12-02', Bars: '1' }).map(([name, value]) => ['X-Eagle-History-' + name, value]));
      relay.save(params.toString(), params, headers, JSON.stringify({ symbol: 'AAPL', interval: '30m', session: '2026-12-02',
        complete: true, revision, reachedStart: true, bars: [{}] }), 1000);
      return params.toString();
    };
    const plain = save('', 0);
    const sized = save('&headBars=1000', 1);
    assert.equal(relay.read(plain), undefined);
    assert.ok(relay.read(sized));
    save('', 0); // A late answer of the old adjustment.
    assert.equal(relay.read(plain), undefined);
  });

  it('reads the parsed revision and holds no oversized or partial sized answer', () => {
    const relay = createHistoryRelay({ now: () => 1000 });
    const save = (query, data) => {
      const params = new URLSearchParams('symbol=AAPL&interval=30m' + query);
      const headers = new Headers(Object.entries({ TTL: '60000', Cache: 'miss', Complete: 'true', Symbol: 'AAPL', Interval: '30m',
        Session: '2026-12-02', Bars: String(data.bars.length) }).map(([name, value]) => ['X-Eagle-History-' + name, value]));
      // The revision after the bars: the order of the fields does not matter.
      relay.save(params.toString(), params, headers, JSON.stringify({ ...data, symbol: 'AAPL', interval: '30m',
        session: '2026-12-02', complete: true }), 1000);
      return params.toString();
    };
    const bars = count => Array.from({ length: count }, () => ({}));
    assert.equal(relay.read(save('&headBars=1000', { bars: bars(640), reachedStart: false, revision: 0 })), undefined);
    assert.ok(relay.read(save('&headBars=1000', { bars: bars(640), reachedStart: true, revision: 0 })));
    const plain = save('', { bars: bars(1), revision: 0 });
    assert.ok(relay.read(plain));
    const large = save('&headBars=2000', { bars: bars(2000), revision: 1, padding: 'x'.repeat(524_288) });
    assert.equal(relay.read(large), undefined);
    assert.equal(relay.read(plain), undefined, 'the newer adjustment expires it');
    save('', { bars: bars(1), revision: 0 });
    assert.equal(relay.read(plain), undefined, 'a late answer of the old adjustment');
    save('', { bars: bars(1), revision: 1 });
    assert.ok(relay.read(plain));
  });
});
