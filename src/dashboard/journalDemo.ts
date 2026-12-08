import { calendarUTC, shiftCalendarDays } from './calendarDates.ts';
import type { JournalTrade } from './journalTrades.ts';

export function journalDemoTrades(today: string): JournalTrade[] {
  const symbols = ['ORBX', 'NRTX', 'DEMO-A', 'DEMO-B'];
  const offsets = [5.4, -2.1, 3.8, 1.6, -4.5, 6.2, 1.9, -1.6, 4.8, 8.7, -3.2, 2.4];
  return Array.from({ length: 15 }, (_, index) => {
    const side = index % 4 === 2 ? 'short' : 'long';
    const direction = side === 'long' ? 1 : -1;
    const entryPrice = 42 + (index * 7) % 62;
    const entry = shiftCalendarDays(today, (index - 14) * 3 - 10);
    const entryDay = calendarUTC(entry).getUTCDay();
    const entryDate = shiftCalendarDays(entry, entryDay === 0 ? -2 : entryDay === 6 ? -1 : 0);
    const end = shiftCalendarDays(entryDate, 4 + index % 3);
    const endDay = calendarUTC(end).getUTCDay();
    const exitDate = shiftCalendarDays(end, endDay === 0 ? 1 : endDay === 6 ? 2 : 0);
    return {
      id: 'demo-journal-' + index, ticker: symbols[index % symbols.length], side, shares: 12 + index * 3,
      entryDate, entryPrice, stop: index % 6 === 0 ? undefined : entryPrice - direction * (2 + index % 4), fees: 1.5,
      ...(index < offsets.length ? { exit: { date: exitDate, price: entryPrice + direction * offsets[index] } } : {}),
      ...(index % 3 === 1 ? { review: { before: 'Wait for price to confirm the setup.', after: 'Review the entry and risk.',
        playbook: 'Base Breakout', emotion: 'Focused', tags: ['Setup'], reviewed: index % 2 === 0 } } : {}),
    };
  });
}
