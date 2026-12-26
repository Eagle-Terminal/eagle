// Partial failures, the closed window of the stocks and the retry of a request still out (liveSession.ts).
import '../../test/historyPilotEnv.mjs';
import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act } from 'react';
import { configureLiveSessions, liveStatus, refreshLiveSessions, retryLiveSession, useLiveSessions } from './liveSession.ts';

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
});

function Live({ symbols }: { symbols: string[] }) {
  useLiveSessions(symbols);
  return null;
}
const pause = (ms = 0) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

/** Answers every request with `answer`; returns the symbols asked. */
function service(answer: () => object) {
  const calls: string[] = [];
  mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(new URL(url, 'http://localhost').searchParams.get('symbols')!);
    return Response.json(answer());
  });
  return calls;
}

describe('availability of the sessions in progress', () => {
  it('fails only the symbols the service lists, and keeps the others', async () => {
    service(() => ({ session: '2026-12-24', symbols: {}, failedSymbols: ['AAPL'] }));
    await render(<Live symbols={['AAPL', 'MSFT']} />);
    await pause(10);
    assert.deepEqual([liveStatus('AAPL'), liveStatus('MSFT')], ['failed', 'none']);
  });

  it('asks for no stock while closed, keeps asking for pairs, and wakes at the boundary', async () => {
    let closed = true;
    const calls = service(() => closed ? { session: null, symbols: {}, nextSessionInMs: 200 } : { session: '2026-12-28', symbols: {} });
    const view = await render(<Live symbols={['AAPL']} />);
    await pause(10);
    await view.unmount();
    await render(<Live symbols={['AAPL', 'MSFT', 'BTC/USD']} />);
    await pause(10);
    await act(() => refreshLiveSessions());
    assert.deepEqual(calls, ['AAPL', 'BTC/USD', 'BTC/USD']);
    assert.equal(liveStatus('MSFT'), 'none');
    closed = false;
    await pause(300);
    assert.deepEqual(calls.slice(3), ['AAPL,MSFT']);
  });

  it('a retry asks anew for a symbol still pending', async () => {
    let asked = 0;
    mock.method(globalThis, 'fetch', () => ++asked === 1 ? new Promise<Response>(() => {}) :
      Promise.resolve(Response.json({ session: null, symbols: {} })));
    await render(<Live symbols={['AAPL']} />);
    await pause(10);
    await act(async () => retryLiveSession('AAPL'));
    assert.equal(asked, 1);
    await act(async () => retryLiveSession('AAPL', true));
    await pause(10);
    assert.deepEqual([asked, liveStatus('AAPL')], [2, 'none']);
  });
});
