// Alpaca stand-in for the chart flow tests: daily and minute bars of any symbol, each symbol with its own prices,
// movement and volume, so a chart that showed another symbol's bars is caught. The minutes are the source: 5Min, 30Min
// and 1Hour group them as Alpaca does, and the daily bar takes the regular session's prices and the whole day's volume.
import { addDays, newYork, newYorkInstant } from '../server/historyPilot.mjs';
import { usRegularClose } from '../src/dashboard/marketSessions.ts';

const MINUTE = 60_000;
const SIP_DELAY = 16 * MINUTE;
const STEP = { '1Min': 1, '5Min': 5, '30Min': 30, '1Hour': 60 };
/**
 * Sessions from 2016 to 2026 with their regular close (minutes after midnight), 780 on an early close: the NYSE
 * calendar where the app has it (2026), and any weekday before it.
 */
export const SESSIONS = [];
for (let day = '2016-01-04'; day <= '2026-12-31'; day = addDays(day, 1)) {
  const listed = usRegularClose(day);
  const close = listed === undefined ? new Date(day + 'T12:00:00Z').getUTCDay() % 6 ? 960 : null : listed;
  if (close) SESSIONS.push({ day, close });
}
const sessionIndex = new Map(SESSIONS.map((session, i) => [session.day, i]));

function hash(text) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Price level, swing, drift and volume of a symbol: different for every symbol. */
export function profileOf(symbol) {
  const h = hash(symbol);
  return { base: 20 + h % 780, swing: 0.02 + (h >>> 10) % 7 / 100, drift: ((h >>> 14) % 9 - 4) / 10000, volume: 100 + (h >>> 4) % 900, phase: h % 17 };
}

const round = value => Math.round(value * 1e4) / 1e4;

/**
 * Alpaca stand-in. Options and `state` (changeable during a test):
 * - `clock` ({ t }): bars exist up to the clock less the SIP delay.
 * - `minutesSince` (YYYY-MM-DD): the first session with minute bars (default 2026-09-01), so pages stay quick.
 * - `thin`: symbols that trade only a few minutes of some sessions (gaps in the day and whole sessions without trades).
 * - `listed` ({ SYMBOL: date }): the first session of a symbol (a short history); `empty`: symbols with no bars at all.
 * - `state.failWith` (HTTP status for every request), `state.failSymbols`, `state.split` ({ symbol, date, factor, on }).
 */
export function alpacaMarket({ clock, minutesSince = '2026-09-01', thin = [], listed = {}, empty = [], state = {} } = {}) {
  const calls = [];
  const daily = new Map();
  const factorOf = (symbol, day) => state.split?.on && state.split.symbol === symbol && day < state.split.date ? state.split.factor : 1;
  const trades = (symbol, i, minute) => !thin.includes(symbol) || (i % 3 !== 0 && [250, 571, 600, 727, 840, 959, 1000].includes(minute));

  /** The minute bar of a symbol, or undefined without trades. */
  function minuteBar(symbol, i, minute) {
    if (!trades(symbol, i, minute)) return undefined;
    const p = profileOf(symbol);
    const level = p.base * Math.exp(p.drift * i) * (1 + 0.08 * Math.sin(i / 13 + p.phase));
    const wave = Math.sin(i * 0.9 + minute / 23 + p.phase) * p.base * p.swing;
    const open = level + wave;
    const close = level + Math.sin(i * 0.9 + (minute + 1) / 23 + p.phase) * p.base * p.swing;
    const spread = p.base * 0.002 * (1 + (minute + i) % 4);
    const regular = minute >= 570 && minute < SESSIONS[i].close;
    return { open, high: Math.max(open, close) + spread, low: Math.min(open, close) - spread, close,
      volume: regular ? p.volume * (1 + (minute * 7 + i * 13) % 9) : Math.round(p.volume / 5) };
  }
  const adjusted = (bar, factor) => ({ o: round(bar.open / factor), h: round(bar.high / factor), l: round(bar.low / factor),
    c: round(bar.close / factor), v: Math.round(bar.volume * factor) });
  const hasBars = (symbol, day) => !empty.includes(symbol) && day >= (listed[symbol] ?? '0000');

  /** Groups the traded minutes of [from, to) of a session. */
  function group(symbol, i, from, to) {
    let bar;
    for (let minute = from; minute < to; minute++) {
      const next = minuteBar(symbol, i, minute);
      if (!next) continue;
      if (!bar) bar = { ...next };
      else { bar.high = Math.max(bar.high, next.high); bar.low = Math.min(bar.low, next.low); bar.close = next.close; bar.volume += next.volume; }
    }
    return bar;
  }
  /** The official daily bar: regular-session prices, the volume of every minute of the day. */
  function dailyBar(symbol, i) {
    const id = `${symbol}|${i}`;
    if (!daily.has(id)) {
      const { close } = SESSIONS[i];
      const regular = group(symbol, i, 570, close);
      const whole = group(symbol, i, 240, close + 240);
      daily.set(id, regular && { ...regular, volume: whole.volume });
    }
    return daily.get(id);
  }

  async function fetch(url) {
    calls.push(url);
    const p = url.searchParams;
    const symbols = p.get('symbols').split(',');
    if (state.failWith || symbols.some(symbol => state.failSymbols?.includes(symbol))) {
      return { ok: false, status: state.failWith ?? 500, json: async () => ({}) };
    }
    const timeframe = p.get('timeframe');
    const end = Math.min(Date.parse(p.get('end')), clock.t - SIP_DELAY);
    const start = Date.parse(p.get('start'));
    const all = [];
    for (const symbol of symbols) {
      const out = [];
      if (timeframe === '1Day') {
        for (let i = 0; i < SESSIONS.length; i++) {
          const { day, close } = SESSIONS[i];
          const t = newYorkInstant(day, 0);
          if (t < start || t > end || !hasBars(symbol, day) || newYorkInstant(day, close + 240) > clock.t - SIP_DELAY) continue;
          const bar = dailyBar(symbol, i);
          if (bar) out.push({ t: new Date(t).toISOString(), ...adjusted(bar, factorOf(symbol, day)) });
        }
      } else {
        const step = STEP[timeframe];
        const first = newYork(Math.max(start, newYorkInstant(minutesSince, 0))).date;
        for (let day = first; day <= newYork(end).date; day = addDays(day, 1)) {
          const i = sessionIndex.get(day);
          if (i === undefined || !hasBars(symbol, day)) continue;
          const { close } = SESSIONS[i];
          // Daylight saving changes at 2:00, so past 4:00 a session's minutes are a fixed offset from its 4:00.
          const four = newYorkInstant(day, 240);
          const at = minute => four + (minute - 240) * MINUTE;
          for (let bucket = 240; bucket < close + 240; bucket += step) {
            const t = at(bucket);
            if (t < start || t > end) continue;
            // A bar starting by `end` is whole, as Alpaca serves it; only the bar in progress has just the minutes
            // published so far.
            let last = bucket + step;
            while (last > bucket && at(last - 1) > clock.t - SIP_DELAY) last--;
            const bar = group(symbol, i, bucket, last);
            if (bar) out.push({ t: new Date(t).toISOString(), ...adjusted(bar, factorOf(symbol, day)) });
          }
        }
      }
      if (p.get('sort') === 'desc') out.reverse();
      all.push(...out.map(bar => ({ symbol, bar })));
    }
    const offset = Number(p.get('page_token') ?? 0);
    const size = Number(p.get('limit'));
    const bars = {};
    for (const { symbol, bar } of all.slice(offset, offset + size)) (bars[symbol] ??= []).push(bar);
    return { ok: true, status: 200, json: async () => ({ bars, next_page_token: offset + size < all.length ? String(offset + size) : null }) };
  }

  /**
   * Chart bars (New York wall-clock times as UTC seconds) of a symbol in a base, for comparisons, with the minutes up
   * to the instant `through`.
   */
  function chartBars(symbol, timeframe, fromDay, toDay, through = Infinity) {
    const out = [];
    const step = STEP[timeframe];
    for (const [i, { day, close }] of SESSIONS.entries()) {
      if (day < fromDay || day > toDay || !hasBars(symbol, day)) continue;
      const wall = Date.parse(day + 'T00:00:00Z') / 1000;
      const factor = factorOf(symbol, day);
      if (timeframe === '1Day') {
        // Like the bars Alpaca serves: a daily bar once its post-market has ended.
        if (newYorkInstant(day, close + 240) > clock.t - SIP_DELAY) continue;
        const bar = dailyBar(symbol, i);
        if (bar) out.push(fromAlpaca(wall, adjusted(bar, factor)));
        continue;
      }
      const four = newYorkInstant(day, 240);
      const last = Math.min(close + 240, 240 + Math.floor((through - four) / MINUTE) + 1);
      for (let bucket = 240; bucket < last; bucket += step) {
        const bar = group(symbol, i, bucket, Math.min(bucket + step, last));
        if (bar) out.push(fromAlpaca(wall + bucket * 60, adjusted(bar, factor)));
      }
    }
    return out;
  }
  const fromAlpaca = (time, bar) => ({ time, open: bar.o, high: bar.h, low: bar.l, close: bar.c, volume: bar.v });

  return { fetch, calls, state, chartBars, timeframes: () => calls.map(url => url.searchParams.get('timeframe')) };
}
