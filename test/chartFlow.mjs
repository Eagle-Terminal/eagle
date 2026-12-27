// The real chart flow for the rule tests: ChartPanel in history-pilot mode (import test/historyPilotEnv.mjs first),
// the browser cache, /api/chart-history and /api/chart-live answered by the real route, pilot and SQLite store, over
// the Alpaca stand-in of test/alpacaMarket.mjs. Nothing of the flow is replaced but the network and Alpaca.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { act } from 'react';
import { createHistoryPilot, newYorkInstant } from '../server/historyPilot.mjs';
import { historyLiveResponse, historyResponse } from '../server/historyRoute.mjs';
import { openHistoryStore } from '../server/historyStore.mjs';
import { alpacaMarket } from './alpacaMarket.mjs';

// jsdom has no canvas: a 2D context that draws nothing lets the engine lay out and render frames.
const context = new Proxy({ canvas: document.createElement('canvas') }, {
  get: (target, key) => key in target ? target[key] : key === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) :
    typeof key === 'string' && /^(create|get)/.test(key) ? () => ({ addColorStop() {} }) : () => {},
  set: (target, key, value) => { target[key] = value; return true; },
});
HTMLCanvasElement.prototype.getContext = () => context;
// Every panel has the box of a 1000 × 500 chart.
HTMLDivElement.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 500, width: 1000, height: 500, toJSON() {} });

export const et = (date, clock) => { const [h, m] = clock.split(':').map(Number); return newYorkInstant(date, h * 60 + m); };

// A test that aborts before its `close()` leaves its service here, to be closed once every suite has finished.
const openServices = new Set();
after(() => {
  const errors = [];
  for (const close of openServices) {
    try { close(); } catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, `Chart service cleanup failed: ${errors.map(error => error?.message ?? error).join('; ')}`);
});

/**
 * A history service on its own SQLite file, at a New York time (default Tuesday 8 December 2026, 12:00, a session in
 * progress). `market` options go to the Alpaca stand-in. `state.delayMs` holds the ranges and `state.headDelayMs` the
 * newest bars, so a test can look at the chart before they arrive; `state.hold`, a promise, holds the ranges until it
 * settles, so a slow step of the test cannot let them in before it looks; `state.fail` answers 502 for every history request
 * while set, as the service does when Alpaca fails. `close` also removes the temporary directory the service created
 * for its file; a `path` given by the caller, and its directory, are the caller's to remove. A service still open
 * when the suites are over is closed then.
 */
export function chartService({ at = et('2026-12-08', '12:00'), market = {}, path } = {}) {
  const clock = { t: at };
  const alpaca = alpacaMarket({ clock, ...market });
  const owned = path == null ? mkdtempSync(join(tmpdir(), 'eagle-rules-')) : undefined;
  const file = path ?? join(owned, 'history.sqlite');
  const removeOwned = () => { if (owned) rmSync(owned, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); };
  let store, pilot, closed = false;
  try {
    store = openHistoryStore(file);
    pilot = createHistoryPilot({ headers: {}, fetch: alpaca.fetch, now: () => clock.t, liveIntervalMs: 0, store });
  } catch (error) {
    try { store?.close(); } finally { removeOwned(); }
    throw error;
  }
  const requests = [];
  const state = { delayMs: 0, headDelayMs: 0, hold: null, fail: false, pending: 0 };
  async function fetch(url, init) {
    const target = new URL(url, 'http://localhost');
    state.pending++;
    try {
      if (target.pathname === '/api/chart-live') {
        const { status, body, headers } = await historyLiveResponse(pilot, target.searchParams);
        return new Response(body, { status, headers });
      }
      const params = target.searchParams;
      requests.push(params);
      const delay = params.has('before') ? state.delayMs : state.headDelayMs;
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      if (params.has('before') && state.hold) await state.hold;
      if (state.fail) return new Response('{"error":"Chart history unavailable"}', { status: 502 });
      const { status, body, headers } = await historyResponse(pilot, params, init?.signal);
      return new Response(body, { status, headers });
    } finally {
      state.pending--;
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    openServices.delete(close);
    try {
      pilot.close?.();
    } finally {
      try { store.close(); } finally { removeOwned(); }
    }
  }
  openServices.add(close);
  return { clock, alpaca, store, file, pilot, requests, state, fetch, close };
}

/** Lets the flow run until no request is out and the screen has settled. */
export async function settle(service, { min = 10, max = 600 } = {}) {
  let quiet = 0;
  for (let round = 0; round < max && quiet < min; round++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); });
    quiet = service.state.pending ? 0 : quiet + 1;
  }
}

/** The bars a chart shows: its times with the bars ChartPanel gave it, and the OHLC of its price series. */
export function shownBars(chart) {
  const price = chart.panes[0]?.series.find(series => series.isOhlc);
  return chart.times.map((time, index) => {
    const bar = chart.barSource?.(index);
    const drawn = price?.data[index];
    return { time, open: bar?.open, high: bar?.high, low: bar?.low, close: bar?.close, volume: bar?.volume,
      drawn: drawn && 'open' in drawn ? [drawn.open, drawn.high, drawn.low, drawn.close] : undefined };
  });
}
