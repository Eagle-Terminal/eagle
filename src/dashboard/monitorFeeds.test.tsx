import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { act } from 'react';
import '../../test/historyPilotEnv.mjs';
import { cleanup, click, render } from '../../test/render.mjs';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import type { Delivery } from '../monitor/catalog.ts';
import { observeDeliveries } from '../monitor/delivery.ts';
import { AaiiSentiment } from './AaiiSentiment.tsx';
import { DexRelativeVolume } from './DexRelativeVolume.tsx';
import { DexTradeFeed } from './DexTradeFeed.tsx';
import { defaultDexFlow } from './dexFlow.ts';
import { FearGreed } from './FearGreed.tsx';
import { News } from './News.tsx';
import { defaultNews } from './news.ts';
import { useCotMarkets } from './useCotMarkets.ts';
import { useFmpResearch } from './useFmpResearch.ts';

type Answer = Response | Promise<Response>;
let answers: Record<string, () => Answer>;
let sent: Delivery[];
let flush: () => void;
let renews: boolean;
const originalFetch = globalThis.fetch;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const day = (days: number) => ago(days).slice(0, 10);
const json = (value: unknown) => () => Response.json(value);
const status = (code: number) => () => new Response(null, { status: code });
const pending = () => new Promise<Response>(() => {});

beforeEach(() => {
  setAccessTokenProvider(async () => 'current');
  answers = {};
  renews = true;
  sent = [];
  globalThis.fetch = (async (input: string) => {
    if (!answers[input]) throw new Error('Unexpected request ' + input);
    return answers[input]();
  }) as typeof fetch;
  // The queue's own timer, run by hand.
  const interval = window.setInterval;
  window.setInterval = ((run: () => void) => { flush = run; return 0; }) as typeof window.setInterval;
  observeDeliveries(async events => { sent.push(...events); return true; });
  window.setInterval = interval;
});
afterEach(async () => {
  await cleanup();
  observeDeliveries();
  globalThis.fetch = originalFetch;
  setAccessTokenProvider(null);
});

/** What the Monitor receives, as { 'source:panel': state }. */
async function reported() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  sent = [];
  flush();
  await Promise.resolve();
  for (const event of sent) assert.deepEqual(Object.keys(event).sort(), ['panel', 'source', 'state']);
  return Object.fromEntries(sent.map(event => [event.source + ':' + event.panel, event.state]));
}
async function show(element: React.ReactElement) {
  // Each case is a separate visit. Within one session a recent answer would be reused instead of asked for again.
  if (renews) setAccessTokenProvider(async () => 'current');
  const view = await render(element);
  const found = await reported();
  await view.unmount();
  return found;
}

test('AAII: delivered, empty, snapshot, failed, refused and pending', async () => {
  const url = '/api/research?feed=aaii';
  const series = [{ date: day(3), bullish: 30, neutral: 30, bearish: 40 }];
  for (const [answer, expected] of [
    [json({ series }), 'ok'], [json({ series: [] }), 'partial'], [json({ series, stale: true }), 'stale'],
    [json({ series, snapshot: true }), 'stale'], [status(502), 'error'], [json({}), 'error'], [status(403), undefined], [pending, undefined],
  ] as const) {
    answers[url] = answer;
    assert.deepEqual(await show(<AaiiSentiment />), expected ? { 'aaii:aaii-sentiment': expected } : {});
  }
  assert.deepEqual(await show(<AaiiSentiment series={series} />), {}, 'saved data asks for no feed');
});

test('Fear & Greed is judged after the public index answers', async () => {
  const own = '/api/research?feed=fear-greed', open = 'https://feargreedflow.com/api/fear-greed';
  const report = (days: number, more = {}) => json({ source: 'Feargreedflow', series: [{ date: day(days), score: 30 }], ...more });
  const index = (days: number) => json({ dates: [day(days)], values: [31] });
  for (const [first, second, expected] of [
    [report(1), undefined, 'ok'], [status(503), index(1), 'ok'], [status(503), status(503), 'error'], [status(503), pending, undefined],
    [report(9, { snapshot: true }), index(1), 'ok'], [report(9, { snapshot: true }), status(503), 'stale'],
    [report(9, { snapshot: true }), index(20), 'stale'], [status(401), undefined, undefined],
  ] as const) {
    answers = { [own]: first, ...(second && { [open]: second }) };
    assert.deepEqual(await show(<FearGreed />), expected ? { 'fear:fear-greed': expected } : {});
  }
});

test('News separates Alpaca from each central bank', async () => {
  const item = (source: string, feed = 'macro') => ({ id: source, at: ago(1), title: 'Title', source, feed, symbols: [] });
  const company = <News settings={defaultNews} lists={[]} />;
  answers['/api/news'] = json({ items: [item('Benzinga', 'companies')] });
  assert.deepEqual(await show(company), { 'news:news': 'ok' });
  answers['/api/news'] = json({ items: [] });
  assert.deepEqual(await show(company), { 'news:news': 'partial' });
  answers['/api/news'] = status(502);
  assert.deepEqual(await show(company), { 'news:news': 'error' });
  assert.deepEqual(await show(<News settings={{ ...defaultNews, scope: 'empty' }} lists={[{ id: 'empty', name: 'Empty', symbols: [] }]} />), {});

  const macro = <News settings={{ ...defaultNews, feed: 'macro' }} lists={[]} />;
  const fed = item('Federal Reserve'), ecb = item('ECB');
  for (const [answer, expected] of [
    [json({ items: [fed, ecb], sources: ['Federal Reserve', 'ECB'] }), ['ok', 'ok']],
    [json({ items: [fed], sources: ['Federal Reserve'] }), ['ok', 'error']],
    [json({ items: [ecb] }), ['partial', 'ok']],
    [json({ items: [fed, ecb], sources: ['Federal Reserve', 'ECB'], stale: true }), ['stale', 'stale']],
    [status(502), ['error', 'error']],
  ] as const) {
    answers['/api/research?feed=macro'] = answer;
    assert.deepEqual(await show(macro), { 'fed:news': expected[0], 'ecb:news': expected[1] });
  }
});

test('DEX trades report only for the panel named by the dashboard', async () => {
  const url = '/api/dex-trades?token=WETH', at = ago(0.1);
  const trades = { pool: 'WETH / USDC', network: 'eth', count: 1, flow: [{ at, buy: 1, sell: 2 }], large: {} };
  const feed = (props: Partial<Parameters<typeof DexTradeFeed>[0]>) => <DexTradeFeed token="WETH" {...props}>{() => null}</DexTradeFeed>;
  answers[url] = json(trades);
  for (const monitorPanel of ['dex-volume', 'on-chain-cvd', 'whale-volume'] as const) {
    assert.deepEqual(await show(feed({ monitorPanel })), { ['dex:' + monitorPanel]: 'ok' });
  }
  assert.deepEqual(await show(feed({})), {});
  assert.deepEqual(await show(feed({ monitorPanel: 'dex-volume', saved: true })), {});
  for (const [answer, expected] of [[json({ ...trades, count: 0, flow: [] }), 'partial'], [json({ ...trades, stale: true }), 'stale'], [status(502), 'error']] as const) {
    answers[url] = answer;
    assert.deepEqual(await show(feed({ monitorPanel: 'dex-volume' })), { 'dex:dex-volume': expected });
  }
});

test('relative volume needs enough history for a reading', async () => {
  const url = '/api/dex-trades?' + new URLSearchParams({ token: defaultDexFlow.token, kind: 'volume' });
  const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const volume = Array.from({ length: 900 }, (_, i) => ({ at: new Date(hour - (900 - i) * 3_600_000).toISOString(), volume: 100 }));
  for (const [answer, expected] of [
    [json({ pool: 'Pool', network: 'eth', volume }), 'ok'], [json({ pool: 'Pool', network: 'eth', volume: [] }), 'partial'], [status(502), 'error'],
  ] as const) {
    answers[url] = answer;
    assert.deepEqual(await show(<DexRelativeVolume />), { 'dex:dex-rvol': expected });
  }
});

test('the economic calendar tells FMP from its BEA fallback', async () => {
  function Panel({ earnings = false, economic = false, ratings = false }) { useFmpResearch({ earnings, economic, ratings }); return null; }
  const fmp = '/api/fmp-research?feed=economic', bea = '/api/research?feed=bea';
  const event = { id: 'a', time: Date.now(), name: 'GDP', country: 'US' };
  answers = { [fmp]: json({ source: 'FMP', data: [{ ...event, impact: 'High' }] }) };
  assert.deepEqual(await show(<Panel economic />), { 'fmpResearch:economic-calendar': 'ok' });
  answers = { [fmp]: status(502), [bea]: json({ source: 'BEA schedule', data: [event] }) };
  assert.deepEqual(await show(<Panel economic />), { 'fmpResearch:economic-calendar': 'error', 'bea:economic-calendar': 'ok' });
  answers = { [fmp]: json({ source: 'FMP', data: [] }), [bea]: status(502) };
  assert.deepEqual(await show(<Panel economic />), { 'fmpResearch:economic-calendar': 'partial', 'bea:economic-calendar': 'error' });
  answers = { '/api/fmp-research?feed=earnings': json({ source: 'FMP', data: [], stale: true }), '/api/fmp-research?feed=ratings': status(502) };
  assert.deepEqual(await show(<Panel earnings ratings />), { 'fmpResearch:earnings-calendar': 'stale', 'fmpResearch:upgrades-downgrades': 'error' });
  assert.deepEqual(await show(<Panel />), {});
});

test('COT is judged by the report asked for, never by the catalog', async () => {
  renews = false;
  let retry: (() => void) | undefined;
  function Panel({ ids, enabled = true }: { ids: string[]; enabled?: boolean }) {
    retry = useCotMarkets(enabled, ids).retry;
    return <button type="button" onClick={() => retry?.()}>Retry</button>;
  }
  const side = { long: 1, short: 2 };
  const market = (id: string, days?: number) => json({ id, name: id, reports: days === undefined ? [] :
    [{ date: day(days), positions: { commercial: side, noncommercial: side, nonreportable: side } }] });
  const report = (id: string) => '/api/cot?market=' + id;
  const cot = (state?: string) => state ? { 'cot:cot-positioning': state } : {};
  assert.deepEqual(await show(<Panel ids={['AAAAA1']} enabled={false} />), {});

  // Failures first: a successful catalog is kept for 15 minutes.
  answers['/api/cot'] = status(502);
  assert.deepEqual(await show(<Panel ids={['AAAAA1']} />), cot('error'));
  setAccessTokenProvider(null);
  assert.deepEqual(await show(<Panel ids={['AAAAA1']} />), {}, 'logout is not a CFTC incident');
  setAccessTokenProvider(async () => 'current');
  answers['/api/cot'] = status(401);
  assert.deepEqual(await show(<Panel ids={['AAAAA1']} />), {});

  const ids = ['AAAAA1', 'AAAAA2', 'AAAAA3', 'AAAAA4', 'AAAAA5', 'AAAAA6', 'AAAAA7'];
  answers['/api/cot'] = json({ contracts: ids.map(id => ({ id, name: id })) });
  answers[report('AAAAA1')] = market('AAAAA1', 5);
  answers[report('AAAAA2')] = pending;
  answers[report('AAAAA3')] = market('AAAAA3', 60);
  answers[report('AAAAA4')] = market('AAAAA4');
  answers[report('AAAAA5')] = market('AAAAA1', 5); // Another contract's report.
  answers[report('AAAAA6')] = status(404);
  answers[report('AAAAA7')] = status(502);
  for (const [id, expected] of [['AAAAA1', 'ok'], ['', 'ok'], ['AAAAA2', undefined], ['AAAAA3', 'stale'], ['AAAAA4', 'partial'],
    ['AAAAA5', 'error'], ['AAAAA6', 'partial'], ['ZZZZZ9', 'partial']] as const) {
    assert.deepEqual(await show(<Panel ids={[id]} />), cot(expected), id || 'default');
  }
  const view = await render(<Panel ids={['AAAAA1', 'AAAAA7']} />);
  assert.deepEqual(await reported(), cot('error'));
  answers[report('AAAAA7')] = market('AAAAA7', 5);
  await click(view.container.querySelector('button')!);
  assert.deepEqual(await reported(), cot('ok'));
});

test('refusals and session changes are not reported, and the panels keep their headlines and retry', async () => {
  const item = (source: string, feed: string) => ({ id: source, at: ago(1), title: source + ' headline', source, feed, symbols: [] });
  const swap = () => { setAccessTokenProvider(async () => 'next'); return Response.json({ items: [] }); };
  const signOut = async () => null;
  for (const { feed, url, source, before, after } of [
    { feed: 'companies', url: '/api/news', source: 'Benzinga', before: { 'news:news': 'ok' }, after: { 'news:news': 'stale' } },
    { feed: 'macro', url: '/api/research?feed=macro', source: 'ECB', before: { 'fed:news': 'partial', 'ecb:news': 'ok' }, after: { 'fed:news': 'error', 'ecb:news': 'stale' } },
  ] as const) {
    const news = <News settings={{ ...defaultNews, feed }} lists={[]} />;
    // The refresh timer, run by hand to fail with headlines already on screen.
    const timeout = globalThis.setTimeout;
    let refresh = () => {};
    globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms !== 120_000 && ms !== 300_000) return timeout(run, ms, ...rest);
      refresh = run;
      return timeout(() => {}, 0);
    }) as typeof setTimeout;
    try {
      const load = json({ items: [item(source, feed)] });
      answers[url] = load;
      const { container, unmount } = await render(news);
      assert.deepEqual(await reported(), before);
      const failures: [string, () => Answer, boolean][] = [['401', status(401), false], ['403', status(403), false],
        ['session replaced', swap, true], ['signed out', load, true]];
      for (const [name, answer, session] of failures) {
        answers[url] = answer;
        if (name === 'signed out') setAccessTokenProvider(signOut);
        await act(async () => refresh());
        assert.deepEqual(await reported(), {}, feed + ' ' + name);
        // Only a macro refusal has always cleared the panel.
        assert.equal(!!container.querySelector('.news-item'), feed === 'companies' || session, feed + ' ' + name);
        assert.ok(container.querySelector('.news button'), 'retry is offered');
        setAccessTokenProvider(async () => 'current');
        answers[url] = load;
        await click(container.querySelector('.news button')!);
        assert.deepEqual(await reported(), before, feed + ' recovers from ' + name);
        assert.equal(container.querySelector('.news > .news-empty'), null);
      }
      answers[url] = status(502);
      await act(async () => refresh());
      assert.deepEqual(await reported(), after, 'a real failure still counts');
      await unmount();
    } finally { globalThis.setTimeout = timeout; }
  }
});

test('a session that ends leaves the other feeds unreported, and Fear & Greed still tries the public index', async () => {
  renews = false;
  const open = 'https://feargreedflow.com/api/fear-greed';
  for (const provider of [null, async () => null]) {
    setAccessTokenProvider(provider);
    answers = { [open]: json({ dates: [day(1)], values: [31] }) };
    assert.deepEqual(await show(<AaiiSentiment />), {});
    assert.deepEqual(await show(<DexRelativeVolume />), {});
    assert.deepEqual(await show(<FearGreed />), { 'fear:fear-greed': 'ok' });
  }
});
