/**
 * O que as duas caixas de ciclo têm em comum. Cada mês dá uma leitura crua pelo cruzamento
 * de um nível com uma direção, mas a fase do painel só muda quando os dois eixos passam da
 * banda morta e a leitura nova repete. Sem isso a caixa trocaria de quadrante a cada dado ruim.
 */

/** Meses que uma fase nova precisa repetir para valer. */
const CONFIRM = 2;

export function deviation(values: number[]) {
  if (values.length < 2) return 0;
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  return Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / (values.length - 1));
}

/** A banda morta de um eixo: um quarto do desvio da própria série. */
export const deadBand = (values: number[]) => deviation(values) / 4;

/** A fase confirmada de cada mês, na ordem da série. */
export function confirmPhases<P extends string>(
  months: { raw: P; level: number; drift: number }[],
  levelBand: number,
  driftBand: number,
): P[] {
  let phase: P | undefined;
  let candidate: P | undefined;
  let streak = 0;
  return months.map(month => {
    if (phase === undefined) phase = month.raw;
    else if (month.raw === phase) { candidate = undefined; streak = 0; }
    else if (Math.abs(month.level) > levelBand && Math.abs(month.drift) > driftBand) {
      streak = month.raw === candidate ? streak + 1 : 1;
      candidate = month.raw;
      if (streak >= CONFIRM) { phase = month.raw; candidate = undefined; streak = 0; }
    }
    return phase;
  });
}
