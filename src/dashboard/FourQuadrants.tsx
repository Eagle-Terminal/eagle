import { useMemo } from 'react';
import { CLOCK_PHASE, investmentClock } from './investmentClock.ts';
import type { ClockMonth, ClockPhase } from './investmentClock.ts';
import { previewClockSeries } from './investmentClockPreview.ts';

/** A grade segue o mostrador do relatório: reflação embaixo à esquerda, girando no horário. */
const CORNERS: ClockPhase[] = ['recovery', 'overheat', 'reflation', 'stagflation'];
const arrow = (up: boolean) => up ? '↑' : '↓';

/** As quatro fases do relógio do Merrill Lynch em grade, com a de agora acesa. */
export function FourQuadrants({ series }: {
  /** Sem fonte real ainda: a caixa cai na série de demonstração. */
  series?: ClockMonth[];
}) {
  const readings = useMemo(() => investmentClock(series ?? previewClockSeries()), [series]);
  const current = readings[readings.length - 1]?.phase;
  return <div className="quadrants">
    {CORNERS.map(corner => {
      const phase = CLOCK_PHASE[corner];
      return <div key={corner} className="quadrant" data-phase={corner} data-current={corner === current || undefined}>
        <strong>{phase.name}</strong>
        <small>Growth {arrow(phase.above)} · Inflation {arrow(phase.rising)}</small>
      </div>;
    })}
  </div>;
}
