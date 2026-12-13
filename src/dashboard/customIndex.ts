/**
 * Índices do usuário: ele escolhe os papéis e a caixa mostra a cesta como uma linha só.
 * Todo papel entra com o mesmo peso no dia de partida e fica assim — o índice é a média
 * do que cada um rendeu desde então, trazida para a base. É o mesmo desenho da planilha:
 * a cesta e um comparativo, rebaseados no mesmo dia e na mesma escala.
 */
import { shiftCalendarDays } from './calendarDates.ts';

export type CustomIndex = {
  id: string;
  name: string;
  symbols: string[];
  /** O dia em que a cesta vale a base. Sem ele, o primeiro pregão que todos têm. */
  start?: string;
  base: number;
  /** Contra quem comparar. */
  benchmark?: string;
};

export const INDEX_BASE = 100000;
/** Janelas do gráfico. A cesta segue rebaseada no dia de partida; a janela só aproxima. */
export const INDEX_RANGES = [
  { label: '1M', days: 31 }, { label: '3M', days: 92 }, { label: '6M', days: 183 },
  { label: 'YTD', days: 0 }, { label: '1Y', days: 365 }, { label: 'ALL', days: 0 },
];
export const MAX_INDEX_NAME = 32;
export const MAX_INDEX_SYMBOLS = 500;
export const MAX_INDEXES = 24;
const TICKER = /^[A-Z][A-Z0-9.\-]{0,11}$/;

export function validCustomIndexes(value: unknown): value is CustomIndex[] {
  return Array.isArray(value) && value.length <= MAX_INDEXES
    && value.every(item => !!item && typeof item === 'object'
      && typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 64
      && typeof item.name === 'string' && item.name.length > 0 && item.name.length <= MAX_INDEX_NAME
      && Array.isArray(item.symbols) && item.symbols.length <= MAX_INDEX_SYMBOLS
      && item.symbols.every((symbol: unknown) => typeof symbol === 'string' && TICKER.test(symbol))
      && new Set(item.symbols).size === item.symbols.length
      && (item.start === undefined || typeof item.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.start))
      && typeof item.base === 'number' && Number.isFinite(item.base) && item.base > 0
      && (item.benchmark === undefined || typeof item.benchmark === 'string' && TICKER.test(item.benchmark)))
    && new Set(value.map(item => item.id)).size === value.length;
}

/** Os papéis que o usuário colou: vale separar por vírgula, espaço ou linha. */
export function parseSymbols(text: string) {
  const symbols = text.toUpperCase().split(/[^A-Z0-9.\-]+/).filter(part => TICKER.test(part));
  return [...new Set(symbols)].slice(0, MAX_INDEX_SYMBOLS);
}

export type IndexCloses = Record<string, Record<string, number>>;
export type IndexPoint = { date: string; value: number };
export type IndexSeries = {
  points: IndexPoint[];
  /** Quantos papéis a cesta tinha no dia de partida; os outros ficaram de fora. */
  members: number;
  start: string;
};

/**
 * A cesta, dia a dia. Entra quem tinha preço no dia de partida, porque um papel que chega
 * depois não tem como ter rendido antes e só daria um degrau na linha.
 */
export function indexSeries(symbols: string[], closes: IndexCloses, base = INDEX_BASE, start?: string): IndexSeries | undefined {
  const dates = [...new Set(symbols.flatMap(symbol => Object.keys(closes[symbol] ?? {})))]
    .sort().filter(date => !start || date >= start);
  const first = dates[0];
  if (!first) return undefined;
  const members = symbols.filter(symbol => closes[symbol]?.[first] !== undefined);
  if (!members.length) return undefined;
  const points = dates.map(date => {
    let total = 0;
    let count = 0;
    for (const symbol of members) {
      const close = closes[symbol]?.[date];
      if (close === undefined) continue;
      total += close / (closes[symbol] as Record<string, number>)[first];
      count++;
    }
    return count ? { date, value: base * total / count } : undefined;
  }).filter((point): point is IndexPoint => !!point);
  return { points, members: members.length, start: first };
}

export type IndexStats = { value: number; day?: number; since: number };

/** O número de hoje, o que ele mudou no dia e o que a cesta rendeu desde a partida. */
export function indexStats(series: IndexSeries | undefined, base = INDEX_BASE): IndexStats | undefined {
  const points = series?.points;
  const last = points?.[points.length - 1];
  if (!points || !last) return undefined;
  const previous = points[points.length - 2];
  return {
    value: last.value,
    day: previous ? (last.value / previous.value - 1) * 100 : undefined,
    since: (last.value / base - 1) * 100,
  };
}

export type IndexMember = {
  symbol: string;
  /** Quanto rendeu desde a partida. */
  change: number;
  /** O que fez no último pregão. */
  day?: number;
  /** Quanto do dinheiro da cesta está nele hoje: o peso igual do começo anda com o preço. */
  weight: number;
  /** Papel sem preço no dia de partida ficou de fora da conta. */
  inside: boolean;
};

/**
 * Papel por papel: o que rendeu desde a partida, o que fez no dia e quanto pesa hoje.
 * Quem entrou na cesta vem primeiro, do melhor para o pior; quem ficou de fora vai no fim.
 */
export function indexMembers(symbols: string[], closes: IndexCloses, start: string): IndexMember[] {
  const rows = symbols.map(symbol => {
    const history = closes[symbol];
    const dates = history ? Object.keys(history).sort() : [];
    const last = dates[dates.length - 1];
    const to = last === undefined ? undefined : history?.[last];
    if (to === undefined) return undefined;
    const from = history?.[start];
    const before = history?.[dates[dates.length - 2]];
    const growth = from === undefined ? undefined : to / from;
    return {
      symbol,
      change: growth === undefined ? 0 : (growth - 1) * 100,
      day: before === undefined ? undefined : (to / before - 1) * 100,
      growth,
      inside: growth !== undefined,
    };
  }).filter((row): row is NonNullable<typeof row> => !!row);
  const total = rows.reduce((sum, row) => sum + (row.growth ?? 0), 0);
  return rows.map(({ growth, ...row }) => ({ ...row, weight: total && growth ? growth / total * 100 : 0 }))
    .sort((first, second) => Number(second.inside) - Number(first.inside) || second.change - first.change);
}

/** Quanto cada papel da cesta rendeu desde a partida, do melhor para o pior. */
export function indexMovers(symbols: string[], closes: IndexCloses, start: string) {
  return indexMembers(symbols, closes, start).filter(row => row.inside);
}

/** A janela escolhida do gráfico, nunca tão curta que sobre um ponto só. */
export function indexWindow(points: IndexPoint[], label: string) {
  const last = points[points.length - 1]?.date;
  const range = INDEX_RANGES.find(item => item.label === label);
  if (!last || !range || label === 'ALL') return points;
  const from = label === 'YTD' ? `${last.slice(0, 4)}-01-01` : range.days ? shiftCalendarDays(last, -range.days) : '';
  const cut = from ? points.filter(point => point.date >= from) : points;
  return cut.length > 1 ? cut : points;
}
