import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyMarketServices } from '../scripts/verify-market-services.mjs';
import { HISTORY_INITIAL_BARS } from '../src/chart/historyUniverse.ts';

const env = {
  EAGLE_WEB_URL: 'https://web.test',
  EAGLE_HISTORY_REMOTE_URL: 'https://history.test', EAGLE_HISTORY_TOKEN: 'history-access',
  EAGLE_METRICS_REMOTE_URL: 'https://metrics.test', EAGLE_METRICS_REMOTE_TOKEN: 'metrics-access',
};

const jwt = patch => 'example.' + Buffer.from(JSON.stringify({
  role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600,
  sub: crypto.randomUUID(), session_id: crypto.randomUUID(), ...patch,
})).toString('base64url') + '.signature';
const sessionToken = jwt();
function setup({ directory = { AAPL: { sector: 'Technology' } }, old = false, batchRevision = 0, ttl = '60000', cache = 'hit',
  anonymous = 401, denied = false, policy = 'private, no-store' } = {}) {
  const calls = [];
  const session = '2026-12-18';
  const request = async (url, options) => {
    calls.push([url.hostname, options.headers.Authorization, options.method, options.redirect]);
    if (!options.headers.Authorization) return new Response(null, { status: anonymous, headers: { 'WWW-Authenticate': 'Bearer' } });
    if (denied) return new Response(null, { status: 403 });
    const json = data => Response.json(data, { headers: { 'X-Eagle-History-TTL': ttl, 'X-Eagle-History-Cache': cache, 'Cache-Control': policy } });
    if (url.searchParams.has('symbol')) return json({
      session, complete: true, symbol: 'AAPL', interval: '1D',
      bars: Array.from({ length: HISTORY_INITIAL_BARS['1D'] }, (_, i) =>
        ({ close: 100, time: Date.parse(session) / 1000 - (HISTORY_INITIAL_BARS['1D'] - 1 - i) * 86400 })),
    });
    if (old) return Response.json({ error: 'Unsupported symbol' }, { status: 400 });
    if (url.searchParams.has('universe')) return json(directory);
    return json({ rows: ['AAPL', 'MSFT'].map(symbol => ({
      symbol, asOf: session, revision: batchRevision, values: { price: 100, sma9: 99, sma50: 98, rsi14: 52 },
    })) });
  };
  return { calls, request };
}

test('readiness checks isolate credentials per service and do not forward them to the website', async () => {
  for (const [target, count, auth] of [['history', 2, 'Bearer history-access'], ['metrics', 1, 'Bearer metrics-access']]) {
    const { request, calls } = setup();
    const result = await verifyMarketServices(target, env, request);
    assert.ok(result.ok);
    assert.deepEqual(calls, Array(count).fill([target + '.test', auth, 'GET', 'error']));
    assert.doesNotMatch(JSON.stringify(result), /-access/);
  }
  await assert.rejects(verifyMarketServices('history', { ...env, EAGLE_HISTORY_REMOTE_URL: 'http://remote.test' }));
});

test('private web needs a Bearer challenge and a valid session for each route', async () => {
  const { request, calls } = setup();
  for (const invalid of [undefined, 'password', 'not.a.jwt', 'a.b.c\nheader', 'a.b.' + 'x'.repeat(12288),
    jwt({ exp: 0 }), jwt({ role: 'service_role' }), jwt({ is_anonymous: true }), jwt({ sub: null }), sessionToken]) {
    await assert.rejects(verifyMarketServices('web', { ...env, EAGLE_HISTORY_TOKEN: sessionToken }, request, invalid));
  }
  assert.equal(calls.length, 0);
  const result = await verifyMarketServices('web', env, request, sessionToken);
  assert.ok(result.ok);
  assert.deepEqual(calls, Array(3).fill([
    ['web.test', undefined, 'GET', 'error'], ['web.test', 'Bearer ' + sessionToken, 'GET', 'error'],
  ]).flat());
  assert.doesNotMatch(JSON.stringify(result), /example\.|-access/);
  for (const failure of [{ anonymous: 200 }, { anonymous: 503 }, { denied: true }, { policy: 'public' }]) {
    const attempt = setup(failure);
    const report = await verifyMarketServices('web', env, attempt.request, sessionToken);
    assert.equal(report.ok, false);
    if (failure.anonymous) assert.ok(attempt.calls.every(([, token]) => token === undefined));
  }
});

test('readiness fails on legacy endpoints, mismatched revisions, an empty directory or a just-expired session', async () => {
  for (const failure of [{ old: true }, { batchRevision: 1 }, { directory: {} }, { ttl: '0' }, { cache: 'stale' }]) {
    const { request } = setup(failure);
    const result = await verifyMarketServices('web', env, request, sessionToken);
    assert.equal(result.ok, false);
    if (failure.old) assert.deepEqual(result.checks.map(item => item.status), [200, 400, 400]);
  }
});
