import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { act } from 'react';
import { cleanup, render } from '../../test/render.mjs';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { usePanelFeed } from './usePanelFeed.ts';

const originalFetch = globalThis.fetch;
let calls: number, answer: () => Response, feed: ReturnType<typeof usePanelFeed<{ n: number }>>;
const valid = (value: unknown): value is { n: number } => typeof (value as { n?: unknown })?.n === 'number';
const url = '/api/research?feed=test';
function Panel() { feed = usePanelFeed(url, valid, 60_000); return null; }
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  setAccessTokenProvider(async () => 'token');
  calls = 0;
  answer = () => Response.json({ n: calls });
  globalThis.fetch = (async () => { calls++; return answer(); }) as typeof fetch;
});
afterEach(async () => { await cleanup(); mock.timers.reset(); globalThis.fetch = originalFetch; setAccessTokenProvider(null); });

test('reopening a dashboard reuses a recent answer and keeps its original refresh time', async () => {
  const first = await render(<Panel />); await settle();
  assert.deepEqual([calls, feed.status, feed.data?.n], [1, 'ready', 1]);
  await first.unmount();
  mock.timers.tick(40_000);
  await render(<Panel />); await settle();
  assert.deepEqual([calls, feed.status, feed.data?.n], [1, 'ready', 1]);
  await act(async () => mock.timers.tick(20_000)); await settle();
  assert.deepEqual([calls, feed.data?.n], [2, 2], 'refreshed one minute after the answer, not after reopening');
});

test('an old answer, a stale one, a failure, a retry and another session all ask again', async () => {
  const visit = async () => { const view = await render(<Panel />); await settle(); return view; };
  await (await visit()).unmount();
  mock.timers.tick(60_000);
  await (await visit()).unmount();
  assert.equal(calls, 2);
  setAccessTokenProvider(async () => 'someone else');
  answer = () => Response.json({ n: calls, stale: true });
  await (await visit()).unmount();
  assert.equal(calls, 3);
  answer = () => new Response(null, { status: 502 });
  await (await visit()).unmount();
  assert.equal(calls, 4);
  answer = () => Response.json({ n: calls });
  await visit();
  assert.equal(calls, 5);
  await act(async () => feed.retry()); await settle();
  assert.equal(calls, 6);
});

test('an answer whose body arrives after the account changed is not reused by the next one', async () => {
  let deliver!: (value: unknown) => void;
  answer = () => Object.assign(Response.json({}), { json: () => new Promise(done => { deliver = done; }) });
  const first = await render(<Panel />); await settle();
  setAccessTokenProvider(async () => 'someone else');
  deliver({ n: 1 }); await settle();
  await first.unmount();
  answer = () => Response.json({ n: calls });
  await render(<Panel />); await settle();
  assert.deepEqual([calls, feed.data?.n], [2, 2]);
});
