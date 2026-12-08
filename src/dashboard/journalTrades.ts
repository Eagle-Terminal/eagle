import { validCalendarDate } from './calendarDates.ts';
import { validOpenPositionDraft } from './openPositions.ts';
import type { OpenPositionDraft } from './openPositions.ts';

export type JournalTradeReview = { before: string; after: string; playbook: string; emotion: string; tags: string[]; reviewed: boolean };

export type JournalTrade = Pick<OpenPositionDraft, 'ticker' | 'side' | 'shares' | 'stop'> & {
  id: string;
  entryDate: string;
  entryPrice: number;
  exit?: { date: string; price: number };
  fees: number;
  review?: JournalTradeReview;
};

export function tradeResult(trade: JournalTrade) {
  if (!trade.exit) return undefined;
  const direction = trade.side === 'long' ? 1 : -1;
  const basis = trade.entryPrice * trade.shares;
  const pnl = Number(((trade.exit.price - trade.entryPrice) * trade.shares * direction - trade.fees).toFixed(2));
  const percent = pnl / basis * 100;
  const risk = trade.stop === undefined ? 0 : (trade.entryPrice - trade.stop) * trade.shares * direction;
  const multiple = Number.isFinite(risk) && risk > 0 ? pnl / risk : undefined;
  return { pnl, percent, multiple: Number.isFinite(multiple) ? multiple : undefined };
}

export function validJournalTradeReview(review: JournalTradeReview) {
  return !!review && typeof review.reviewed === 'boolean' &&
    [review.before, review.after].every(text => typeof text === 'string' && text.length <= 5000) &&
    [review.playbook, review.emotion].every(text => typeof text === 'string' && text.length <= 80) &&
    Array.isArray(review.tags) && review.tags.length <= 12 &&
    review.tags.every(tag => typeof tag === 'string' && !!tag.trim() && tag.length <= 40);
}

export function validJournalTrade(trade: JournalTrade) {
  if (!trade || typeof trade.id !== 'string' || !trade.id ||
    !validOpenPositionDraft({ ...trade, averagePrice: trade.entryPrice }) ||
    !validCalendarDate(trade.entryDate) || !Number.isFinite(trade.fees) || trade.fees < 0 ||
    (trade.review !== undefined && !validJournalTradeReview(trade.review))) return false;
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
