import { validCalendarDate } from './calendarDates.ts';
import type { BreadthHistory } from './marketBreadth.ts';
import type { TopMoverDay, TopMoverQuote } from './topMovers.ts';

export type MarketClose = {
  date: string;
  previous: string;
  source: 'Massive';
  universe: 'Eagle US';
  total: number;
  bars: BreadthHistory;
};

export function validMarketClose(value: unknown): value is MarketClose {
  const close = value as MarketClose;
  if (!close || close.source !== 'Massive' || close.universe !== 'Eagle US' ||
    !validCalendarDate(close.date) || !validCalendarDate(close.previous) || close.previous >= close.date ||
    !Number.isSafeInteger(close.total) || close.total <= 0 ||
    !close.bars || typeof close.bars !== 'object' || Array.isArray(close.bars)) return false;
  const entries = Object.entries(close.bars);
  return entries.length > 0 && entries.length <= close.total && entries.every(([ticker, bars]) =>
    /^[A-Z0-9.-]{1,12}$/.test(ticker) && Array.isArray(bars) && bars.length > 0 && bars.length <= 2 &&
    bars.at(-1)?.date === close.date && (bars.length === 1 || bars[0]?.date === close.previous) &&
    bars.every(bar => bar && [bar.open, bar.high, bar.low, bar.close].every(value =>
      typeof value === 'number' && Number.isFinite(value) && value > 0) && Number.isFinite(bar.volume) && bar.volume >= 0));
}

export function marketCloseMovers(feed: MarketClose): TopMoverDay {
  const moves: (TopMoverQuote & { change: number })[] = [];
  for (const [symbol, bars] of Object.entries(feed.bars)) {
    if (bars.length < 2) continue;
    const [prior, latest] = bars;
    const change = latest.close / prior.close - 1;
    if (change) moves.push({ symbol, price: latest.close, referenceClose: prior.close, change });
  }
  moves.sort((a, b) => b.change - a.change);
  const strongest = moves.filter(move => move.change > 0).slice(0, 50);
  const weakest = moves.filter(move => move.change < 0).slice(-50);
  return { date: feed.date, sessions: { Daily: [...strongest, ...weakest] } };
}
