/**
 * As peças das séries de demonstração das caixas de ciclo, enquanto não há fonte ligada.
 * Tudo preso ao mês, para a série não mudar a cada abertura do painel.
 */

/** Ruído determinístico entre -0,5 e 0,5. */
export const wobble = (index: number) => {
  const value = Math.sin(index * 12.9898) * 43758.5453;
  return (value - Math.floor(value)) - 0.5;
};

/** A onda do ciclo, em meses. */
export const wave = (index: number, cycle: number, lag = 0) =>
  Math.sin(2 * Math.PI * (index - lag) / cycle);

export const monthLabel = (index: number) =>
  `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;

/** Os dados saem com atraso, então as séries terminam no mês anterior ao corrente. */
export function lastClosedMonth() {
  const now = new Date();
  return now.getUTCFullYear() * 12 + now.getUTCMonth() - 1;
}
