import { isWeekday, shiftCalendarDays } from './calendarDates.ts';
import type { FearGreedDay } from './fearGreed.ts';
import { wobble } from './cyclePreview.ts';

/**
 * Série de demonstração até existir uma fonte: dois anos de pregões, com a nota passeando
 * pelas cinco faixas — sustos curtos e fundos, ganância mais demorada, que é como o índice
 * costuma andar.
 */
const PREVIEW_DAYS = 520;

export function previewFearGreed(days = PREVIEW_DAYS, last = '2026-12-09'): FearGreedDay[] {
  const series: FearGreedDay[] = [];
  for (let back = 0; series.length < days; back++) {
    const date = shiftCalendarDays(last, -back);
    if (!isWeekday(date)) continue;
    const index = series.length;
    const swing = Math.sin(index / 34) * 26 + Math.sin(index / 11 + 1.7) * 13;
    const panic = Math.max(0, Math.sin(index / 97 + 2.2)) ** 6 * 34;
    series.unshift({ date, score: Math.max(2, Math.min(98, Math.round(56 + swing - panic + 5 * wobble(index)))) });
  }
  return series;
}
