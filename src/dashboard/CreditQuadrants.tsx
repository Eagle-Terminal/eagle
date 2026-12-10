import { useMemo } from 'react';
import { CREDIT_PHASE, creditCycle } from './creditCycle.ts';
import type { CreditMonth, CreditPhase } from './creditCycle.ts';
import { previewCreditSeries } from './creditCyclePreview.ts';
import { Quadrants } from './Quadrants.tsx';
import type { Quadrant } from './Quadrants.tsx';

/** A grade gira no horário a partir da expansão, no canto do crédito barato e calmo. */
const CELLS: Quadrant[] = ([
  ['expansion', 'growth'], ['downturn', 'heat'], ['recovery', 'cold'], ['repair', 'stress'],
] as [CreditPhase, Quadrant['tone']][]).map(([phase, tone]) => ({
  key: phase,
  name: CREDIT_PHASE[phase].name,
  note: `Spreads ${CREDIT_PHASE[phase].wide ? 'wide' : 'tight'} \u00b7 ${CREDIT_PHASE[phase].widening ? 'Widening' : 'Narrowing'}`,
  tone,
}));

/** As quatro fases do ciclo de crédito das mesas, com a de agora acesa. */
export function CreditQuadrants({ series }: {
  /** Sem fonte real ainda: a caixa cai na série de demonstração. */
  series?: CreditMonth[];
}) {
  const readings = useMemo(() => creditCycle(series ?? previewCreditSeries()), [series]);
  return <Quadrants cells={CELLS} current={readings[readings.length - 1]?.phase} />;
}
