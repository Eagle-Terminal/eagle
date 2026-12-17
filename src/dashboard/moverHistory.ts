import type { BreadthHistory } from './marketBreadth.ts';
import { validCalendarDate } from './calendarDates.ts';
import type { TopMoverDay, TopMoverQuote } from './topMovers.ts';
import type { MarketData } from './marketData.ts';

function leaders(quotes: TopMoverQuote[]) {
  const ranked = quotes.filter(q => q.price !== q.referenceClose && q.referenceClose > 0 && q.price > 0)
    .sort((a, b) => b.price / b.referenceClose - a.price / a.referenceClose);
  return [...ranked.filter(q => q.price > q.referenceClose).slice(0, 50),
    ...ranked.filter(q => q.price < q.referenceClose).slice(-50)];
}

// Keep the date picker complete but only rank dates visible on the dashboard.
export function moverHistory(history: BreadthHistory, metrics: MarketData['watchMetrics'], selected: string[], saved: TopMoverDay[] = []) {
  const dates = new Set<string>();
  for (const series of Object.values(history)) for (const bar of series) dates.add(bar.date);
  const sessions = [...dates].sort();
  const result = new Map<string, TopMoverDay>();
  const requested = new Set([...selected, sessions.at(-1)]);
  for (let i = 1; i < sessions.length; i++) {
    const date = sessions[i];
    const day: TopMoverDay = { date, sessions: {} };
    result.set(date, day);
    if (!requested.has(date)) continue;
    const daily: TopMoverQuote[] = [], regular: TopMoverQuote[] = [];
    for (const [symbol, series] of Object.entries(history)) {
      const index = series.findLastIndex(bar => bar.date === date);
      if (index < 0) continue;
      const { close: price, open } = series[index];
      const prior = series[index - 1];
      if (prior?.date === sessions[i - 1]) daily.push({ symbol, price, referenceClose: prior.close });
      if (open) regular.push({ symbol, price, referenceClose: open });
    }
    day.sessions.Daily = leaders(daily);
    day.sessions.Regular = leaders(regular);
  }
  for (const key of ['Pre', 'Post'] as const) {
    const prefix = key.toUpperCase();
    const groups = new Map<string, TopMoverQuote[]>();
    for (const [symbol, values] of Object.entries(metrics ?? {})) {
      const code = values[prefix + '_DATE'];
      if (!Number.isInteger(code)) continue;
      const date = String(code).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
      const price = values[prefix + '_PRICE'], referenceClose = values[prefix + '_REFERENCE'];
      if (!validCalendarDate(date) || !Number.isFinite(price) || !Number.isFinite(referenceClose)) continue;
      const rows = groups.get(date) ?? [];
      rows.push({ symbol, price, referenceClose });
      groups.set(date, rows);
    }
    for (const [date, quotes] of groups) {
      const day: TopMoverDay = result.get(date) ?? { date, sessions: {} };
      day.sessions[key] = leaders(quotes);
      result.set(date, day);
    }
  }
  for (const day of saved) result.set(day.date, { ...day, sessions: { ...result.get(day.date)?.sessions, ...day.sessions } });
  return [...result.values()].sort((a, b) => a.date.localeCompare(b.date));
}
