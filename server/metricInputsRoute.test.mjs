import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createMetricInputsRoute } from './metricInputsRoute.mjs';

async function request(route, params = 'universe=1', request = {}, headers) {
  const response = {};
  await route({ method: 'GET', url: '/api/metric-inputs?' + params, headers: {}, ...request }, {
    writeHead(status, sent) { response.status = status; if (headers) Object.assign(headers, sent); return this; },
    end(data) { response.data = JSON.parse(data); },
  });
  return response;
}

async function prepare(t) {
  const directory = await mkdtemp(join(tmpdir(), 'eagle-directory-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const save = (symbol, data) => writeFile(join(directory, symbol + '.json'), JSON.stringify({ symbol, ...data }));
  return { directory, save, route: createMetricInputsRoute(directory) };
}

test('the universe endpoint discloses only classifications, never full profiles or provider data', async t => {
  const { directory, save, route } = await prepare(t);
  const profile = { sector: ' Technology ', industry: 'Hardware', 'S&P 500': true, 'Nasdaq 100': 1, ceo: 'private' };
  await save('AAPL', { profile, quarter: [{ eps: 3 }], supplied: { 'LAB-10009': false, 'LAB-20019': 1 } });
  await save('MSFT', { profile: { sp500: 1, nasdaq100: false, russell2000: 'false' },
    supplied: { 'LAB-20': 'Technology', 'LAB-21': 'Software', 'LAB-20020': 0 } });
  // Os quatro níveis do GICS: grupo e subindústria só chegam pelo `supplied`, que o importador guarda.
  await save('AMD', { profile: { sector: 'Information Technology', Group: ' Semiconductors & Semiconductor Equipment ' },
    supplied: { 'LAB-21': 'Semiconductors & Semiconductor Equipment', 'LAB-30': 'Semiconductors' } });
  await save('ORCL', { supplied: { 'LAB-29': 'y'.repeat(129), 'LAB-30': ['Systems Software'] }, profile: { sector: 'Information Technology' } });
  await save('SPY', { supplied: { 'LAB-10009': 2 }, profile: { sector: ' ', industry: ['fund'] } });
  await save('XOM', { profile: { sector: 'x'.repeat(129) } });
  await save('NVDA', { symbol: 'AMZN', profile: { sector: 'Technology' } });
  await save('daily-budget', { profile: { sector: 'ignored' } });
  await save('TSLA', { profile: { sector: 'Technology' }, extra: 'x'.repeat(2_000_000) });
  await writeFile(join(directory, 'META.json'), '{');
  assert.deepEqual(await request(route), { status: 200, data: {
    AAPL: { sector: 'Technology', industry: 'Hardware', sp500: 0, nasdaq100: 1, dowJones: 1 },
    MSFT: { sector: 'Technology', industry: 'Software', sp500: 1, nasdaq100: 0, russell2000: 0 },
    AMD: { sector: 'Information Technology', industryGroup: 'Semiconductors & Semiconductor Equipment',
      industry: 'Semiconductors & Semiconductor Equipment', subIndustry: 'Semiconductors' },
    ORCL: { sector: 'Information Technology' },
  } });
  assert.deepEqual((await request(route, 'symbol=AAPL')).data.profile, profile);
  assert.equal((await request(route, 'symbol=TSLA')).status, 502);
});

test('same-origin reads share a bounded TTL without caching individual profile updates', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
  const { save, route } = await prepare(t);
  const readers = await Promise.all([request(route), request(route), request(route)]);
  assert.deepEqual(readers, Array(3).fill({ status: 200, data: {} }));
  await save('AAPL', { profile: { sp500: 1 } });
  assert.deepEqual((await request(route, 'symbol=AAPL')).data.profile, { sp500: 1 });
  const headers = {};
  t.mock.timers.tick(290_000);
  assert.deepEqual((await request(route, 'universe=1', {}, headers)).data, {});
  assert.equal(headers['X-Eagle-History-TTL'], '10000');
  t.mock.timers.tick(10_001);
  assert.deepEqual((await request(route)).data, { AAPL: { sp500: 1 } });
});

test('unconfigured directories are empty and cross-site or mixed requests cannot enumerate snapshots', async () => {
  const route = createMetricInputsRoute('');
  assert.deepEqual(await request(route), { status: 200, data: {} });
  for (const params of ['universe=0', 'universe=1&symbol=AAPL', 'universe=1&universe=1']) {
    assert.equal((await request(route, params)).status, 400);
  }
  assert.equal((await request(route, 'universe=1', { method: 'POST' })).status, 403);
  assert.equal((await request(route, 'universe=1', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
});
