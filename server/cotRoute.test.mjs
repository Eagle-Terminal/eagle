import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCotRoute } from './cotRoute.mjs';

const row = {
  cftc_contract_market_code: '088691',
  market_and_exchange_names: 'GOLD - COMMODITY EXCHANGE INC.',
  report_date_as_yyyy_mm_dd: '2026-12-08T00:00:00',
  comm_positions_long_all: '100', comm_positions_short_all: '90',
  noncomm_positions_long_all: '250', noncomm_positions_short_all: '290',
  nonrept_positions_long_all: '40', nonrept_positions_short_all: '10',
};

test('CFTC catalog and market routes return real-source fields and keep the release cached', async () => {
  const calls = [];
  const route = createCotRoute(async url => {
    calls.push(url.searchParams.get('$where') ?? '');
    return Response.json([row]);
  });
  async function get(url) {
    let response;
    await route({ method: 'GET', url, headers: {} }, {
      writeHead(status) { response = { status }; return this; },
      end(text) { response.body = JSON.parse(text); },
    });
    return response;
  }
  assert.equal((await get('/api/cot?market=abc')).status, 400);
  assert.equal((await get('/api/cot?market=999999')).status, 404);
  assert.equal(calls.length, 2, 'unknown contracts do not trigger a history request');
  const list = await get('/api/cot');
  assert.deepEqual(list.body, { contracts: [{ id: row.cftc_contract_market_code, name: row.market_and_exchange_names }] });
  const report = await get('/api/cot?market=088691');
  assert.equal(report.status, 200);
  assert.deepEqual(report.body.reports, [{ date: '2026-12-08', positions: {
    commercial: { long: 100, short: 90 }, noncommercial: { long: 250, short: 290 },
    nonreportable: { long: 40, short: 10 },
  } }]);
  assert.deepEqual(await get('/api/cot?market=088691'), report);
  assert.equal(calls.length, 3);
});
