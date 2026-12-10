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

/** Semanas da média móvel que a própria AAII publica junto da pesquisa. */
export const AAII_SMOOTH = 8;
/** Janela de referência do histórico: três anos de pesquisas. */
export const AAII_WINDOW = 156;

export const aaiiSpread = (series: AaiiSurvey[]) => series.map(survey => survey.bullish - survey.bearish);

/** A média móvel de {@link AAII_SMOOTH} semanas, indefinida enquanto não há semanas que bastem. */
export function aaiiSmoothed(values: number[], weeks = AAII_SMOOTH) {
  return values.map((_, index) => {
    if (index + 1 < weeks) return undefined;
    const window = values.slice(index + 1 - weeks, index + 1);
    return window.reduce((total, value) => total + value, 0) / weeks;
  });
}

export type AaiiStats = {
  /** Média e desvio da diferença na janela de referência. */
  average: number;
  deviation: number;
  /** Desvios que a leitura de hoje está da média. */
  zScore: number;
  /** Em que percentil da janela a leitura de hoje cai. */
  percentile: number;
  /**
   * A própria AAII chama de fora do comum o que passa de um desvio da média: é aí que a
   * pesquisa vira sinal de contramão, porque todo mundo já está do mesmo lado.
   */
  extreme?: 'optimism' | 'pessimism';
};

/** O retrato da diferença bull menos bear contra a própria história. */
export function aaiiStats(series: AaiiSurvey[], window = AAII_WINDOW): AaiiStats | undefined {
  const values = aaiiSpread(series).slice(-window);
  if (values.length < 2) return undefined;
  const current = values[values.length - 1];
  const average = values.reduce((total, value) => total + value, 0) / values.length;
  const deviation = Math.sqrt(
    values.reduce((total, value) => total + (value - average) ** 2, 0) / (values.length - 1));
  const zScore = deviation ? (current - average) / deviation : 0;
  const below = values.filter(value => value < current).length;
  return {
    average,
    deviation,
    zScore,
    percentile: below / (values.length - 1) * 100,
    extreme: zScore > 1 ? 'optimism' : zScore < -1 ? 'pessimism' : undefined,
  };
}
