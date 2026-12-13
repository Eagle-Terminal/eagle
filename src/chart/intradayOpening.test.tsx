import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act, useState } from 'react';
import type { Bar } from './barAggregation.ts';
import { configureHistoryCache, historyCacheStats, scrollBlock, useTimeframeRange } from './historyPilot.ts';
import type { HistoryNeed } from './chartView.ts';
import { configureLiveSessions } from './liveSession.ts';
import { sessionLimits } from './intraday.ts';

const settle = () => act(async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setTimeout(resolve, 0)); });
// 30m bars of the extended day (32 a session), on the NYSE sessions before 8 December 2026 with a full day.
function sessions(count: number): Bar[] {
  const out: Bar[] = [];
  for (let day = Date.parse('2026-12-07T00:00:00Z') / 1000; out.length < count * 32; day -= 86_400) {
    if (sessionLimits(day, 'extended')?.end !== 1200) continue;
    const bars = Array.from({ length: 32 }, (_, i) => ({ time: day + (240 + 30 * i) * 60, open: 10, high: 11, low: 9, close: 10, volume: 1 }));
    out.unshift(...bars);
  }
  return out;
}

afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

describe('intraday opening', () => {
  it('asks Alpaca-backed ranges only for the need and takes the 300 recent bars from SQLite when it holds them', async () => {
    const stored = sessions(400);
    const requests: URLSearchParams[] = [];
    mock.method(globalThis, 'fetch', async (url: string) => {
      const params = new URL(url, 'http://localhost').searchParams;
      requests.push(params);
      if (url.startsWith('/api/chart-live')) return new Response(JSON.stringify({ session: null, symbols: {} }));
      const before = Number(params.get('before') ?? Infinity);
      const bars = stored.filter(bar => bar.time < before).slice(params.has('before') ? -Number(params.get('bars')) : -640);
      return new Response(JSON.stringify({ bars, coveredUntil: params.get('before') ? before : undefined }), { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } });
    });
    let shown = 0;
    function Chart() {
      // 100 visible 12h bars (one a session) with a 50-bar warm-up; 350 recent bars when SQLite has them.
      const range = useTimeframeRange('SPY', '12h', { end: null, bars: 150 }, false, 'regular', 350);
      shown = range.bars?.length ?? 0;
      return null;
    }
    await render(<Chart />);
    await settle();
    const history = requests.filter(params => params.has('interval'));
    const needed = history.filter(params => params.has('before') && !params.has('source'));
    const fromStore = history.filter(params => params.get('source') === 'stored');
    assert.ok(needed.reduce((sum, params) => sum + Number(params.get('bars')), 0) + 640 <= 151 * 32, 'ranges that may reach Alpaca cover the need only');
    assert.ok(fromStore.length >= 1, 'the rest is asked of SQLite');
    assert.equal(shown, 351, 'the 350 newest sessions (one 12h bar each) and the bar of margin');
    assert.ok(historyCacheStats().storedFetches >= 1);
  });

  it('sizes the scroll block at twice the visible candles in 30m bars, in 8h and 12h', () => {
    for (const timeframe of ['8h', '12h'] as const) assert.deepEqual(scrollBlock(137, timeframe, 'regular'), { threshold: 137 * 32, reserve: 2 * 137 * 32 });
    assert.deepEqual(scrollBlock(100, '1h', 'extended'), { threshold: 200, reserve: 400 });
  });

  it('asks the bars a scroll lacks first, alone, then the block ahead in the background', async () => {
    const stored = sessions(1500);
    const asked: { bars: number; background: boolean }[] = [];
    mock.method(globalThis, 'fetch', async (url: string) => {
      const params = new URL(url, 'http://localhost').searchParams;
      if (url.startsWith('/api/chart-live')) return new Response(JSON.stringify({ session: null, symbols: {} }));
      if (params.get('source') === 'stored') return new Response(JSON.stringify({ bars: [] }));
      const before = Number(params.get('before') ?? Infinity);
      if (params.has('before')) asked.push({ bars: Number(params.get('bars')), background: params.get('priority') === 'background' });
      const bars = stored.filter(bar => bar.time < before).slice(params.has('before') ? -Number(params.get('bars')) : -640);
      return new Response(JSON.stringify({ bars, coveredUntil: params.get('before') ? before : undefined }), { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } });
    });
    let scroll: (need: HistoryNeed) => void = () => {};
    function Chart() {
      const [need, setNeed] = useState<HistoryNeed>({ end: null, bars: 150 });
      scroll = setNeed;
      // 100 visible 12h candles and a 50-candle warm-up; the scroll prefetch is on after the user's gesture.
      useTimeframeRange('SPY', '12h', need, need.bars > 150, 'regular', 0, 100);
      return null;
    }
    await render(<Chart />);
    await settle();
    const opening = asked.length;
    assert.ok(asked.every(item => !item.background), 'opening the chart asks nothing ahead');
    await act(async () => scroll({ end: null, bars: 250 })); // One screen back.
    await settle();
    const [lacking, ...ahead] = asked.slice(opening);
    assert.equal(lacking.background, false);
    assert.ok(lacking.bars <= 101 * 32, 'only the screen the view lacks');
    assert.ok(ahead.length >= 1 && ahead.every(item => item.background), 'then the block, in the background');
    assert.ok(ahead.reduce((sum, item) => sum + item.bars, 0) >= Math.min(5000, 2 * 100 * 32 - 32), 'two screens ahead, or one full request of 5000 bars');
  });
});
