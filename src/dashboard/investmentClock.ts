/**
 * O relógio de investimento do Merrill Lynch (Trevor Greetham, 2004). O crescimento entra
 * pelo nível — acima ou abaixo da tendência, o hiato do produto — e a inflação pela direção,
 * acelerando ou desacelerando. O ciclo gira no sentido horário a partir da reflação.
 */
export const CLOCK_PHASES = ['reflation', 'recovery', 'overheat', 'stagflation'] as const;
export type ClockPhase = typeof CLOCK_PHASES[number];

/** Os nomes do relatório e o canto do mostrador em que cada fase fica. */
export const CLOCK_PHASE: Record<ClockPhase, { name: string; above: boolean; rising: boolean }> = {
  reflation: { name: 'Reflation', above: false, rising: false },
  recovery: { name: 'Recovery', above: true, rising: false },
  overheat: { name: 'Overheat', above: true, rising: true },
  stagflation: { name: 'Stagflation', above: false, rising: true },
};

export const clockPhaseOf = (above: boolean, rising: boolean): ClockPhase =>
  above ? (rising ? 'overheat' : 'recovery') : (rising ? 'stagflation' : 'reflation');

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

/** Meses que a inflação olha para trás, e meses que uma fase nova precisa repetir para valer. */
const CLOCK_DRIFT = 3;
const CLOCK_CONFIRM = 2;

function deviation(values: number[]) {
  if (values.length < 2) return 0;
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  return Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / (values.length - 1));
}

/**
 * Classifica cada mês da série. Uma fase nova só entra quando os dois eixos passam da banda
 * morta — um quarto do desvio da própria série — e repetem por {@link CLOCK_CONFIRM} meses;
 * sem isso o painel trocaria de quadrante a cada dado ruim.
 */
export function investmentClock(series: ClockMonth[]): ClockReading[] {
  const drifts = series.map((item, index) =>
    index < CLOCK_DRIFT ? 0 : item.inflation - series[index - CLOCK_DRIFT].inflation);
  const gapBand = deviation(series.map(item => item.gap)) / 4;
  const driftBand = deviation(drifts.slice(CLOCK_DRIFT)) / 4;
  let phase: ClockPhase | undefined;
  let candidate: ClockPhase | undefined;
  let streak = 0;
  return series.map((item, index) => {
    const drift = drifts[index];
    const raw = clockPhaseOf(item.gap > 0, drift > 0);
    if (phase === undefined) phase = raw;
    else if (raw === phase) { candidate = undefined; streak = 0; }
    else if (Math.abs(item.gap) > gapBand && Math.abs(drift) > driftBand) {
      streak = raw === candidate ? streak + 1 : 1;
      candidate = raw;
      if (streak >= CLOCK_CONFIRM) { phase = raw; candidate = undefined; streak = 0; }
    }
    return { ...item, drift, raw, phase };
  });
}
