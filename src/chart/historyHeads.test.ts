import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { headBatch, resetHeadBatches } from './historyHeads.ts';

const browserFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = browserFetch; resetHeadBatches(); });
const line = (symbol: string, status = 200) => JSON.stringify({ symbol, status, headers: { 'X-Eagle-History-TTL': '1000' } }) + '\t' + JSON.stringify({ symbol }) + '\n';
const ndjson = { 'Content-Type': 'application/x-ndjson' };

/** Answers `heads` with the given response and any other request with the symbol asked. */
function serve(heads: (signal: AbortSignal) => Response | Promise<Response>) {
  const asked: string[] = [];
  globalThis.fetch = (async (path: string, init: RequestInit) => {
    const params = new URL(path, 'http://localhost').searchParams;
    asked.push(params.get('heads') ?? params.get('symbol')!);
    return params.has('heads') ? heads(init.signal!) : Response.json({ symbol: params.get('symbol'), alone: true });
  }) as typeof fetch;
  return asked;
}
const ask = (symbols: string[], signal = new AbortController().signal) => {
  const batch = headBatch(symbols, '1D');
  return symbols.map(symbol => batch.get(symbol, signal));
};

it('gives each series its own response, whatever the order and the cuts of the stream', async () => {
  const text = line('B', 502) + line('A');
  const asked = serve(() => new Response(new ReadableStream({ start(out) {
    for (let i = 0; i < text.length; i += 7) out.enqueue(new TextEncoder().encode(text.slice(i, i + 7)));
    out.close();
  } }), { headers: ndjson }));
  const [a, b] = await Promise.all(ask(['A', 'B']));
  assert.deepEqual([a.status, b.status, a.headers.get('X-Eagle-History-TTL')], [200, 502, '1000']);
  assert.deepEqual([await a.json(), await b.json()], [{ symbol: 'A' }, { symbol: 'B' }]);
  assert.deepEqual(asked, ['A,B']);
});

it('asks one by one, from then on, a server that does not know the batch', async () => {
  const asked = serve(() => Response.json({ error: 'Unsupported symbol' }, { status: 400 }));
  for (const response of await Promise.all(ask(['A', 'B']))) assert.equal((await response.json()).alone, true);
  await Promise.all(ask(['C', 'D']));
  assert.deepEqual(asked, ['A,B', 'A', 'B', 'C', 'D']);
});

it('completes a stream cut halfway with a request for each series it lacked', async () => {
  const asked = serve(() => new Response(line('A') + line('B').slice(0, 9), { headers: ndjson }));
  const answers = await Promise.all(ask(['A', 'B', 'C']));
  assert.deepEqual(await Promise.all(answers.map(answer => answer.json())), [{ symbol: 'A' }, { symbol: 'B', alone: true }, { symbol: 'C', alone: true }]);
  assert.deepEqual(asked, ['A,B,C', 'B', 'C']);
});

it('a failing service or connection answers every series once, without a storm of requests', async () => {
  let asked = serve(() => new Response('{"reason":"down"}', { status: 503 }));
  for (const response of await Promise.all(ask(['A', 'B']))) assert.deepEqual([response.status, await response.json()], [503, { reason: 'down' }]);
  assert.deepEqual(asked, ['A,B']);
  asked = serve(() => Promise.reject(new TypeError('Failed to fetch')));
  for (const result of await Promise.allSettled(ask(['A', 'B']))) assert.equal(result.status, 'rejected');
  assert.deepEqual(asked, ['A,B']);
});

it('withdraws only the series nobody waits for, and the request with the last of them', async () => {
  let signal: AbortSignal | undefined;
  serve(held => { signal = held; return new Promise((_, reject) => held.addEventListener('abort', () => reject(held.reason))); });
  const batch = headBatch(['A', 'B'], '1D'), first = new AbortController(), second = new AbortController();
  const a = batch.get('A', first.signal), b = batch.get('B', second.signal);
  await new Promise(done => setTimeout(done));
  first.abort();
  await assert.rejects(a, { name: 'AbortError' });
  assert.equal(signal!.aborted, false);
  second.abort();
  await assert.rejects(b, { name: 'AbortError' });
  assert.equal(signal!.aborted, true);
});
