import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import '../../test/historyPilotEnv.mjs';
import { act } from 'react';
import { render } from '../../test/render.mjs';
import { resetHeadBatches } from './historyHeads.ts';
import { configureHistoryCache, historyCacheStats, useChartHistory, useHistorySeries } from './historyPilot.ts';
import { HISTORY_SEARCH, isHistorySeries } from './historyUniverse.ts';

const SYMBOLS = HISTORY_SEARCH.map(item => item.ticker).filter(ticker => isHistorySeries(ticker, '1D')).slice(0, 100);
const browserFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = browserFetch; configureHistoryCache({ reset: true }); resetHeadBatches(); });
const wait = (ms: number) => act(async () => { await new Promise(done => setTimeout(done, ms)); });
// Each symbol has a price of its own, so bars of one asset shown under another are caught.
const priceOf = (symbol: string) => 10 + SYMBOLS.indexOf(symbol);
const barsOf = (symbol: string, count = 500) => Array.from({ length: count }, (_, i) => ({ time: 1_700_000_000 + i * 86_400, open: priceOf(symbol),
  high: priceOf(symbol) + 1, low: priceOf(symbol) - 1, close: priceOf(symbol), volume: 1 }));
const body = (symbol: string) => JSON.stringify({ symbol, interval: '1D', session: '2026-12-24', complete: true, bars: barsOf(symbol) });

/** Answers batches line by line, `pace` ms apart; `held` symbols wait for release(). */
function service({ pace = 0, held = [] as string[], broken = [] as string[] } = {}) {
  const batches: string[][] = [], singles: string[] = [];
  let release = () => {};
  const released = new Promise<void>(done => { release = done; });
  globalThis.fetch = (async (path: string) => {
    const params = new URL(path, 'http://localhost').searchParams;
    if (!params.has('heads')) { const symbol = params.get('symbol')!; singles.push(symbol); return new Response(body(symbol), { headers: { 'X-Eagle-History-TTL': '3600000' } }); }
    const symbols = params.get('heads')!.split(',');
    batches.push(symbols);
    return new Response(new ReadableStream({ async start(out) {
      const send = (symbol: string) => out.enqueue(new TextEncoder().encode(JSON.stringify({ symbol, status: broken.includes(symbol) ? 502 : 200, headers: { 'X-Eagle-History-TTL': '3600000' } }) +
        '\t' + (broken.includes(symbol) ? '{"reason":"timeout"}' : body(symbol)) + '\n'));
      for (const symbol of symbols.filter(item => !held.includes(item))) { if (pace) await new Promise(done => setTimeout(done, pace)); send(symbol); }
      if (symbols.some(item => held.includes(item))) { await released; for (const symbol of symbols.filter(item => held.includes(item))) send(symbol); }
      out.close();
    } }), { headers: { 'Content-Type': 'application/x-ndjson' } });
  }) as typeof fetch;
  return { batches, singles, release };
}

let shown: ReturnType<typeof useHistorySeries>, renders = 0;
function List({ symbols }: { symbols: readonly string[] }) { renders++; shown = useHistorySeries(symbols, '1D', 4, 260); return null; }
function correct(symbols: readonly string[]) {
  for (const symbol of symbols) assert.equal(shown.bars[symbol]?.at(-1)?.close, priceOf(symbol), symbol);
}

describe('a dashboard of many assets', () => {
  it('asks for 100 series in four requests, each with its own bars, and renders in groups', async () => {
    const { batches, singles } = service({ pace: 4 });
    renders = 0;
    const view = await render(<List symbols={SYMBOLS} />);
    for (let i = 0; i < 40 && Object.keys(shown.bars).length < 100; i++) await wait(50);
    await wait(150);
    correct(SYMBOLS);
    assert.deepEqual([batches.length, batches.flat().length, singles.length], [4, 100, 0]);
    assert.ok(renders <= 25, `${renders} renders for 100 series`);
    assert.equal(shown.error, false);
    await view.unmount();
  });

  it('coming back asks for nothing: all of it stays within the limit of bars', async () => {
    const { batches, singles } = service();
    const view = await render(<List symbols={SYMBOLS} />);
    await wait(300);
    await view.unmount();
    await wait(0);
    assert.deepEqual([historyCacheStats().series, historyCacheStats().bars, historyCacheStats().evictions], [100, 50_000, 0]);
    const back = await render(<List symbols={SYMBOLS} />);
    correct(SYMBOLS);
    await wait(50);
    assert.deepEqual([batches.length, singles.length], [4, 0]);
    await back.unmount();
  });

  it('never holds more bars than before, however many series', async () => {
    service();
    configureHistoryCache({ maxBars: 20_000, reset: true });
    const view = await render(<List symbols={SYMBOLS} />);
    await wait(300);
    await view.unmount();
    await wait(0);
    assert.ok(historyCacheStats().bars <= 20_000, String(historyCacheStats().bars));
  });

  it('a slow and a failed series hold back no other, and only the failed one is reported', async () => {
    const [slow, broken] = SYMBOLS;
    const { batches, release } = service({ held: [slow], broken: [broken] });
    const view = await render(<List symbols={SYMBOLS} />);
    await wait(300);
    correct(SYMBOLS.slice(2));
    assert.deepEqual([shown.bars[slow], shown.failedSymbols], [undefined, [broken]]);
    release();
    await wait(200);
    correct([slow]);
    assert.equal(batches.length, 4);
    await view.unmount();
  });

  it('a chart of one of them joins the batch instead of asking again', async () => {
    const { singles } = service();
    let bars: number | undefined;
    const Chart = () => { bars = useChartHistory(SYMBOLS[5], '1D').bars?.length; return null; };
    const view = await render(<><List symbols={SYMBOLS} /><Chart /></>);
    await wait(300);
    assert.equal(bars, 500);
    assert.ok(singles.length <= 1);
    correct(SYMBOLS);
    await view.unmount();
  });
});
