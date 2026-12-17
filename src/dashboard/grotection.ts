import { movingAverage } from './seriesMath.ts';

/**
 * Grotection: proteger ou crescer. Cada linha faz uma pergunta de sim ou não sobre cada papel
 * do índice ou da watchlist — está acima da média de 200? o RSI passou de 50? — e a fatia que
 * responde sim põe a linha em um dos três estados. Amplitude é isso: o índice pode subir com
 * dez ações, mas se a maioria responde não, o que se vê é um mercado estreito.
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

/**
 * Os indicadores. Cada um devolve sim ou não para um papel em um pregão, que é tudo que a
 * amplitude precisa; o que muda de um para o outro é a pergunta e os números dela.
 */
export type GrotectionTest =
  | { kind: 'average'; period: number; type: MovingAverageType }
  | { kind: 'rsi'; period: number; level: number }
  | { kind: 'change'; period: number; level: number }
  | { kind: 'range'; period: number };
export type GrotectionTestKind = GrotectionTest['kind'];

export const GROTECTION_TESTS: Record<GrotectionTestKind, {
  name: string;
  question: string;
  level?: { name: string; min: number; max: number };
  average?: true;
}> = {
  average: { name: 'Moving average', question: 'closed above the moving average', average: true },
  rsi: { name: 'RSI', question: 'has RSI above the level', level: { name: 'above', min: 1, max: 99 } },
  change: { name: 'Change', question: 'changed more than the level', level: { name: 'above %', min: -100, max: 100 } },
  range: { name: 'Range', question: 'closed in the upper half of its range' },
};

export const MOVING_AVERAGE_PERIODS = [5, 8, 10, 20, 21, 30, 50, 65, 100, 150, 200];
export const MAX_PERIOD = 400;

export function testLabel(test: GrotectionTest) {
  if (test.kind === 'average') return `${test.period} ${test.type.toUpperCase()}`;
  if (test.kind === 'rsi') return `RSI ${test.period} > ${test.level}`;
  if (test.kind === 'change') return `${test.period}d change > ${test.level}%`;
  return `${test.period}d range`;
}

export const defaultTest = (kind: GrotectionTestKind): GrotectionTest =>
  kind === 'average' ? { kind, period: 50, type: 'sma' }
    : kind === 'rsi' ? { kind, period: 14, level: 50 }
      : kind === 'change' ? { kind, period: 60, level: 0 }
        : { kind, period: 250 };

/** Uma linha da tabela: um indicador. Ela se chama pela conta que faz. */
export type GrotectionRow = { id: string; test: GrotectionTest };
/** A fonte: um índice, com peso e portanto com líderes, ou uma watchlist do usuário. */
export type GrotectionSource = { kind: 'index' | 'list'; id: string };
export type GrotectionSettings = { source: GrotectionSource; leaders: boolean; rows: GrotectionRow[] };

export type IndexComposition = Record<string, { symbols: string[]; total: number }>;
export function validIndexComposition(value: unknown): value is { feed: 'indices'; data: IndexComposition } {
  const snapshot = value as { feed: string; data: IndexComposition };
  if (!snapshot || snapshot.feed !== 'indices' || !snapshot.data) return false;
  const rows = Object.entries(snapshot.data);
  return !!rows.length && rows.every(([id, entry]) => ['SPY', 'QQQ', 'IWM', 'DIA'].includes(id) && entry &&
    Number.isInteger(entry.total) && Array.isArray(entry.symbols) && entry.symbols.length >= 5 &&
    new Set(entry.symbols).size === entry.symbols.length && entry.symbols.length <= entry.total &&
    entry.symbols.every(ticker => typeof ticker === 'string' && /^[A-Z0-9.\-]{1,12}$/.test(ticker)));
}

export const GROTECTION_LEADERS = 10;
export const MAX_GROTECTION_ROWS = 8;

export const defaultGrotection: GrotectionSettings = {
  // Keep the user's Universe as the default. Index ids correspond to saved settings.
  source: { kind: 'list', id: 'favorites' },
  leaders: true,
  rows: [
    { id: 'short', test: { kind: 'average', period: 21, type: 'ema' } },
    { id: 'medium', test: { kind: 'average', period: 50, type: 'sma' } },
    { id: 'long', test: { kind: 'average', period: 200, type: 'sma' } },
  ],
};

const validPeriod = (value: unknown) => Number.isInteger(value) && (value as number) > 1 && (value as number) <= MAX_PERIOD;

export function validGrotectionTest(value: unknown): value is GrotectionTest {
  const test = value as GrotectionTest;
  if (!test || typeof test !== 'object' || !Object.hasOwn(GROTECTION_TESTS, test.kind)) return false;
  if (!validPeriod(test.period)) return false;
  if (test.kind === 'average') return MOVING_AVERAGE_TYPES.includes(test.type);
  const level = GROTECTION_TESTS[test.kind].level;
  if (!level) return true;
  const value_ = (test as { level: number }).level;
  return typeof value_ === 'number' && Number.isFinite(value_) && value_ >= level.min && value_ <= level.max;
}

export function validGrotection(value: unknown): value is GrotectionSettings {
  const settings = value as GrotectionSettings;
  return !!settings && typeof settings === 'object'
    && !!settings.source && (settings.source.kind === 'index' || settings.source.kind === 'list')
    && typeof settings.source.id === 'string' && settings.source.id.length > 0
    && typeof settings.leaders === 'boolean'
    && Array.isArray(settings.rows) && settings.rows.length > 0 && settings.rows.length <= MAX_GROTECTION_ROWS
    && settings.rows.every(row => !!row && typeof row.id === 'string' && row.id.length > 0
      && validGrotectionTest(row.test))
    && new Set(settings.rows.map(row => row.id)).size === settings.rows.length;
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

/** RSI de Wilder: a força das altas contra a das baixas, suavizadas. */
export function rsiSeries(values: number[], period: number): (number | undefined)[] {
  const result: (number | undefined)[] = values.map(() => undefined);
  if (values.length <= period) return result;
  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= period; index++) {
    const step = values[index] - values[index - 1];
    if (step >= 0) gain += step; else loss -= step;
  }
  gain /= period;
  loss /= period;
  result[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let index = period + 1; index < values.length; index++) {
    const step = values[index] - values[index - 1];
    gain = (gain * (period - 1) + Math.max(step, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-step, 0)) / period;
    result[index] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return result;
}

/** Sim ou não, barra a barra, para o indicador da linha. */
export function testSeries(values: number[], test: GrotectionTest): (boolean | undefined)[] {
  if (test.kind === 'average') {
    const line = averageSeries(values, test);
    return values.map((value, index) => line[index] === undefined ? undefined : value > (line[index] as number));
  }
  if (test.kind === 'rsi') {
    return rsiSeries(values, test.period).map(value => value === undefined ? undefined : value > test.level);
  }
  if (test.kind === 'change') {
    return values.map((value, index) => index < test.period
      ? undefined : (value / values[index - test.period] - 1) * 100 > test.level);
  }
  return values.map((value, index) => {
    if (index + 1 < test.period) return undefined;
    let low = Infinity;
    let high = -Infinity;
    for (let step = index + 1 - test.period; step <= index; step++) {
      low = Math.min(low, values[step]);
      high = Math.max(high, values[step]);
    }
    return high > low ? value > (high + low) / 2 : undefined;
  });
}

export type GrotectionPrices = Record<string, Record<string, number>>;
export type GrotectionDay = { date: string; above: number; count: number; share: number };

/** Quantos dos papéis responderam sim ao indicador, em cada pregão. */
export function grotectionBreadth(symbols: string[], prices: GrotectionPrices, test: GrotectionTest): GrotectionDay[] {
  const dates = [...new Set(symbols.flatMap(symbol => Object.keys(prices[symbol] ?? {})))].sort();
  const tally = dates.map(date => ({ date, above: 0, count: 0, share: 0 }));
  const byDate = new Map(dates.map((date, index) => [date, index]));
  for (const symbol of symbols) {
    const closes = Object.entries(prices[symbol] ?? {}).sort(([first], [second]) => first < second ? -1 : 1);
    const answers = testSeries(closes.map(([, close]) => close), test);
    closes.forEach(([date], index) => {
      const slot = tally[byDate.get(date) ?? -1];
      const answer = answers[index];
      if (!slot || answer === undefined) return;
      slot.count++;
      if (answer) slot.above++;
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
