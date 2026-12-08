import { validCalendarDate } from './calendarDates.ts';
import { validOpenPositionDraft } from './openPositions.ts';
import type { OpenPositionDraft } from './openPositions.ts';

export type JournalTrade = Pick<OpenPositionDraft, 'ticker' | 'side' | 'shares' | 'stop'> & {
  id: string;
  entryDate: string;
  entryPrice: number;
  exit?: { date: string; price: number };
  fees: number;
};

export function tradeResult(trade: JournalTrade) {
  if (!trade.exit) return undefined;
  const direction = trade.side === 'long' ? 1 : -1;
  const basis = trade.entryPrice * trade.shares;
  const pnl = (trade.exit.price - trade.entryPrice) * trade.shares * direction - trade.fees;
  const percent = pnl / basis * 100;
  const risk = trade.stop === undefined ? 0 : (trade.entryPrice - trade.stop) * trade.shares * direction;
  const multiple = Number.isFinite(risk) && risk > 0 ? pnl / risk : undefined;
  return { pnl, percent, multiple: Number.isFinite(multiple) ? multiple : undefined };
}

export function validJournalTrade(trade: JournalTrade) {
  if (!trade || typeof trade.id !== 'string' || !trade.id ||
    !validOpenPositionDraft({ ...trade, averagePrice: trade.entryPrice }) ||
    !validCalendarDate(trade.entryDate) || !Number.isFinite(trade.fees) || trade.fees < 0) return false;
  if (trade.exit === undefined) return true;
  if (!trade.exit || !validCalendarDate(trade.exit.date) || trade.exit.date < trade.entryDate ||
    !Number.isFinite(trade.exit.price) || trade.exit.price <= 0 ||
    !Number.isFinite(trade.exit.price * trade.shares)) return false;
  const result = tradeResult(trade);
  return !!result && Number.isFinite(result.pnl) && Number.isFinite(result.percent);
}

export function validJournalTrades(trades: JournalTrade[]) {
  return Array.isArray(trades) && trades.every(validJournalTrade) &&
    new Set(trades.map(trade => trade.id)).size === trades.length;
}
