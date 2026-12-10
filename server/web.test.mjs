import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, unlink, rmdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWebServer } from './web.mjs';

const TOKEN = 't'.repeat(48);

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
  const html = '<script type="module" src="/assets/index-Abcdef12.js"></script>';
  await mkdir(assets);
  await writeFile(index, html);
  await writeFile(script, 'export {};');
  t.after(async () => {
    await Promise.all([unlink(index), unlink(script)]);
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
  const local = await listen(t, createWebServer({ distDir, base, token: TOKEN }));

  const home = await fetch(local);
  assert.equal(await home.text(), html);
  assert.equal(home.headers.get('Cache-Control'), 'no-cache');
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
  const local = await listen(t, createWebServer());
  for (const [route, method] of [['chart-history', 'GET'], ['chart-live', 'GET'], ['chart-notice', 'POST']]) {
    const response = await fetch(local + '/api/' + route, { method });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Chart history unavailable' });
  }
});
