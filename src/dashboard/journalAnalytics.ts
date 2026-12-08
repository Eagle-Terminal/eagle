import type { JournalTrade } from './journalTrades.ts';
import { tradeResult } from './journalTrades.ts';

export function journalSummary(trades: readonly JournalTrade[]) {
  const closed = trades.flatMap(trade => {
    const result = tradeResult(trade);
    return trade.exit && result ? [{ trade, date: trade.exit.date, ...result }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
  const open = trades.filter(trade => !trade.exit);
  const closedDates = new Map<string, number>();
  let total = 0, gains = 0, losses = 0, wins = 0, rTotal = 0, rCount = 0;
  for (const { date, pnl, multiple } of closed) {
    total += pnl;
    if (pnl > 0) { wins++; gains += pnl; }
    else if (pnl < 0) losses -= pnl;
    if (multiple !== undefined) { rTotal += multiple; rCount++; }
    closedDates.set(date, total);
  }
  let risk = 0, tracked = 0, longExposure = 0, shortExposure = 0;
  for (const trade of open) {
    const positionValue = trade.shares * trade.entryPrice;
    if (trade.side === 'long') longExposure += positionValue;
    else shortExposure += positionValue;
    if (trade.stop === undefined) continue;
    const distance = trade.side === 'long' ? trade.entryPrice - trade.stop : trade.stop - trade.entryPrice;
    risk += Math.max(0, distance) * trade.shares;
    tracked++;
  }
  return {
    open, closed, total, wins, longExposure, shortExposure, risk, tracked,
    winRate: closed.length ? wins / closed.length * 100 : undefined,
    profitFactor: losses > 0 ? gains / losses : undefined,
    expectancy: closed.length ? total / closed.length : undefined,
    averageR: rCount ? rTotal / rCount : undefined,
    curve: [...closedDates].map(([date, value]) => ({ date, value })),
  };
}
