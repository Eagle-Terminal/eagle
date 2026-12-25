import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, Suspense, useState } from 'react';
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

test('a part already fetched opens without the loading notice, and one that waited keeps its state', async () => {
  let mounts = 0;
  const load = async () => ({ Count: ({ step }: { step: number }) => { const [id] = useState(() => ++mounts); return <b>{id}:{step}</b>; } });
  const Count = lazyPart(load, 'Count');
  let fallbacks = 0;
  const Notice = () => { fallbacks++; return <i>Loading</i>; };
  let next!: (step: number) => void;
  const Host = ({ first }: { first: number }) => { const [step, setStep] = useState(first); next = setStep; return <Suspense fallback={<Notice />}><Count step={step} /></Suspense>; };
  const waited = await render(<Host first={1} />);
  await settle();
  const id = waited.container.querySelector('b')!.textContent!.split(':')[0], seen = fallbacks;
  assert.equal(seen > 0, true);
  await act(async () => next(2));
  assert.equal(waited.container.querySelector('b')!.textContent, id + ':2');
  const { container } = await render(<Host first={3} />);
  assert.match(container.querySelector('b')!.textContent!, /:3$/);
  assert.equal(fallbacks, seen);
});
