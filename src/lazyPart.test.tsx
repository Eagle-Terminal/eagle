import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, Suspense } from 'react';
import { cleanup, render } from '../test/render.mjs';
import { lazyPart, preloadParts } from './lazyPart.tsx';

afterEach(cleanup);
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });

test('a part that cannot be fetched is replaced by a notice and leaves the rest of the page alone', async () => {
  const Good = lazyPart(async () => ({ Good: ({ name }: { name: string }) => <b>{name}</b> }), 'Good');
  const Lost = lazyPart(async (): Promise<{ Lost: () => null }> => { throw new TypeError('Failed to fetch'); }, 'Lost');
  const { container } = await render(<><i>page</i><Suspense><Good name="ready" /></Suspense><Suspense><Lost /></Suspense></>);
  await settle();
  assert.equal(container.querySelector('i')!.textContent, 'page');
  assert.equal(container.querySelector('b')!.textContent, 'ready');
  assert.match(container.querySelector('[role="alert"]')!.textContent!, /Reload the page/);
});

test('idle time fetches every part once, one after another, and stops when the page goes away', async () => {
  const queue: (() => void)[] = [], loaded: string[] = [];
  Object.assign(globalThis, { requestIdleCallback: (run: () => void) => queue.push(run), cancelIdleCallback: () => { queue.length = 0; } });
  try {
    lazyPart(async () => { loaded.push('a'); return { A: () => null }; }, 'A');
    lazyPart(async () => { loaded.push('b'); throw new Error('offline'); }, 'B' as never);
    lazyPart(async () => { loaded.push('c'); return { C: () => null }; }, 'C');
    const stop = preloadParts()!;
    while (queue.length) { queue.shift()!(); assert.ok(queue.length === 0); await settle(); }
    assert.deepEqual(loaded, ['a', 'b', 'c']);
    const again = preloadParts()!;
    again(); stop();
    assert.equal(queue.length, 0);
  } finally { Reflect.deleteProperty(globalThis, 'requestIdleCallback'); Reflect.deleteProperty(globalThis, 'cancelIdleCallback'); }
});
