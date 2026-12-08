import { shiftCalendarDays } from './calendarDates.ts';
import { averageExposure } from './naaimExposure.ts';
import type { NaaimReport } from './naaimExposure.ts';

export const PREVIEW_NAAIM_REPORTS: NaaimReport[] = Array.from({ length: 52 }, (_, index) => {
  const week = index / 5;
  const center = 69 + 21 * Math.sin(week) + 10 * Math.cos(week * 2.4) + 6 * Math.sin(index * 2.1);
  const responses = [-48, -22, 4, 17, 25, 41].map((offset, manager) =>
    Math.round(center + offset + 8 * Math.sin(week * (manager + 1))));
  const exposure = averageExposure(responses) ?? 0;
  return { date: shiftCalendarDays('2026-03-18', (index - 51) * 7), exposure };
});
