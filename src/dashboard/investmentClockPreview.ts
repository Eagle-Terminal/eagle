import type { ClockMonth } from './investmentClock.ts';
import { lastClosedMonth, monthLabel, wave, wobble } from './cyclePreview.ts';

/**
 * Série de demonstração até existir uma fonte: um ciclo de quatro anos em que a inflação
 * segue o crescimento de longe, que é o que faz o relógio girar.
 */
const CYCLE = 48;
/** A inflação vem bem atrás: menos de um quarto do ciclo e o relógio giraria ao contrário,
    porque o eixo horizontal é a direção da inflação, que já adianta um quarto de volta. */
const INFLATION_LAG = 20;
const PREVIEW_MONTHS = 72;

export function previewClockSeries(months = PREVIEW_MONTHS, last?: number): ClockMonth[] {
  const end = last ?? lastClosedMonth();
  return Array.from({ length: months }, (_, offset) => {
    const index = end - months + 1 + offset;
    return {
      month: monthLabel(index),
      gap: Number((1.2 * wave(index, CYCLE) + 0.18 * wobble(index)).toFixed(3)),
      inflation: Number((2.3 + 1.5 * wave(index, CYCLE, INFLATION_LAG) + 0.1 * wobble(index + 7)).toFixed(3)),
    };
  });
}
