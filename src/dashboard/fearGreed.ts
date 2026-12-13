import { calendarUTC, nearestReportIndex } from './calendarDates.ts';

/**
 * O Fear & Greed da CNN: sete medidas em pé de igualdade, cada uma normalizada, numa nota de
 * 0 a 100. Momento do S&P 500 contra a média de 125 dias; força dos preços, pelas máximas
 * contra as mínimas de 52 semanas na NYSE; amplitude, pelo volume que sobe contra o que desce;
 * razão put/call de cinco dias; volatilidade, pelo VIX contra a média de 50 dias; demanda por
 * porto seguro, pela diferença entre ações e bonds em vinte dias; e demanda por junk bond,
 * pelo spread do high yield contra o grau de investimento.
 *
 * As sete séries ainda não existem aqui, então a caixa recebe a nota pronta e cuida do resto:
 * a faixa em que ela cai e as comparações com o passado.
 */
export const FEAR_GREED_ZONES = ['extreme-fear', 'fear', 'neutral', 'greed', 'extreme-greed'] as const;
export type FearGreedZone = typeof FEAR_GREED_ZONES[number];

/** As faixas da CNN, cada uma até o seu limite na nota de 0 a 100. */
export const FEAR_GREED_ZONE: Record<FearGreedZone, { name: string; upTo: number }> = {
  'extreme-fear': { name: 'Extreme Fear', upTo: 24 },
  fear: { name: 'Fear', upTo: 44 },
  neutral: { name: 'Neutral', upTo: 55 },
  greed: { name: 'Greed', upTo: 75 },
  'extreme-greed': { name: 'Extreme Greed', upTo: 100 },
};

export const fearGreedZoneOf = (score: number): FearGreedZone =>
  FEAR_GREED_ZONES.find(zone => score <= FEAR_GREED_ZONE[zone].upTo) ?? 'extreme-greed';

/** Um dia: a nota fechada. */
export type FearGreedDay = { date: string; score: number };

/** Pregões da média móvel do gráfico: um mês. */
export const FEAR_GREED_SMOOTH = 21;
/** A linha que divide medo de ganância, e a faixa neutra em volta dela. */
export const FEAR_GREED_MIDDLE = 50;

/** As comparações que a CNN põe embaixo do mostrador. */
export const FEAR_GREED_BACK = [
  { label: 'Previous close', days: 1 },
  { label: '1 week ago', days: 7 },
  { label: '1 month ago', days: 30 },
  { label: '1 quarter ago', days: 91 },
  { label: '6 months ago', days: 182 },
  { label: '1 year ago', days: 365 },
] as const;

/**
 * O dia mais próximo de {@link days} atrás do último da série. Nada quando a série não
 * chega lá: melhor um traço do que uma comparação com o começo do histórico.
 */
export function fearGreedBack(series: FearGreedDay[], days: number): FearGreedDay | undefined {
  if (series.length < 2) return undefined;
  if (days <= 1) return series[series.length - 2];
  const times = series.map(day => calendarUTC(day.date).getTime());
  const target = times[times.length - 1] - days * 86_400_000;
  if (target < times[0]) return undefined;
  return series[nearestReportIndex(times.slice(0, -1), target)];
}
