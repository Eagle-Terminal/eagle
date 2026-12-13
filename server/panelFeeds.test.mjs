import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aaiiSurveys, createResearchRoute, macroHeadlines } from './researchRoute.mjs';
import { createMarketCloseRoute } from './marketCloseRoute.mjs';
import { createFmpResearchRoute } from './fmpResearchRoute.mjs';
import { poolTrades } from './dexTradesRoute.mjs';

async function get(route, url) {
  let response;
  await route({ method: 'GET', url, headers: {} }, {
    writeHead(status) { response = { status }; return this; },
    end(data) { response.data = JSON.parse(data); },
  });
  return response;
}

test('public research sources retain the published headline link and resolve AAII weeks across New Year', () => {
  const headline = macroHeadlines('<rss><item><title><![CDATA[Press &amp; notices]]></title>' +
    '<link>https://www.federalreserve.gov/release.htm</link><pubDate>Wed, 9 Dec 2026 19:00:00 GMT</pubDate></item></rss>',
    { source: 'Federal Reserve', region: 'US', url: 'https://www.federalreserve.gov/feeds/press_all.xml' });
  assert.equal(headline[0].title, 'Press & notices');
  assert.equal(headline[0].link, 'https://www.federalreserve.gov/release.htm');
  assert.equal(headline[0].feed, 'macro');
  const html = '<table><tr><td>Reported Date</td><td>Bullish</td><td>Neutral</td><td>Bearish</td></tr>' +
    '<tr><td>Jan 6</td><td>25.0%</td><td>30.0%</td><td>45.0%</td></tr>' +
    '<tr><td>Dec 30</td><td>41.5%</td><td>22.6%</td><td>35.8%</td></tr></table>';
  assert.deepEqual(aaiiSurveys(html, new Date('2027-01-08Z')).map(row => row.date), ['2026-12-30', '2027-01-06']);
});

test('market close uses two completed Massive trading dates, limits to Eagle assets and caches', async () => {
  const dates = [];
  const route = createMarketCloseRoute({
    key: 'dummy-key', now: () => new Date('2026-12-13T21:00:00Z'),
    fetch: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer dummy-key');
      const date = new URL(url).pathname.split('/').at(-1);
      dates.push(date);
      return Response.json({ results: [
        { T: 'AAPL', o: 100, h: 110, l: 90, c: date === '2026-12-11' ? 106 : 100, v: 300 },
        { T: 'UNKNOWNTEST', o: 3, h: 8, l: 2, c: 4, v: 20 },
      ] });
    },
  });
  const response = await get(route, '/api/market-close');
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(response.data.bars), ['AAPL']);
  assert.deepEqual(response.data.bars.AAPL.map(bar => bar.close), [100, 106]);
  assert.deepEqual(await get(route, '/api/market-close'), response);
  assert.deepEqual(dates, ['2026-12-11', '2026-12-10']);
});

test('public sentiment feeds return explicitly dated snapshots if their source refuses the request', async () => {
  const route = createResearchRoute(async () => new Response(null, { status: 403 }));
  for (const feed of ['aaii', 'fear-greed']) {
    const response = await get(route, '/api/research?feed=' + feed);
    assert.equal(response.status, 200);
    assert.equal(response.data.snapshot, true);
    assert.equal(response.data.stale, true);
    assert.match(response.data.series.at(-1).date, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('calendar response preserves missing forecasts and exposes FMP plan denials without keys', async () => {
  const route = createFmpResearchRoute({ key: 'dummy-key', fetch: async url => {
    assert.equal(url.searchParams.get('apikey'), 'dummy-key');
    if (url.pathname === '/stable/grades-latest-news') return new Response(null, { status: 402 });
    return Response.json([{ event: 'CPI', country: 'US', impact: 'High', date: '2026-12-10 13:30:00',
      previous: 2.8, estimate: null, actual: 2.9 }]);
  } });
  const macro = await get(route, '/api/fmp-research?feed=economic');
  assert.equal(macro.status, 200);
  assert.equal(macro.data.data[0].time, Date.parse('2026-12-10T13:30:00Z'));
  assert.equal(macro.data.data[0].forecast, undefined);
  assert.deepEqual(await get(route, '/api/fmp-research?feed=ratings'),
    { status: 502, data: { reason: 'fmp-http-402' } });
});

test('DEX flow counts swaps by the selected token and separates large prints from total flow', () => {
  const stamp = '2026-12-13T21:15:00Z';
  const first = { id: 'tx-for-token', attributes: {
    block_timestamp: stamp, from_token_address: '0xquote', to_token_address: '0xbase',
    volume_in_usd: '200000', price_to_in_usd: '2000', is_anomalous: false,
  } };
  const second = { id: 'tx-out-of-token', attributes: {
    block_timestamp: stamp, from_token_address: '0xbase', to_token_address: '0xquote',
    volume_in_usd: '150', is_anomalous: false,
  } };
  const result = poolTrades([first, second, first], '0xbase', 'eth');
  assert.equal(result.count, 2);
  assert.deepEqual(result.flow.map(row => [row.buy, row.sell]), [[200000, 150]]);
  assert.equal(result.large['100K'][0].trades, 1);
  assert.deepEqual(result.large['500K'], []);
});
