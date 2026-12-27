// Deterministic market of the chart benchmark. Each symbol has its own prices, so a chart that showed another
// symbol's bars would be caught. Synthetic data: used only by scripts/chart-bench, never by the app.
const DAY = 86400;
const STEP = { '1m': 60, '5m': 300, '30m': 1800, '1h': 3600 };
export const COUNT = { '1D': 750, '1h': 380, '1m': 960, '5m': 1920, '30m': 640 };
const START = Date.UTC(2010, 0, 4) / 1000;
// A fixed calendar: the last closed session never depends on the day the benchmark runs.
export let LAST_SESSION = Date.UTC(2026, 11, 1) / 1000;
// Real bars in place of the synthetic ones (--data, real.mjs): `read(symbol, interval)` gives a stored series.
let real;
export function configureMarketSource(read, lastSession) { real = read; LAST_SESSION = lastSession; }

function seedOf(text) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

function barAt(symbol, time) {
  const h = seedOf(symbol);
  const base = 20 + h % 480;
  const t = time / DAY;
  const at = value => base * (1.6 + 0.35 * Math.sin(value / 97 + h % 13) + 0.12 * Math.sin(value / 11 + h % 7) + 0.03 * Math.sin(value * 2.1 + h % 5));
  const open = at(t - 0.6), close = at(t);
  const spread = base * 0.012 * (1 + (Math.floor(t * 7) + h) % 3);
  const cents = value => Math.round(value * 100) / 100;
  return { time, open: cents(open), high: cents(Math.max(open, close) + spread), low: cents(Math.min(open, close) - spread),
    close: cents(close), volume: 100_000 + (Math.floor(time / 60) * 7919 + h) % 900_000 };
}

const times = new Map();
function timesOf(interval) {
  if (times.has(interval)) return times.get(interval);
  const out = [];
  const first = interval === '1D' ? START : LAST_SESSION - (interval === '1m' ? 30 : 400) * DAY;
  for (let day = first; day <= LAST_SESSION; day += DAY) {
    const weekday = new Date(day * 1000).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    if (interval === '1D') out.push(day);
    else for (let t = day + 4 * 3600; t < day + 20 * 3600; t += STEP[interval]) out.push(t);
  }
  times.set(interval, out);
  return out;
}

/** The newest `bars` bars of a series before `before` (exclusive) and after `after`. */
export function history(symbol, interval, { before = Infinity, after = -Infinity, bars = COUNT[interval] } = {}) {
  if (real) {
    const all = real(symbol, interval).filter(bar => bar.time < before && bar.time > after);
    return { bars: all.slice(-bars), reachedStart: all.length <= bars };
  }
  const all = timesOf(interval).filter(time => time < before && time > after);
  const picked = all.slice(-bars);
  return { bars: picked.map(time => barAt(symbol, time)), reachedStart: picked.length === all.length };
}

export const lastClose = (symbol, interval = '1D') => real ? real(symbol, interval).at(-1).close : barAt(symbol, timesOf(interval).at(-1)).close;

/** The provisional daily bar of a session in progress after `tick` updates. */
export function provisional(symbol, tick) {
  const bar = real ? { ...real(symbol, '1D').at(-1), time: LAST_SESSION + DAY } : barAt(symbol, LAST_SESSION + DAY);
  const close = Math.round((bar.close + (tick % 40) * 0.01) * 100) / 100;
  return { ...bar, close, high: Math.max(bar.high, close) };
}
