// Alpaca stand-in for the chart flow tests: daily and minute bars of any symbol, each symbol with its own prices,
// movement and volume, so a chart that showed another symbol's bars is caught. The minutes are the source: 5Min, 30Min
// and 1Hour group them as Alpaca does, and the daily bar takes the regular session's prices and the whole day's volume.
// Crypto pairs (BTC/USD, asked at /v1beta3/crypto/us/bars) trade every minute of every UTC day, weekends included, with
// no SIP delay and fractional volumes; the daily bar is the whole UTC day.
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
const DAY_MS = 86_400_000;
/** First UTC day with crypto daily bars; minutes start at `minutesSince`, as for the stocks. */
export const CRYPTO_START = '2016-01-04';
const utcDay = ms => new Date(ms).toISOString().slice(0, 10);

/**
 * Alpaca stand-in. Options and `state` (changeable during a test):
 * - `clock` ({ t }): bars exist up to the clock less the SIP delay.
 * - `minutesSince` (YYYY-MM-DD): the first session with minute bars (default 2026-09-01), so pages stay quick.
 * - `thin`: symbols that trade only a few minutes of some sessions (gaps in the day and whole sessions without trades).
 * - `listed` ({ SYMBOL: date }): the first session of a symbol (a short history); `empty`: symbols with no bars at all.
 * - `halted` ({ SYMBOL: [from, to, price?] }): no trades in the sessions [from, to); with a price, flat daily bars of it
 *   without volume, as Alpaca returns for some tickers nobody trades.
 * - `night`: SIP trades overnight too, as since 2026-12-06: from 21:00 on the eve of a session to 4:00 (none at 20:00-21:00).
 * - `state.failWith` (HTTP status for every request), `state.failSymbols`, `state.split` ({ symbol, date, factor, on }).
 */
export function alpacaMarket({ clock, minutesSince = '2026-09-01', thin = [], listed = {}, empty = [], state = {}, zeroVolume = [], night = false, halted = {} } = {}) {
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
  const isHalted = (symbol, day) => halted[symbol] !== undefined && day >= halted[symbol][0] && day < halted[symbol][1];
  const hasBars = (symbol, day) => !empty.includes(symbol) && day >= (listed[symbol] ?? '0000') && !isHalted(symbol, day);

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

  /** A crypto minute of a UTC day (days since the epoch); `zeroVolume` pairs have minutes that trade nothing. */
  function cryptoMinute(symbol, d, minute) {
    const p = profileOf(symbol);
    const level = p.base * Math.exp(p.drift * d / 3) * (1 + 0.08 * Math.sin(d / 13 + p.phase));
    const open = level + Math.sin(d * 0.9 + minute / 23 + p.phase) * p.base * p.swing;
    const close = level + Math.sin(d * 0.9 + (minute + 1) / 23 + p.phase) * p.base * p.swing;
    const spread = p.base * 0.002 * (1 + (minute + d) % 4);
    const volume = zeroVolume.includes(symbol) && minute % 7 === 0 ? 0 : p.volume * (1 + (minute * 7 + d * 13) % 9) / 1024; // Binary fractions: exact sums.
    return { open, high: Math.max(open, close) + spread, low: Math.min(open, close) - spread, close, volume };
  }
  /** Groups the minutes [from, to) of a UTC day that started by the instant `through`. */
  function cryptoGroup(symbol, day, from, to, through) {
    const midnight = Date.parse(day + 'T00:00:00Z');
    const d = midnight / DAY_MS;
    let bar;
    for (let minute = from; minute < to && midnight + minute * MINUTE <= through; minute++) {
      const next = cryptoMinute(symbol, d, minute);
      if (!bar) bar = { ...next };
      else { bar.high = Math.max(bar.high, next.high); bar.low = Math.min(bar.low, next.low); bar.close = next.close; bar.volume += next.volume; }
    }
    return bar;
  }
  const cryptoBar = bar => ({ o: round(bar.open), h: round(bar.high), l: round(bar.low), c: round(bar.close), v: bar.volume });
  /** Crypto bars of one pair in [start, end] (instants), oldest first, as Alpaca serves them: the bar in progress so far. */
  function cryptoBars(symbol, timeframe, start, end) {
    const out = [];
    const daily = timeframe === '1Day';
    const step = daily ? 1440 : STEP[timeframe];
    const first = utcDay(Math.max(start, Date.parse((daily ? CRYPTO_START : minutesSince) + 'T00:00:00Z')));
    for (let day = first; day <= utcDay(end); day = addDays(day, 1)) {
      if (!hasBars(symbol, day)) continue;
      const midnight = Date.parse(day + 'T00:00:00Z');
      for (let bucket = 0; bucket < 1440; bucket += step) {
        const t = midnight + bucket * MINUTE;
        if (t < start || t > end) continue;
        const bar = cryptoGroup(symbol, day, bucket, bucket + step, clock.t);
        if (bar) out.push({ t: new Date(t).toISOString(), ...cryptoBar(bar) });
      }
    }
    return out;
  }

  async function fetch(url) {
    calls.push(url);
    const p = url.searchParams;
    const symbols = p.get('symbols').split(',');
    if (state.failWith || symbols.some(symbol => state.failSymbols?.includes(symbol))) {
      return { ok: false, status: state.failWith ?? 500, json: async () => ({}) };
    }
    const timeframe = p.get('timeframe');
    const crypto = url.pathname === '/v1beta3/crypto/us/bars';
    if (crypto !== symbols.every(symbol => symbol.includes('/')) || crypto && (p.has('feed') || p.has('adjustment'))) {
      return { ok: false, status: 400, json: async () => ({}) };
    }
    const end = Math.min(Date.parse(p.get('end')), clock.t - SIP_DELAY);
    const start = Date.parse(p.get('start'));
    const all = [];
    for (const symbol of symbols) {
      const out = crypto ? cryptoBars(symbol, timeframe, start, Math.min(Date.parse(p.get('end')), clock.t)) : [];
      if (crypto) {
        // Built above, without the SIP delay.
      } else if (timeframe === '1Day') {
        for (let i = 0; i < SESSIONS.length; i++) {
          const { day, close } = SESSIONS[i];
          const t = newYorkInstant(day, 0);
          if (t >= start && t <= end && isHalted(symbol, day) && halted[symbol][2]) {
            const price = halted[symbol][2];
            out.push({ t: new Date(t).toISOString(), o: price, h: price, l: price, c: price, v: 0 });
            continue;
          }
          if (t < start || t > end || !hasBars(symbol, day) || newYorkInstant(day, close + 240) > clock.t - SIP_DELAY) continue;
          const bar = dailyBar(symbol, i);
          if (bar) out.push({ t: new Date(t).toISOString(), ...adjusted(bar, factorOf(symbol, day)) });
        }
      } else {
        const step = STEP[timeframe];
        const first = newYork(Math.max(start, newYorkInstant(minutesSince, 0))).date;
        for (let day = first; day <= newYork(end).date; day = addDays(day, 1)) {
          if (!hasBars(symbol, day)) continue;
          const i = sessionIndex.get(day);
          const overnight = (session, from, to) => {
            for (let bucket = from; bucket < to; bucket += step) {
              const t = newYorkInstant(day, bucket);
              if (t < start || t > end) continue;
              let last = bucket + step;
              while (last > bucket && newYorkInstant(day, last - 1) > clock.t - SIP_DELAY) last--;
              const bar = group(symbol, session, bucket, last);
              if (bar) out.push({ t: new Date(t).toISOString(), ...adjusted(bar, factorOf(symbol, day)) });
            }
          };
          if (night && i !== undefined && day >= '2026-12-07') overnight(i, 0, 240);
          const eve = night && day >= '2026-12-06' ? sessionIndex.get(addDays(day, 1)) : undefined;
          if (i === undefined) {
            if (eve !== undefined) overnight(eve, 1260, 1440);
            continue;
          }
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
          if (eve !== undefined) overnight(eve, 1260, 1440);
        }
      }
      if (p.get('sort') === 'desc') out.reverse();
      for (const bar of out) all.push({ symbol, bar }); // A crypto window holds too many bars for a spread.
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
    if (symbol.includes('/')) {
      // UTC days; a daily bar once its day is over, minutes up to `through`.
      for (let day = fromDay; day <= toDay; day = addDays(day, 1)) {
        const midnight = Date.parse(day + 'T00:00:00Z');
        if (!hasBars(symbol, day) || day < (timeframe === '1Day' ? CRYPTO_START : minutesSince)) continue;
        if (timeframe === '1Day') {
          if (midnight + DAY_MS <= Math.min(through, clock.t)) out.push(fromAlpaca(midnight / 1000, cryptoBar(cryptoGroup(symbol, day, 0, 1440, Infinity))));
          continue;
        }
        for (let bucket = 0; bucket < 1440; bucket += step) {
          const bar = cryptoGroup(symbol, day, bucket, bucket + step, Math.min(through, clock.t));
          if (bar) out.push(fromAlpaca(midnight / 1000 + bucket * 60, cryptoBar(bar)));
        }
      }
      return out;
    }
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
