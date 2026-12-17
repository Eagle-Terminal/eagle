import { validCalendarDate } from './calendarDates.ts';
import type { BreadthHistory } from './marketBreadth.ts';
import type { TopMoverDay, TopMoverQuote } from './topMovers.ts';
import type { MarketBriefSnapshot } from './marketBrief.ts';

export type MarketClose = {
  date: string;
  previous: string;
  source: 'Massive' | 'Alpaca';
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

export function marketCloseBrief(feed: MarketClose): MarketBriefSnapshot | undefined {
  const counts = { up: 0, down: 0, flat: 0 };
  for (const bars of Object.values(feed.bars)) {
    if (bars.length !== 2) continue;
    const change = bars[1].close - bars[0].close;
    counts[change > 0 ? 'up' : change < 0 ? 'down' : 'flat']++;
  }
  const compared = counts.up + counts.down + counts.flat;
  if (!compared) return undefined;
  const number = new Intl.NumberFormat('en-US');
  const movers = marketCloseMovers(feed).sessions.Daily ?? [];
  const percent = new Intl.NumberFormat('en-US', { signDisplay: 'always', style: 'percent', maximumFractionDigits: 2 });
  const leaders = [movers.find(row => row.price > row.referenceClose), movers.findLast(row => row.price < row.referenceClose)];
  const summary = [
    `${number.format(counts.up)} advanced, ${number.format(counts.down)} declined and ${number.format(counts.flat)} were flat across ${number.format(compared)} Eagle US assets compared with ${feed.previous}.`,
  ];
  return {
    asOf: feed.date, source: feed.source + ' · Eagle US daily close', updatedAt: Date.parse(feed.date + 'T00:00:00Z'),
    sentiment: counts.up > counts.down ? 'Bullish' : counts.up < counts.down ? 'Bearish' : 'Neutral',
    summary, headlines: leaders.flatMap(row => row ? [{
      sentiment: row.price > row.referenceClose ? 'Bullish' as const : 'Bearish' as const,
      text: row.symbol + ' ' + percent.format(row.price / row.referenceClose - 1),
    }] : []),
  };
}

/** Same daily universe and cutoff as the other technical boxes. Only aligned previous sessions are counted. */
export function dailyMarketClose(bars: BreadthHistory, date: string, total: number): MarketClose | undefined {
  const prior = Object.values(bars).reduce((latest, series) => {
    const candidate = series.at(-2)?.date ?? '';
    return series.at(-1)?.date === date && candidate > latest ? candidate : latest;
  }, '');
  if (!prior) return undefined;
  const aligned = Object.fromEntries(Object.entries(bars).flatMap(([symbol, series]) =>
    series.at(-1)?.date === date && series.at(-2)?.date === prior ? [[symbol, series.slice(-2)]] : []));
  return Object.keys(aligned).length ? { date, previous: prior, source: 'Alpaca', universe: 'Eagle US', total, bars: aligned } : undefined;
}