// Daily Alpaca stand-in for the history store tests (server and browser).
import { addDays, newYorkInstant } from '../server/historyPilot.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

export const et = (date, clock) => { const [h, m] = clock.split(':').map(Number); return newYorkInstant(date, h * 60 + m); };
/** Chart time of a daily bar. */
export const wallTime = date => Date.parse(`${date}T00:00:00Z`) / 1000;

const DAYS = [];
// Outside the NYSE calendar, any weekday is a session.
for (let day = '2016-01-04'; day <= '2026-12-31'; day = addDays(day, 1)) {
  const close = usRegularClose(day); // null on a holiday, undefined outside the calendar.
  if (close === undefined ? new Date(day + 'T12:00:00Z').getUTCDay() % 6 !== 0 : close !== null) DAYS.push(day);
}

/**
 * Daily Alpaca stand-in with prices that differ every day. `split` ({ date, factor }) adjusts every bar before `date`
 * once `split.on` is set: prices divided and volume multiplied, as Alpaca's split adjustment does. `published` is the
 * newest day it holds, `fail` answers HTTP 500, `volume` overrides the volume of one day ({ date, value }).
 * `delayMs` holds every answer that long, `failSymbols` answers HTTP 500 for those symbols only; `active` and `peak`
 * count the requests in flight now and at most.
 */
export function dailyAlpaca(state = {}) {
  const calls = [];
  const gauge = { active: 0, peak: 0 };
  async function fetch(url) {
    calls.push(url);
    gauge.active++;
    gauge.peak = Math.max(gauge.peak, gauge.active);
    try {
      if (state.delayMs) await new Promise(resolve => setTimeout(resolve, state.delayMs));
      return answer(url);
    } finally {
      gauge.active--;
    }
  }
  function answer(url) {
    if (state.fail || state.failSymbols?.includes(url.searchParams.get('symbols'))) return { ok: false, status: 500, json: async () => ({}) };
    const p = url.searchParams;
    const start = Date.parse(p.get('start')), end = Date.parse(p.get('end'));
    const symbol = p.get('symbols');
    const all = [];
    DAYS.forEach((day, i) => {
      const t = et(day, '00:00');
      if (t < start || t > end || day > (state.published ?? '2099-01-01')) return;
      const factor = state.split?.on && day < state.split.date ? state.split.factor : 1;
      const base = (symbol === 'MSFT' ? 200 : 100) + i * 0.25;
      const price = x => Math.round(x / factor * 1e4) / 1e4;
      const volume = state.volume?.date === day ? state.volume.value : 1000 + i;
      all.push({ t: new Date(t).toISOString(), o: price(base), h: price(base + 2), l: price(base - 2), c: price(base + 1), v: volume * factor });
    });
    all.reverse();
    const offset = Number(p.get('page_token') ?? 0);
    const size = Math.min(10_000, Number(p.get('limit')));
    const next = offset + size < all.length ? String(offset + size) : null;
    return { ok: true, status: 200, json: async () => ({ bars: { [symbol]: all.slice(offset, offset + size) }, next_page_token: next }) };
  }
  return { fetch, calls, state, gauge };
}

