/**
 * A pesquisa semanal da AAII, publicada às quintas: de cada cem investidores pessoa física,
 * quantos esperam alta, quantos esperam queda e quantos não esperam nem uma coisa nem outra
 * nos próximos seis meses. As três somam cem. A leitura que as mesas acompanham é a quarta,
 * bull menos bear, em pontos percentuais.
 *
 * As médias de toda a história da pesquisa, desde 1987, são 37,5% de alta, 31,5% de neutro
 * e 31,0% de queda — é contra elas que uma semana parece otimista ou pessimista demais.
 */
export type AaiiSurvey = { date: string; bullish: number; neutral: number; bearish: number };

export const AAII_AVERAGE = { bullish: 37.5, neutral: 31.5, bearish: 31 } as const;

/** As fatias da barra, na ordem em que a AAII as empilha. */
export const AAII_SLICES = ['bullish', 'neutral', 'bearish'] as const;
export type AaiiSlice = typeof AAII_SLICES[number];

/** As leituras do topo do painel: as duas pontas da pesquisa e a diferença entre elas. */
export const AAII_READINGS = [
  { key: 'bullish', name: 'Bullish', unit: '%' },
  { key: 'bearish', name: 'Bearish', unit: '%' },
  { key: 'spread', name: 'Bull − Bear', unit: ' pp' },
] as const;
export type AaiiReading = typeof AAII_READINGS[number]['key'];

export const aaiiValue = (survey: AaiiSurvey, reading: AaiiReading) =>
  reading === 'spread' ? survey.bullish - survey.bearish : survey[reading];

/** Quanto a leitura andou desde a pesquisa anterior, em pontos percentuais. */
export function aaiiWeekChange(series: AaiiSurvey[], reading: AaiiReading) {
  if (series.length < 2) return undefined;
  return aaiiValue(series[series.length - 1], reading) - aaiiValue(series[series.length - 2], reading);
}

/** Acima da média histórica é otimismo; abaixo, pessimismo. Vale para as três fatias. */
export const aaiiAgainstAverage = (survey: AaiiSurvey, slice: AaiiSlice) =>
  survey[slice] - AAII_AVERAGE[slice];
