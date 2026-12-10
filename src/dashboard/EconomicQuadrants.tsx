import { useMemo } from 'react';
import { CLOCK_PHASE, investmentClock } from './investmentClock.ts';
import type { ClockMonth, ClockPhase } from './investmentClock.ts';
import { previewClockSeries } from './investmentClockPreview.ts';
import { Quadrants } from './Quadrants.tsx';
import type { Quadrant } from './Quadrants.tsx';

const arrow = (up: boolean) => up ? '↑' : '↓';

/** A grade segue o mostrador do relatório: reflação embaixo à esquerda, girando no horário. */
const CELLS: Quadrant[] = ([
  ['goldilocks', 'growth'], ['overheat', 'heat'], ['reflation', 'cold'], ['stagflation', 'stress'],
] as [ClockPhase, Quadrant['tone']][]).map(([phase, tone]) => ({
  key: phase,
  name: CLOCK_PHASE[phase].name,
  note: `Growth ${arrow(CLOCK_PHASE[phase].above)} · Inflation ${arrow(CLOCK_PHASE[phase].rising)}`,
  risk: CLOCK_PHASE[phase].risk,
  tone,
}));

/** As quatro fases do relógio do Merrill Lynch, com a de agora acesa. */
export function EconomicQuadrants({ series }: {
  /** Sem fonte real ainda: a caixa cai na série de demonstração. */
  series?: ClockMonth[];
}) {
  const readings = useMemo(() => investmentClock(series ?? previewClockSeries()), [series]);
  return <Quadrants cells={CELLS} current={readings[readings.length - 1]?.phase} />;
}
