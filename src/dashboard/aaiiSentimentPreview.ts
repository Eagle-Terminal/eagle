import { shiftCalendarDays } from './calendarDates.ts';
import { AAII_AVERAGE } from './aaiiSentiment.ts';
import type { AaiiSurvey } from './aaiiSentiment.ts';
import { wobble } from './cyclePreview.ts';

/**
 * Série de demonstração até existir uma fonte: dois anos de quintas-feiras em volta das
 * médias históricas da pesquisa, com o pessimismo andando contra o otimismo.
 */
const PREVIEW_WEEKS = 104;
const PREVIEW_LAST = '2026-12-03';

export function previewAaiiSurveys(weeks = PREVIEW_WEEKS, last = PREVIEW_LAST): AaiiSurvey[] {
  return Array.from({ length: weeks }, (_, index) => {
    const week = index - weeks + 1;
    const swing = 11 * Math.sin(index / 9) + 6 * Math.sin(index / 3.1 + 1.2) + 4 * wobble(index);
    const bullish = Math.max(15, Math.min(60, AAII_AVERAGE.bullish + swing));
    const bearish = Math.max(15, Math.min(60, AAII_AVERAGE.bearish - swing * 0.8 + 3 * wobble(index + 11)));
    /* O neutro sai das duas pontas já arredondadas, senão as três não fecham em cem. */
    const round = (value: number) => Number(value.toFixed(1));
    const up = round(bullish);
    const down = round(bearish);
    return { date: shiftCalendarDays(last, week * 7), bullish: up, bearish: down, neutral: round(100 - up - down) };
  });
}
