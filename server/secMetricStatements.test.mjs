import assert from 'node:assert/strict';
import test from 'node:test';
import { createMetricInputsRoute } from './metricInputsRoute.mjs';
import { collectSecStatements } from './secMetricStatements.mjs';

const q3 = { fp: 'Q3', fy: 2026, accn: 'third', form: '10-Q', filed: '2026-07-22', start: '2026-04-01', end: '2026-06-30', val: 30 };
const ytd = { ...q3, start: '2025-10-01', val: 80 };
const fy = { ...ytd, fp: 'FY', accn: 'year', form: '10-K', filed: '2026-10-22', end: '2026-09-30', val: 120 };
const annual = { ...fy, val: 2.2 };
const fourth = { ...fy, start: '2026-07-01', val: .51 };
const facts = (eps = [annual]) => ({
  entityName: 'Test issuer', facts: { 'us-gaap': {
    Revenues: { units: { USD: [q3, ytd, fy] } },
    EarningsPerShareDiluted: { units: { 'USD/shares': eps } },
    Assets: { units: { USD: [{ ...fy, start: undefined, val: 750 }] } },
    NetCashProvidedByUsedInOperatingActivities: { units: { USD: [{ ...ytd, val: 11 }, { ...fy, val: 24 }] } },
  } },
});

async function request(route, query) {
  let response;
  await route({ method: 'GET', url: '/?' + query, headers: {} }, {
    writeHead(status) { response = { status }; return this; },
    end(data) { response.body = JSON.parse(data); },
  });
  return response;
}

test('EDGAR uses aligned fiscal YTD amounts, never differences EPS or balance sheet balances', async () => {
  const calls = [];
  const route = createMetricInputsRoute('', { userAgent: 'test agent', fetch: async (url, options) => {
    calls.push(url);
    assert.equal(options.headers['User-Agent'], 'test agent');
    return Response.json(url.includes('company_tickers') ? { 0: { ticker: 'AAPL', cik_str: 1 } } : facts());
  } });
  assert.deepEqual((await request(route, 'symbol=AAPL&asOf=2026-12-01')).body, {});
  assert.deepEqual((await request(route, 'symbols=AAPL&asOf=2026-12-01')).body.rows, { AAPL: {} });
  assert.deepEqual((await request(route, 'symbol=BTCUSD')).body, {});
  assert.equal(calls.length, 0);
  const responses = await Promise.all([request(route, 'symbol=AAPL'), request(route, 'symbol=AAPL')]);
  const { quarter, annual } = responses[0].body;
  assert.equal(calls.length, 2);
  assert.deepEqual(responses[0], responses[1]);
  assert.deepEqual(quarter.map(row => row.quarter), [4, 3]);
  assert.equal(quarter[0].revenue, 40);
  assert.equal(quarter[0].operatingCashFlow, 13);
  assert.equal(quarter[0].published, fy.filed);
  assert.equal(quarter[0].assets, 750);
  assert.equal(quarter[0].eps, undefined);
  assert.equal(annual[0].revenue, 120);
  assert.equal(annual[0].eps, 2.2);
  await request(route, 'symbol=AAPL');
  assert.equal(calls.length, 2);
});

test('EDGAR retains explicitly reported Q4 EPS and rejects nonmatching YTD starts', async () => {
  const data = facts([annual, fourth]);
  data.facts['us-gaap'].Revenues.units.USD[1] = { ...ytd, start: '2025-11-01' };
  const { snapshot } = await collectSecStatements('AAPL', null, { knownCik: 1, userAgent: 'test agent', fetch: async () => Response.json(data) });
  assert.equal(snapshot.quarter[0].eps, .51);
  assert.equal(snapshot.quarter[0].revenue, undefined);
});

test('missing SEC identity and cooldown prevent network fan-out', async () => {
  let calls = 0;
  const fetch = async url => {
    if (new URL(url).hostname.endsWith('.sec.gov')) calls++;
    return new Response(null, { status: 429 });
  };
  assert.deepEqual((await request(createMetricInputsRoute('', { userAgent: '', fetch }), 'symbol=MSFT')).body, {});
  assert.equal(calls, 0);
  const route = createMetricInputsRoute('', { userAgent: 'test agent', fetch });
  const response = await request(route, 'symbol=AAPL');
  assert.equal(response.status, 502);
  assert.equal(response.body.status, 429);
  assert.equal((await request(route, 'symbol=MSFT')).status, 502);
  assert.equal(calls, 1);
});

test('latest statements use Nasdaq only for denied EDGAR access and retain the denial diagnostics', async () => {
  const calls = [];
  const route = createMetricInputsRoute('', { userAgent: 'test agent', fetch: async (url, init) => {
    calls.push(url);
    if (new URL(url).hostname.endsWith('.sec.gov')) return new Response(null, { status: 403 });
    assert.equal(init.headers, undefined);
    const quarter = url.endsWith('frequency=2');
    return Response.json({ status: { rCode: 200 }, data: { symbol: 'AAPL',
      incomeStatementTable: {
        headers: { value1: quarter ? 'Quarterly Ending:' : 'Period Ending:', value2: '9/26/2026' },
        rows: [{ value1: 'Total Revenue', value2: quarter ? '$114,477,000' : '$478,834,000' }],
      },
      earningsSurpriseTable: { rows: [{ fiscalQtrEnd: 'Sep 2026', dateReported: '11/2/2026', eps: 2.05 }] },
    } });
  } });
  const result = await request(route, 'symbol=AAPL');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.fallback, { dataset: 'SEC ticker index', status: 403 });
  assert.equal(result.body.quarter[0].revenue, 114477000000);
  assert.equal(result.body.quarter[0].quarter, 4);
  assert.equal(result.body.quarter[0].eps, undefined);
  assert.equal(result.body.annual[0].revenue, 478834000000);
  await request(route, 'symbol=AAPL');
  assert.equal(calls.length, 5);
});
