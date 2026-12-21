import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, unlink, rmdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createAccessGate } from './access.mjs';
import { createWebServer } from './web.mjs';

const TOKEN = 't'.repeat(48);
const localAccess = () => createAccessGate({ EAGLE_ACCESS_ENV: 'local' });

async function listen(t, server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('the built site serves assets and forwards only the chart routes to the history service', async t => {
  const distDir = await mkdtemp(join(tmpdir(), 'eagle-web-'));
  const assets = join(distDir, 'assets');
  const index = join(distDir, 'index.html');
  const script = join(assets, 'index-Abcdef12.js');
  const editorFont = join(assets, 'codicon-Abcdef12.ttf');
  const engine = join(assets, 'quickjs-Abcdef12.wasm');
  const html = '<script type="module" src="/assets/index-Abcdef12.js"></script>';
  await mkdir(assets);
  await writeFile(index, html);
  await writeFile(script, 'export {};');
  await writeFile(editorFont, 'editor icons');
  await writeFile(engine, new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
  t.after(async () => {
    await Promise.all([unlink(index), unlink(script), unlink(editorFont), unlink(engine)]);
    await rmdir(assets);
    await rmdir(distDir);
  });

  const requests = [];
  const service = createServer(async (req, res) => {
    requests.push([req.method, req.url, req.headers.authorization]);
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return res.writeHead(401).end();
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/api/chart-history')) {
      if (req.url.includes('symbol=MSFT')) return res.writeHead(404).end('{"reason":"no-bars"}');
      return res.end('{"bars":[]}');
    }
    if (req.url.startsWith('/api/chart-live')) return res.end('{"symbols":{}}');
    for await (const _chunk of req) { /* Drain the notice. */ }
    return res.writeHead(202).end('{}');
  });
  const base = await listen(t, service);
  const local = await listen(t, createWebServer({ distDir, base, token: TOKEN, access: localAccess() }));

  const home = await fetch(local);
  assert.equal(await home.text(), html);
  assert.equal(home.headers.get('Cache-Control'), 'no-cache');
  const font = await fetch(local + '/assets/codicon-Abcdef12.ttf');
  assert.equal(font.headers.get('Content-Type'), 'font/ttf');
  assert.equal(await font.text(), 'editor icons');
  const wasm = await fetch(local + '/assets/quickjs-Abcdef12.wasm');
  assert.equal(wasm.headers.get('Content-Type'), 'application/wasm');
  await WebAssembly.compileStreaming(wasm);
  assert.match((await fetch(local + '/assets/index-Abcdef12.js', { method: 'HEAD' })).headers.get('Cache-Control'), /immutable/);
  assert.equal((await fetch(local + '/assets/missing.js')).status, 404);
  assert.equal((await fetch(local + '/stats')).status, 404);

  const history = await fetch(local + '/api/chart-history?symbol=AAPL&interval=30m');
  assert.deepEqual(await history.json(), { bars: [] });
  assert.equal(history.headers.get('Authorization'), null);
  const empty = await fetch(local + '/api/chart-history?symbol=MSFT&interval=1D');
  assert.equal(empty.status, 404);
  assert.equal((await empty.json()).reason, 'no-bars');
  assert.deepEqual(await (await fetch(local + '/api/chart-live?symbols=AAPL')).json(), { symbols: {} });
  assert.equal((await fetch(local + '/api/chart-notice', { method: 'POST', body: '{}' })).status, 202);
  assert.deepEqual(requests.map(([method, path]) => [method, path]), [
    ['GET', '/api/chart-history?symbol=AAPL&interval=30m'],
    ['GET', '/api/chart-history?symbol=MSFT&interval=1D'],
    ['GET', '/api/chart-live?symbols=AAPL'],
    ['POST', '/api/chart-notice'],
  ]);
  assert.ok(requests.every(([, , header]) => header === 'Bearer ' + TOKEN));
});

test('missing history configuration answers with JSON unavailable on each chart route', async t => {
  const local = await listen(t, createWebServer({ access: localAccess() }));
  for (const [route, method] of [['chart-history', 'GET'], ['chart-live', 'GET'], ['chart-notice', 'POST']]) {
    const response = await fetch(local + '/api/' + route, { method });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Chart history unavailable' });
  }
});

test('the web server routes production fundamentals to the metrics service and candles to the history service', async t => {
  const calls = [];
  const upstream = (service, body) => createServer((req, res) => {
    calls.push([service, req.url, req.headers.authorization]);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  });
  const metricsToken = 'm'.repeat(48);
  const base = await listen(t, upstream('history', { bars: [] }));
  const metricsBase = await listen(t, upstream('metrics', { profile: { name: 'Apple' } }));
  const previous = [process.env.EAGLE_METRICS_REMOTE_URL, process.env.EAGLE_METRICS_REMOTE_TOKEN];
  process.env.EAGLE_METRICS_REMOTE_URL = metricsBase;
  process.env.EAGLE_METRICS_REMOTE_TOKEN = metricsToken;
  t.after(() => ['EAGLE_METRICS_REMOTE_URL', 'EAGLE_METRICS_REMOTE_TOKEN'].forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  const local = await listen(t, createWebServer({ base, token: TOKEN, access: localAccess() }));
  assert.deepEqual(await (await fetch(local + '/api/metric-inputs?symbol=AAPL')).json(), { profile: { name: 'Apple' } });
  assert.deepEqual(await (await fetch(local + '/api/chart-history?symbol=AAPL&interval=1D')).json(), { bars: [] });
  assert.deepEqual(calls, [
    ['metrics', '/api/metric-inputs?symbol=AAPL', 'Bearer ' + metricsToken],
    ['history', '/api/chart-history?symbol=AAPL&interval=1D', 'Bearer ' + TOKEN],
  ]);
});

test('a malformed market environment cannot disable authentication or redirect metrics to history', async t => {
  const calls = [];
  const upstream = await listen(t, createServer((req, res) => {
    calls.push(req.url);
    res.end('{"bars":[]}');
  }));
  const previous = process.env;
  t.after(() => { process.env = previous; });
  const warnings = [];
  t.mock.method(console, 'warn', message => warnings.push(message));
  t.mock.method(console, 'error', () => {});
  process.env = { EAGLE_HISTORY_REMOTE_URL: 'https://private-value@invalid.test', EAGLE_HISTORY_TOKEN: TOKEN };
  const { createApiHandler } = await import('../api/[route].js?invalid-history');
  const gate = {
    handle(_req, res) { res.writeHead(401).end(); },
    allowData: () => true,
  };
  const api = await listen(t, createServer(createApiHandler(gate)));
  assert.equal((await fetch(api + '/api/access?route=access')).status, 401);
  assert.equal((await fetch(api + '/api/chart-history?symbol=AAPL&interval=1D')).status, 503);
  process.env = { EAGLE_METRICS_REMOTE_URL: upstream };
  const web = await listen(t, createWebServer({ base: upstream, token: TOKEN, access: localAccess() }));
  assert.equal((await fetch(web + '/api/metric-inputs?universe=1')).status, 503);
  assert.equal((await fetch(web + '/api/chart-history?symbol=AAPL&interval=1D')).status, 200);
  assert.deepEqual(calls, ['/api/chart-history?symbol=AAPL&interval=1D']);
  assert.equal(warnings.length, 2);
  assert.doesNotMatch(warnings.join(' '), /private-value|tttttt/);
});

test('the Vercel function serves the same history, live and notice routes', async t => {
  const requests = [];
  const upstream = await listen(t, createServer(async (req, res) => {
    requests.push([req.method, req.url, req.headers.authorization]);
    if (req.method === 'POST') {
      const body = [];
      for await (const chunk of req) body.push(chunk);
      assert.equal(Buffer.concat(body).toString(), '{}');
      return res.writeHead(202).end('{}');
    }
    res.setHeader('X-Eagle-History-Cache', 'stored');
    return res.end('{"bars":[]}');
  }));
  const env = {
    EAGLE_HISTORY_REMOTE_URL: upstream, EAGLE_HISTORY_TOKEN: TOKEN,
    EAGLE_METRICS_REMOTE_URL: upstream, EAGLE_METRICS_REMOTE_TOKEN: TOKEN,
  };
  const previous = Object.keys(env).map(key => [key, process.env[key]]);
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  t.mock.method(console, 'error', () => {});
  const { createApiHandler } = await import('../api/[route].js');
  const handler = createApiHandler(localAccess());
  const preview = await listen(t, createServer(handler));
  const history = await fetch(preview + '/api/chart-history?symbol=AAPL&interval=30m');
  assert.equal(history.status, 200);
  assert.equal(history.headers.get('X-Eagle-History-Cache'), 'stored');
  assert.equal(history.headers.get('Authorization'), null);
  const live = await fetch(preview + '/api/chart-live?symbols=AAPL');
  assert.equal(live.status, 200);
  const notice = await fetch(preview + '/api/chart-notice', { method: 'POST', body: '{}' });
  assert.equal(notice.status, 202);
  assert.equal((await fetch(preview + '/api/anything-else')).status, 404);
  assert.deepEqual(requests, [
    ['GET', '/api/chart-history?symbol=AAPL&interval=30m', 'Bearer ' + TOKEN],
    ['GET', '/api/chart-live?symbols=AAPL', 'Bearer ' + TOKEN],
    ['POST', '/api/chart-notice', 'Bearer ' + TOKEN],
  ]);

  await t.test('Vercel path parameters stay out of strict batch and profile queries', async () => {
    const start = requests.length;
    const batch = '/api/chart-history?symbols=AAPL,MSFT&interval=1D&fields=price,sma50';
    const directory = '/api/metric-inputs?universe=1';
    for (const [path, name] of [[batch, 'chart-history'], [directory, 'metric-inputs']]) {
      const routed = path + '&route=' + name;
      assert.equal((await fetch(preview + routed)).status, 200);
      assert.equal((await fetch(preview + path + '&route=other')).status, 400);
      assert.equal((await fetch(preview + routed + '&route=' + name)).status, 400);
      assert.equal((await fetch(preview + routed + '&extra=1')).status, 400);
    }
    assert.deepEqual(requests.slice(start), [
      ['GET', '/api/chart-history?symbols=AAPL%2CMSFT&interval=1D&fields=price%2Csma50', 'Bearer ' + TOKEN],
      ['GET', directory, 'Bearer ' + TOKEN],
    ]);
  });
});
