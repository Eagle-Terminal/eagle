import type { ClockMonth } from './investmentClock.ts';

/**
 * Série de demonstração até existir uma fonte: um ciclo de quatro anos em que a inflação
 * segue o crescimento de longe, que é o que faz o relógio girar.
 */
const CYCLE = 48;
/** A inflação vem bem atrás: menos de um quarto do ciclo e o relógio giraria ao contrário,
    porque o eixo horizontal é a direção da inflação, que já adianta um quarto de volta. */
const INFLATION_LAG = 20;
const PREVIEW_MONTHS = 72;

/** Ruído preso ao mês, para a série não mudar a cada abertura do painel. */
const wobble = (index: number) => {
  const value = Math.sin(index * 12.9898) * 43758.5453;
  return (value - Math.floor(value)) - 0.5;
};

const wave = (index: number, lag: number) => Math.sin(2 * Math.PI * (index - lag) / CYCLE);

const monthLabel = (index: number) =>
  `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;

/** Os dados saem com atraso, então a série termina no mês anterior ao corrente. */
export function previewClockSeries(months = PREVIEW_MONTHS, last?: number): ClockMonth[] {
  const now = new Date();
  const end = last ?? now.getUTCFullYear() * 12 + now.getUTCMonth() - 1;
  return Array.from({ length: months }, (_, offset) => {
    const index = end - months + 1 + offset;
    return {
      month: monthLabel(index),
      gap: Number((1.2 * wave(index, 0) + 0.18 * wobble(index)).toFixed(3)),
      inflation: Number((2.3 + 1.5 * wave(index, INFLATION_LAG) + 0.1 * wobble(index + 7)).toFixed(3)),
    };
  });
}
