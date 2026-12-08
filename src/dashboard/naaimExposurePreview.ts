import { isWeekday, shiftCalendarDays } from './calendarDates.ts';
import { averageExposure, naaimBenchmarks } from './naaimExposure.ts';
import type { NaaimPrices, NaaimReport } from './naaimExposure.ts';

export const PREVIEW_NAAIM_REPORTS: NaaimReport[] = Array.from({ length: 260 }, (_, index) => {
  const week = index / 5;
  const center = 69 + 21 * Math.sin(week) + 10 * Math.cos(week * 2.4) + 6 * Math.sin(index * 2.1);
  const responses = [-48, -22, 4, 17, 25, 41].map((offset, manager) =>
    Math.round(center + offset + 8 * Math.sin(week * (manager + 1))));
  const exposure = averageExposure(responses) ?? 0;
  return { date: shiftCalendarDays('2026-03-18', (index - 259) * 7), exposure };
});

export const PREVIEW_NAAIM_PRICES: NaaimPrices = {};
for (const [index, symbol] of naaimBenchmarks.entries()) {
  const prices: Record<string, number> = {};
  const start = PREVIEW_NAAIM_REPORTS[0].date;
  let close = 250 + index * 75;
  for (let day = 0; day <= 259 * 7; day++) {
    const date = shiftCalendarDays(start, day);
    if (!isWeekday(date)) continue;
    const movement = .00055 + .006 * Math.sin(day * .88 + index) + .0021 * Math.sin(day * .032 + index);
    close *= 1 + movement * (1 + index * .35);
    prices[date] = close;
  }
  PREVIEW_NAAIM_PRICES[symbol] = prices;
}
