import { byLabel, cleanup, click, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act } from 'react';
import { useChartHistory } from './historyPilot.ts';
import type { HistoryInterval } from './historyPilot.ts';

const bar = { time: 1, open: 10, high: 11, low: 9, close: 10.5, volume: 100 };
const batch = JSON.stringify({ AAPL: [bar, { ...bar, time: 2 }], MSFT: [bar] });

function Chart({ name, interval }: { name: string; interval: HistoryInterval }) {
  const history = useChartHistory(interval);
  return <div aria-label={name}>
    {history.bars ? `${history.bars.AAPL.length} AAPL bars` : history.error ? 'Could not load historical bars' : 'Loading'}
    {history.error && <button type="button" aria-label={'Retry ' + name} onClick={history.retry}>Retry</button>}
  </div>;
}

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); });

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
});

describe('chart history', () => {
  it('recovers every chart on the interval with one request when one of them retries', async () => {
    const calls: string[] = [];
    let dailyUp = false;
    mock.method(globalThis, 'fetch', async (url: string) => {
      const interval = new URL(url, 'http://localhost').searchParams.get('interval')!;
      calls.push(interval);
      if (interval === '1D' && dailyUp) {
        return new Response(batch, { status: 200, headers: { 'Content-Type': 'application/json', 'X-Eagle-History-TTL': '600000' } });
      }
      return new Response('{"error":"Chart history unavailable"}', { status: 502 });
    });

    await render(<>
      <Chart name="Chart A" interval="1D" />
      <Chart name="Chart B" interval="1D" />
      <Chart name="Chart C" interval="1h" />
    </>);
    await settle();
    for (const name of ['Chart A', 'Chart B', 'Chart C']) assert.match(byLabel(name).textContent!, /Could not load/, name);
    assert.deepEqual(calls.sort(), ['1D', '1h'], 'charts on the same interval share the failed request');

    dailyUp = true;
    await click(byLabel('Retry Chart A'));
    await settle();
    assert.equal(byLabel('Chart A').textContent, '2 AAPL bars');
    assert.equal(byLabel('Chart B').textContent, '2 AAPL bars', 'chart B recovers without its own Retry');
    assert.match(byLabel('Chart C').textContent!, /Could not load/, 'another interval is not affected');
    assert.deepEqual(calls.filter(interval => interval === '1D'), ['1D', '1D'], 'one request for the retry');
    assert.equal(calls.length, 3);
  });
});
