import { calendarUTC, shiftCalendarDays, validCalendarDate } from './calendarDates.ts';
import type { JournalTrade } from './journalTrades.ts';

export type JournalRange = { from?: string; to?: string };
export const allJournalDates: JournalRange = {};

export function journalTradesInRange(trades: JournalTrade[], { from, to }: JournalRange) {
  if (!from && !to) return trades;
  return trades.filter(trade => {
    const date = trade.exit?.date ?? trade.entryDate;
    return (!from || date >= from) && (!to || date <= to);
  });
}

export function validJournalRange(range: JournalRange) {
  if (!range || typeof range !== 'object' || Array.isArray(range)) return false;
  const { from, to } = range;
  return (from === undefined || validCalendarDate(from)) && (to === undefined || validCalendarDate(to)) &&
    (!from || !to || from <= to);
}

export function journalMonth(date: string, delta = 0) {
  const first = calendarUTC(date);
  first.setUTCDate(1);
  first.setUTCMonth(first.getUTCMonth() + delta);
  return first.toISOString().slice(0, 10);
}

export function journalCalendar(month: string, closed: readonly { date: string; pnl: number }[]) {
  const start = journalMonth(month);
  const end = journalMonth(start, 1);
  const days = new Map<string, { pnl: number; count: number }>();
  for (const trade of closed) {
    if (trade.date < start || trade.date >= end) continue;
    const day = days.get(trade.date) ?? { pnl: 0, count: 0 };
    days.set(trade.date, { pnl: day.pnl + trade.pnl, count: day.count + 1 });
  }
  const includeWeekend = [...days.keys()].some(date => [0, 6].includes(calendarUTC(date).getUTCDay()));
  const weekStart = shiftCalendarDays(start, -((calendarUTC(start).getUTCDay() + 6) % 7));
  const weeks = [];
  for (let week = weekStart; week < end; week = shiftCalendarDays(week, 7)) {
    const cells = Array.from({ length: includeWeekend ? 7 : 5 }, (_, index) => {
      const date = shiftCalendarDays(week, index);
      return { date, inMonth: date >= start && date < end, ...days.get(date) };
    });
    if (cells.some(cell => cell.inMonth)) weeks.push({ week, cells, pnl: cells.reduce((sum, cell) => sum + (cell.pnl ?? 0), 0),
      count: cells.reduce((sum, cell) => sum + (cell.count ?? 0), 0) });
  }
  return { weeks, includeWeekend };
}

export function journalDaysHeld(trade: JournalTrade, today: string) {
  const days = (calendarUTC(trade.exit?.date ?? today).getTime() - calendarUTC(trade.entryDate).getTime()) / 86_400_000;
  return Math.max(0, Math.round(days));
}

export function journalInitialRisk(trade: JournalTrade) {
  if (trade.stop === undefined) return undefined;
  return Math.max(0, (trade.entryPrice - trade.stop) * (trade.side === 'long' ? 1 : -1) * trade.shares);
}

const journalOverviewKinds = ['journal-exposure', 'journal-open-risk', 'journal-recent-trades', 'journal-performance', 'journal-pnl-curve', 'journal-calendar'] as const;
export type JournalOverviewKind = typeof journalOverviewKinds[number];
export function isJournalOverview(kind: string): kind is JournalOverviewKind {
  return journalOverviewKinds.some(item => item === kind);
}
