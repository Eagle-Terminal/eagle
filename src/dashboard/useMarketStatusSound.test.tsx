import '../../test/dom.mjs';
import { render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { act, useState } from 'react';
import { useMarketStatusSound } from './useMarketStatusSound.ts';
import type { MarketId } from './marketSessions.ts';

test('plays three strikes at each transition of the same market while sound is enabled', async () => {
  const starts: number[] = [];
  let contexts = 0;
  let closed = 0;
  const previous = Object.getOwnPropertyDescriptor(window, 'AudioContext');

  class AudioStub {
    currentTime = 0;
    state = 'running';
    destination = {};
    constructor() { contexts++; }
    close = async () => { closed++; };
    createOscillator() {
      return { frequency: { value: 0 }, connect() {}, disconnect() {}, stop() {}, start(time: number) { starts.push(time); } };
    }
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
    }
  }

  type State = { market: MarketId; open?: boolean; enabled: boolean };
  let update!: (state: State) => void;
  function Harness() {
    const [state, setState] = useState<State>({ market: 'us', open: false, enabled: true });
    update = setState;
    useMarketStatusSound(state.market, state.open, state.enabled);
    return null;
  }

  Object.defineProperty(window, 'AudioContext', { configurable: true, value: AudioStub });
  const app = await render(<Harness />);
  try {
    assert.equal(contexts, 0);
    window.dispatchEvent(new window.Event('pointerup'));
    assert.equal(contexts, 1);
    assert.deepEqual(starts, []);
    const set = (market: MarketId, open: boolean | undefined, enabled = true) => act(async () => update({ market, open, enabled }));
    await set('us', true);
    assert.deepEqual([...new Set(starts)].map(time => Math.round(time * 100)), [1, 16, 31]);
    assert.equal(starts.length, 9);
    await set('us', true);
    assert.equal(starts.length, 9);
    await set('us', false);
    assert.equal(starts.length, 18);
    await set('asia', true);
    await set('asia', undefined);
    await set('asia', false);
    await set('asia', true, false);
    await set('asia', true);
    assert.equal(starts.length, 18);
    assert.equal(closed, 1);
  } finally {
    await app.unmount();
    if (previous) Object.defineProperty(window, 'AudioContext', previous);
    else Reflect.deleteProperty(window, 'AudioContext');
  }
});
