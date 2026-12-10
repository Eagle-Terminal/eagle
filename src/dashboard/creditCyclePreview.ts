import type { CreditMonth } from './creditCycle.ts';
import { lastClosedMonth, monthLabel, wave, wobble } from './cyclePreview.ts';

/**
 * Série de demonstração até existir uma fonte: o spread high yield em pontos percentuais,
 * num ciclo de sete anos entre uns 2,3 e uns 7,5. A caixa precisa de bem mais história do
 * que mostra, porque a mediana de referência olha dez anos para trás.
 */
const CYCLE = 84;
const PREVIEW_MONTHS = 300;

export function previewCreditSeries(months = PREVIEW_MONTHS, last?: number): CreditMonth[] {
  const end = last ?? lastClosedMonth();
  return Array.from({ length: months }, (_, offset) => {
    const index = end - months + 1 + offset;
    return {
      month: monthLabel(index),
      spread: Number((4.9 + 2.6 * wave(index, CYCLE) + 0.3 * wobble(index + 3)).toFixed(3)),
    };
  });
}
