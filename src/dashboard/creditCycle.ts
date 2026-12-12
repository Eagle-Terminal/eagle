import { confirmPhases, deadBand } from './cyclePhase.ts';

/**
 * O ciclo de crédito das mesas — expansão, piora, conserto e recuperação —, o mesmo que o FMI,
 * a Western Asset e a Loomis Sayles descrevem. O nível entra pelo preço do crédito, o spread
 * high yield contra a mediana de toda a história que a caixa tem, e a direção pela variação
 * de três meses. A referência é a história inteira, e não uma janela que corre atrás do spread:
 * uma janela curta persegue o preço, o nível vira cópia da direção e a caixa anda na diagonal
 * em vez de girar.
 * Os dois eixos saem da mesma série: a direção adianta um quarto de volta por construção, e é
 * isso que faz o ciclo girar no horário sem precisar de atraso nenhum entre eles.
 */
export const CREDIT_PHASES = ['expansion', 'downturn', 'repair', 'recovery'] as const;
export type CreditPhase = typeof CREDIT_PHASES[number];

/** Os nomes das mesas e o canto da grade em que cada fase fica. */
export const CREDIT_PHASE: Record<CreditPhase, { name: string; wide: boolean; widening: boolean }> = {
  expansion: { name: 'Expansion', wide: false, widening: false },
  downturn: { name: 'Downturn', wide: false, widening: true },
  repair: { name: 'Repair', wide: true, widening: true },
  recovery: { name: 'Recovery', wide: true, widening: false },
};

export const creditPhaseOf = (wide: boolean, widening: boolean): CreditPhase =>
  wide ? (widening ? 'repair' : 'recovery') : (widening ? 'downturn' : 'expansion');

/** Um mês: o spread high yield em pontos percentuais, a única série que o modelo pede. */
export type CreditMonth = { month: string; spread: number };
export type CreditReading = CreditMonth & {
  /** Distância do spread para a mediana da história que a caixa tem. */
  level: number;
  /** Variação do spread em três meses: é ela que dá o eixo horizontal. */
  drift: number;
  /** A fase que o painel assume, já confirmada. */
  phase: CreditPhase;
  /** A fase que a leitura crua do mês daria, confirmada ou não. */
  raw: CreditPhase;
};

/** Meses que a direção olha para trás. */
const CREDIT_DRIFT = 3;

function median(values: number[]) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Classifica cada mês da série pelo cruzamento do nível do spread com a direção dele. */
export function creditCycle(series: CreditMonth[]): CreditReading[] {
  const reference = median(series.map(item => item.spread));
  const months = series.map((item, index) => {
    const level = item.spread - reference;
    const drift = index < CREDIT_DRIFT ? 0 : item.spread - series[index - CREDIT_DRIFT].spread;
    return { level, drift, raw: creditPhaseOf(level > 0, drift > 0) };
  });
  const phases = confirmPhases(
    months,
    deadBand(months.map(month => month.level)),
    deadBand(months.slice(CREDIT_DRIFT).map(month => month.drift)),
  );
  return series.map((item, index) => ({ ...item, ...months[index], phase: phases[index] }));
}
