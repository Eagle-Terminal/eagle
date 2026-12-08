import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act } from 'react';
import type { Bar } from './demoBars.ts';
import { configureHistoryCache, historyCacheStats, useTimeframeRange } from './historyPilot.ts';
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
});
