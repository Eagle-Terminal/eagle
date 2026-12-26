// Notices of the history charts (docs/requirements.md, "Gráfico — avisos e registro"): the panel's notice, the record
// sent to the service, and what the history hooks tell of a series without bars and of a failure.
import { byLabel, cleanup, click, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { act } from 'react';
import type { HistoryNeed } from './chartView.ts';
import { chartNoticeStats, historyNotice, reportChartNotice, type ChartNotice } from './historyNotices.ts';
import { configureHistoryCache, useTimeframeRange } from './historyPilot.ts';
import type { HistorySymbol, HistoryTimeframe } from './historyPilot.ts';

const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0)); });
afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureHistoryCache({ reset: true });
  chartNoticeStats({ reset: true });
});

describe('the notice of a history chart', () => {
  const base = { symbol: 'ZTS', timeframe: '1h', shown: 0, loading: false, error: false, empty: false };
  it('tells loading, no bars, a failure and a short history apart', () => {
    assert.deepEqual(historyNotice({ ...base, symbol: undefined }), { text: 'Choose a symbol with history', retry: false });
    assert.deepEqual(historyNotice({ ...base, timeframe: undefined, timeframes: ['1D', '1W'] }), { text: 'ZTS history is available in 1D, 1W', retry: false });
    assert.deepEqual(historyNotice({ ...base, loading: true }), { text: 'Loading historical bars…', retry: false });
    assert.deepEqual(historyNotice({ ...base, empty: true }), { text: 'No 1h bars for ZTS', retry: false });
    assert.deepEqual(historyNotice({ ...base, error: true }), { text: 'Could not load historical bars', retry: true });
    // With bars: the older ones failed (the bars stay), a load, where a short history starts, or nothing to tell.
    assert.deepEqual(historyNotice({ ...base, shown: 300, error: true }), { text: 'Could not load older bars', retry: true });
    assert.deepEqual(historyNotice({ ...base, shown: 300, loading: true }), { text: 'Loading bars…', retry: false });
    assert.deepEqual(historyNotice({ ...base, shown: 12, startsOn: '2026-11-20' }), { text: 'History starts 2026-11-20', retry: false });
    assert.equal(historyNotice({ ...base, shown: 300 }), undefined);
  });
});

describe('recording a notice', () => {
  const notice: ChartNotice = { kind: 'failure', ticker: 'BF-B', symbol: 'BF.B', timeframe: '1h', session: 'regular', base: '30m',
    range: 'head', reason: 'alpaca-http-429' };
  it('posts a notice once per window and page, and never a cancelled load', () => {
    const posted: unknown[] = [];
    mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      posted.push([url, init.method, JSON.parse(String(init.body))]);
      return new Response('{"ok":true}', { status: 202 });
    });
    const at = Date.parse('2026-12-09T15:00:00Z');
    assert.equal(reportChartNotice(notice, at), true);
    assert.equal(reportChartNotice(notice, at + 5 * 60_000), false, 'the same notice within 10 minutes');
    assert.equal(reportChartNotice({ ...notice, range: 'before 2026-11-02' }, at + 5 * 60_000), true, 'another range');
    assert.equal(reportChartNotice(notice, at + 11 * 60_000), true, 'past the window');
    assert.equal(reportChartNotice({ ...notice, reason: 'cancelled' }, at), false);
    assert.deepEqual(posted, [['/api/chart-notice', 'POST', notice], ['/api/chart-notice', 'POST', { ...notice, range: 'before 2026-11-02' }],
      ['/api/chart-notice', 'POST', notice]]);
    assert.equal(chartNoticeStats().posted, 3);
  });
});

function History({ symbol, timeframe, need }: { symbol: HistorySymbol; timeframe: HistoryTimeframe; need: HistoryNeed }) {
  const history = useTimeframeRange(symbol, timeframe, need);
  return <div>
    <p aria-label="state">{[history.bars?.length ?? '-', history.baseBars ?? '-', history.loading ? 'loading' : '', history.limited ? 'limited' : '',
      history.error ? 'error' : '', history.failure ? `${history.failure.reason} ${history.failure.range}` : ''].join('|')}</p>
    <button type="button" aria-label="retry" onClick={history.retry} />
  </div>;
}

describe('history hooks on a series without bars and on a failure', () => {
  it('end an opening without bars as empty and complete, and keep it until the TTL', async () => {
    const calls: string[] = [];
    mock.method(globalThis, 'fetch', async (url: string) => {
      // The session in progress is asked apart: a symbol listed today has its minutes before any stored bar.
      if (url.startsWith('/api/chart-live')) return new Response('{"session":"2026-12-09","symbols":{}}', { status: 200 });
      calls.push(url);
      return new Response('{"error":"No chart history","reason":"no-bars"}', { status: 404, headers: { 'X-Eagle-History-TTL': '600000' } });
    });
    await render(<History symbol="ZWS" timeframe="2W" need={{ end: null, bars: 300 }} />);
    await settle();
    assert.equal(byLabel('state').textContent, '0|0||limited||');
    await cleanup();
    // Another timeframe of the same series: from the browser cache.
    await render(<History symbol="ZWS" timeframe="1D" need={{ end: null, bars: 300 }} />);
    await settle();
    assert.equal(byLabel('state').textContent, '0|0||limited||');
    assert.deepEqual(calls, ['/api/chart-history?symbol=ZWS&interval=1D'], 'one query for both timeframes');
  });

  it('tell a failure apart with its reason and the request, and load again on Retry', async () => {
    const answers = [
      new Response('{"error":"Chart history unavailable","reason":"alpaca-http-429"}', { status: 502 }),
      new Response('{"error":"Chart history unavailable"}', { status: 502 }),
    ];
    const day = Date.UTC(2026, 11, 8) / 1000;
    mock.method(globalThis, 'fetch', async (url: string) => {
      // The queued answers are those of the history: the session in progress is asked apart.
      if (url.startsWith('/api/chart-live')) return new Response('{"session":null,"symbols":{}}', { status: 200 });
      return answers.shift() ?? new Response(JSON.stringify({
        bars: [{ time: day, open: 1, high: 2, low: 1, close: 2, volume: 10 }], reachedStart: true }), { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } });
    });
    await render(<History symbol="ZTS" timeframe="1D" need={{ end: null, bars: 300 }} />);
    await settle();
    assert.equal(byLabel('state').textContent, '-|-|||error|alpaca-http-429 head');
    await click(byLabel('retry'));
    await settle();
    assert.equal(byLabel('state').textContent, '-|-|||error|http-502 head', 'without a reason, the status');
    await click(byLabel('retry'));
    await settle();
    assert.equal(byLabel('state').textContent, '1|1||limited||');
  });

  it('names the date of a failed older stretch', async () => {
    const days = Array.from({ length: 30 }, (_, i) => Date.UTC(2026, 10, 1 + i) / 1000);
    mock.method(globalThis, 'fetch', async (url: string) => new URL(url, 'http://localhost').searchParams.has('before') ?
      new Response('{"error":"Chart history unavailable","reason":"timeout"}', { status: 502 }) :
      new Response(JSON.stringify({ bars: days.map(time => ({ time, open: 1, high: 2, low: 1, close: 2, volume: 10 })) }),
        { status: 200, headers: { 'X-Eagle-History-TTL': '600000' } }));
    await render(<History symbol="ZTS" timeframe="1D" need={{ end: null, bars: 100 }} />);
    await settle();
    assert.equal(byLabel('state').textContent, '30|30|||error|timeout before 2026-11-01', 'the bars held stay');
  });
});
