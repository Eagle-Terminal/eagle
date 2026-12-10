import { confirmPhases, deadBand } from './cyclePhase.ts';

/**
 * O relógio de investimento do Merrill Lynch (Trevor Greetham, 2004). O crescimento entra
 * pelo nível — acima ou abaixo da tendência, o hiato do produto — e a inflação pela direção,
 * acelerando ou desacelerando. O ciclo gira no sentido horário a partir da reflação.
 */
export const CLOCK_PHASES = ['reflation', 'goldilocks', 'overheat', 'stagflation'] as const;
export type ClockPhase = typeof CLOCK_PHASES[number];

/**
 * Os nomes de mesa e o canto do mostrador em que cada fase fica. O canto de crescimento
 * acima da tendência com inflação caindo é o Goldilocks — nem quente nem frio —, que é
 * como o mercado chama, e não a "recuperação" do relatório original.
 *
 * O apetite por risco segue o crescimento: com a economia acima da tendência é risk on,
 * abaixo é risk off, e a inflação diz qual ativo dentro de cada lado.
 */
export const CLOCK_PHASE: Record<ClockPhase, {
  name: string;
  above: boolean;
  rising: boolean;
  risk: 'Risk on' | 'Risk off';
}> = {
  reflation: { name: 'Reflation', above: false, rising: false, risk: 'Risk off' },
  goldilocks: { name: 'Goldilocks', above: true, rising: false, risk: 'Risk on' },
  overheat: { name: 'Overheat', above: true, rising: true, risk: 'Risk on' },
  stagflation: { name: 'Stagflation', above: false, rising: true, risk: 'Risk off' },
};

export const clockPhaseOf = (above: boolean, rising: boolean): ClockPhase =>
  above ? (rising ? 'overheat' : 'goldilocks') : (rising ? 'stagflation' : 'reflation');

/** Um mês: o hiato do produto e a inflação cheia, as duas séries que o modelo pede. */
export type ClockMonth = { month: string; gap: number; inflation: number };
export type ClockReading = ClockMonth & {
  /** Variação da inflação em três meses: é ela, e não o nível, que dá o eixo horizontal. */
  drift: number;
  /** A fase que o painel assume, já confirmada. */
  phase: ClockPhase;
  /** A fase que a leitura crua do mês daria, confirmada ou não. */
  raw: ClockPhase;
};

/** Meses que a inflação olha para trás. */
const CLOCK_DRIFT = 3;

/** Classifica cada mês da série pelo cruzamento do nível do crescimento com a direção da inflação. */
export function investmentClock(series: ClockMonth[]): ClockReading[] {
  const months = series.map((item, index) => {
    const drift = index < CLOCK_DRIFT ? 0 : item.inflation - series[index - CLOCK_DRIFT].inflation;
    return { level: item.gap, drift, raw: clockPhaseOf(item.gap > 0, drift > 0) };
  });
  const phases = confirmPhases(
    months,
    deadBand(months.map(month => month.level)),
    deadBand(months.slice(CLOCK_DRIFT).map(month => month.drift)),
  );
  return series.map((item, index) => ({
    ...item, drift: months[index].drift, raw: months[index].raw, phase: phases[index],
  }));
}
