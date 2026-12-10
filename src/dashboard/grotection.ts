import { movingAverage } from './seriesMath.ts';

/**
 * Grotection: proteger ou crescer. Cada linha olha quantos papéis do índice ou da watchlist
 * fecharam acima de uma média móvel, e a fatia que isso dá põe a linha em um dos três
 * estados. Amplitude é isso: o índice pode subir com dez ações, mas se a maioria está abaixo
 * da própria média, o que se vê é um mercado estreito.
 */
export const GROTECTION_STATES = ['protect', 'neutral', 'grow'] as const;
export type GrotectionState = typeof GROTECTION_STATES[number];

export const GROTECTION_STATE: Record<GrotectionState, { name: string; arrow: string }> = {
  protect: { name: 'PROTECT', arrow: '↓' },
  neutral: { name: 'NEUTRAL', arrow: '↔' },
  grow: { name: 'GROW', arrow: '↑' },
};

/** Acima disso a maioria manda; abaixo, a maioria já virou. No meio ninguém manda. */
export const GROTECTION_GROW = 60;
export const GROTECTION_PROTECT = 40;

export const grotectionStateOf = (share: number): GrotectionState =>
  share >= GROTECTION_GROW ? 'grow' : share <= GROTECTION_PROTECT ? 'protect' : 'neutral';

export const MOVING_AVERAGE_TYPES = ['sma', 'ema', 'wma'] as const;
export type MovingAverageType = typeof MOVING_AVERAGE_TYPES[number];
export type MovingAverage = { period: number; type: MovingAverageType };
export const MOVING_AVERAGE_PERIODS = [5, 8, 10, 20, 21, 30, 50, 65, 100, 150, 200];
export const averageLabel = ({ period, type }: MovingAverage) => `${period}${type}`;

/** As três linhas que o usuário configura; a dos líderes segue a curta. */
export const GROTECTION_HORIZONS = [
  { key: 'short', name: 'Short term' },
  { key: 'medium', name: 'Medium term' },
  { key: 'long', name: 'Long term' },
] as const;
export type GrotectionHorizon = typeof GROTECTION_HORIZONS[number]['key'];

/** A fonte: um índice, com peso e portanto com líderes, ou uma watchlist do usuário. */
export type GrotectionSource = { kind: 'index' | 'list'; id: string };
export type GrotectionSettings = { source: GrotectionSource } & Record<GrotectionHorizon, MovingAverage>;

export const defaultGrotection: GrotectionSettings = {
  source: { kind: 'index', id: 'SPY' },
  short: { period: 21, type: 'ema' },
  medium: { period: 50, type: 'sma' },
  long: { period: 200, type: 'sma' },
};

const validAverage = (value: unknown): value is MovingAverage => {
  const average = value as MovingAverage;
  return !!average && typeof average === 'object'
    && Number.isInteger(average.period) && average.period > 1 && average.period <= 400
    && MOVING_AVERAGE_TYPES.includes(average.type);
};

export function validGrotection(value: unknown): value is GrotectionSettings {
  const settings = value as GrotectionSettings;
  return !!settings && typeof settings === 'object'
    && !!settings.source && (settings.source.kind === 'index' || settings.source.kind === 'list')
    && typeof settings.source.id === 'string' && settings.source.id.length > 0
    && GROTECTION_HORIZONS.every(({ key }) => validAverage(settings[key]));
}

/** A média móvel escolhida, barra a barra, indefinida enquanto não há barras que bastem. */
export function averageSeries(values: number[], { period, type }: MovingAverage): (number | undefined)[] {
  if (type === 'sma') return movingAverage(values, period);
  if (type === 'wma') {
    const weight = period * (period + 1) / 2;
    return values.map((_, index) => {
      if (index + 1 < period) return undefined;
      let total = 0;
      for (let step = 0; step < period; step++) total += values[index - period + 1 + step] * (step + 1);
      return total / weight;
    });
  }
  /* A exponencial nasce da simples das primeiras barras, que é como todo gráfico a inicia. */
  const factor = 2 / (period + 1);
  const result: (number | undefined)[] = [];
  let previous: number | undefined;
  values.forEach((value, index) => {
    if (index + 1 < period) return result.push(undefined);
    if (previous === undefined) {
      previous = values.slice(0, period).reduce((total, item) => total + item, 0) / period;
      return result.push(previous);
    }
    previous = value * factor + previous * (1 - factor);
    result.push(previous);
  });
  return result;
}

export type GrotectionPrices = Record<string, Record<string, number>>;
export type GrotectionDay = { date: string; above: number; count: number; share: number };

/** Quantos dos papéis fecharam acima da média escolhida, em cada pregão. */
export function grotectionBreadth(symbols: string[], prices: GrotectionPrices, average: MovingAverage): GrotectionDay[] {
  const dates = [...new Set(symbols.flatMap(symbol => Object.keys(prices[symbol] ?? {})))].sort();
  const tally = dates.map(date => ({ date, above: 0, count: 0, share: 0 }));
  const byDate = new Map(dates.map((date, index) => [date, index]));
  for (const symbol of symbols) {
    const closes = Object.entries(prices[symbol] ?? {}).sort(([first], [second]) => first < second ? -1 : 1);
    const line = averageSeries(closes.map(([, close]) => close), average);
    closes.forEach(([date, close], index) => {
      const slot = tally[byDate.get(date) ?? -1];
      const value = line[index];
      if (!slot || value === undefined) return;
      slot.count++;
      if (close > value) slot.above++;
    });
  }
  return tally.filter(day => day.count).map(day => ({ ...day, share: day.above / day.count * 100 }));
}

export type GrotectionReading = GrotectionDay & {
  state: GrotectionState;
  /** Quando o estado de agora começou, e de qual estado ele veio. */
  since?: { date: string; from: GrotectionState };
};

/** A leitura de hoje, com a data em que ela virou. */
export function grotectionReading(breadth: GrotectionDay[]): GrotectionReading | undefined {
  const last = breadth[breadth.length - 1];
  if (!last) return undefined;
  const state = grotectionStateOf(last.share);
  let index = breadth.length - 1;
  while (index > 0 && grotectionStateOf(breadth[index - 1].share) === state) index--;
  const since = index > 0
    ? { date: breadth[index].date, from: grotectionStateOf(breadth[index - 1].share) }
    : undefined;
  return { ...last, state, since };
}
