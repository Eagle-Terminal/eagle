import { shiftCalendarDays } from './calendarDates.ts';
import type { CotMarket } from './cotPositioning.ts';

const sampleMarkets = [
  { id: 'ES', name: 'S&P 500 E-mini', scale: 1.15, phase: 0 },
  { id: 'GC', name: 'Gold', scale: .54, phase: 1.7 },
  { id: 'CL', name: 'WTI Crude Oil', scale: .83, phase: 3.2 },
];

export const PREVIEW_COT_MARKETS: CotMarket[] = sampleMarkets.map(({ id, name, scale, phase }) => ({
  id,
  name,
  reports: Array.from({ length: 52 }, (_, index) => {
    const week = index / 7;
    const noncommercial = Math.round(scale * (51_000 + 39_000 * Math.sin(week + phase) +
      11_000 * Math.cos(week * 2.8 + phase) + 4_600 * Math.sin(index * 2.31 + phase)));
    const nonreportable = Math.round(scale * (12_000 * Math.sin(week * 1.3 + phase) - 7_000 +
      2_500 * Math.cos(index * 1.77 + phase)));
    const commercial = -noncommercial - nonreportable;
    const short = Math.round(scale * (197_000 + 8_000 * Math.cos(week / 2 + phase)));
    const retailShort = Math.round(short / 4);
    return {
      date: shiftCalendarDays('2026-03-17', (index - 51) * 7),
      positions: {
        commercial: { long: short + commercial, short },
        noncommercial: { long: short + noncommercial, short },
        nonreportable: { long: retailShort + nonreportable, short: retailShort },
      },
    };
  }),
}));
