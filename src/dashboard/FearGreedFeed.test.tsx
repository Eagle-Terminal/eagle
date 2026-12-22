import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import '../../test/historyPilotEnv.mjs';
import { byLabel, cleanup, render } from '../../test/render.mjs';
import snapshots from '../../server/researchSnapshots.json' with { type: 'json' };
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { FearGreed } from './FearGreed.tsx';

const route = '/api/research?feed=fear-greed';
const index = snapshots['fear-greed'];

afterEach(async () => {
  await cleanup();
  setAccessTokenProvider(null);
});

for (const reason of ['unavailable', 'snapshot']) {
  test('Fear & Greed reads the public index without credentials on ' + reason, async t => {
    const token = t.mock.fn(async () => 'current');
    setAccessTokenProvider(token);
    const calls: { url: string; options: RequestInit }[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      calls.push({ url, options });
      if (url === route) return reason === 'snapshot'
        ? Response.json({ ...index, series: index.series.slice(0, -3), snapshot: true })
        : new Response(null, { status: 503 });
      return Response.json({ dates: index.series.map(day => day.date), values: index.series.map(day => day.score) });
    });

    await render(<FearGreed />);
    assert.deepEqual(calls.map(call => call.url), [route, 'https://feargreedflow.com/api/fear-greed']);
    assert.equal(token.mock.callCount(), 1);
    assert.equal(new Headers(calls[0].options.headers).get('authorization'), 'Bearer current');
    const { headers, credentials, referrerPolicy, redirect } = calls[1].options;
    assert.equal(headers, undefined);
    assert.equal(credentials, 'omit');
    assert.equal(referrerPolicy, 'no-referrer');
    assert.equal(redirect, 'error');
    const latest = byLabel('CNN Fear & Greed Index').querySelector('time');
    assert.equal(latest?.dateTime, index.series.at(-1)?.date);
  });
}

for (const status of [401, 403]) {
  test('Fear & Greed respects a ' + status + ' denial without trying the public index', async t => {
    setAccessTokenProvider(async () => 'current');
    const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status }));
    const { container } = await render(<FearGreed />);
    assert.equal(request.mock.callCount(), 1);
    assert.match(container.textContent!, /No Fear & Greed readings/);
  });
}
