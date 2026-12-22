import { strategyStats } from './backtest.ts';
import type { BacktestTrade, StrategyStats } from './backtest.ts';
import type { ColumnGroup, ColumnState } from './panelColumns.tsx';

/* Os resultados da estratégia, período a período. O motor devolve os trades; aqui eles
   viram linhas: um ano, um mês ou uma semana por linha, com as métricas de cada um.
   O trade conta no período em que fechou, que é quando o resultado existiu. */

export const RESULT_PERIODS = ['years', 'months', 'weeks'] as const;
export type ResultPeriod = typeof RESULT_PERIODS[number];
export const RESULT_PERIOD_NAMES: Record<ResultPeriod, string> =
  { years: 'Yearly', months: 'Monthly', weeks: 'Weekly' };

/** A coluna do período não sai da faixa: sem ela as linhas não diriam de quando são. */
export const RESULT_FIXED_COLUMNS = ['period'] as const;
export const RESULT_COLUMNS = ['trades', 'winRate', 'riskReward', 'profit', 'drawdown',
  'wins', 'losses', 'avgWin', 'avgLoss', 'best', 'worst'] as const;
export const ALL_RESULT_COLUMNS = [...RESULT_FIXED_COLUMNS, ...RESULT_COLUMNS] as const;
export type ResultColumn = typeof ALL_RESULT_COLUMNS[number];
export type ResultMetricColumn = typeof RESULT_COLUMNS[number];

export const RESULT_COLUMN_NAMES: Record<ResultColumn, string> = {
  period: 'Period', trades: 'Trades', winRate: 'Win rate', riskReward: 'Risk/reward',
  profit: 'Profit', drawdown: 'Drawdown', wins: 'Wins', losses: 'Losses',
  avgWin: 'Average win', avgLoss: 'Average loss', best: 'Best trade', worst: 'Worst trade',
};
export const RESULT_COLUMN_SHORT: Record<ResultColumn, string> = {
  period: 'When', trades: 'N', winRate: 'Win', riskReward: 'R/R', profit: 'P/L',
  drawdown: 'DD', wins: 'W', losses: 'L', avgWin: 'Avg W', avgLoss: 'Avg L',
  best: 'Best', worst: 'Worst',
};

export const RESULT_COLUMN_GROUPS: ColumnGroup<ResultMetricColumn>[] = [
  { name: 'Result', columns: ['profit', 'drawdown', 'best', 'worst'] },
  { name: 'Accuracy', columns: ['winRate', 'trades', 'wins', 'losses'] },
  { name: 'Size', columns: ['riskReward', 'avgWin', 'avgLoss'] },
];

export const MIN_RESULT_COLUMN_WIDTH = 24;
export const MAX_RESULT_COLUMN_WIDTH = 200;
const COLUMN_WIDTH: Record<ResultColumn, number> = {
  period: 64, trades: 30, winRate: 44, riskReward: 44, profit: 54, drawdown: 46,
  wins: 30, losses: 30, avgWin: 50, avgLoss: 50, best: 50, worst: 50,
};
/* O que a caixa mostra antes de alguém mexer: só o período. Toda métrica entra pelo +,
   para a pessoa montar a tabela que quer em vez de apagar a que veio pronta. */
export const DEFAULT_RESULT_COLUMNS: readonly ColumnState<ResultColumn>[] =
  (['period'] as ResultColumn[]).map(id => ({ id }));

export const clampResultColumn = (width: number) =>
  Math.min(MAX_RESULT_COLUMN_WIDTH, Math.max(MIN_RESULT_COLUMN_WIDTH, Math.round(width)));
export const resultColumnWidth = (column: ColumnState<ResultColumn>) =>
  clampResultColumn(column.width ?? COLUMN_WIDTH[column.id]);

const knownColumn = (id: string): id is ResultColumn =>
  (ALL_RESULT_COLUMNS as readonly string[]).includes(id);

export function validResultColumns(value: readonly ColumnState<ResultColumn>[]) {
  return Array.isArray(value) && value.length <= ALL_RESULT_COLUMNS.length &&
    new Set(value.map(item => item?.id)).size === value.length &&
    value.every(item => !!item && typeof item === 'object' && knownColumn(item.id) &&
      (item.width === undefined || Number.isFinite(item.width) &&
        item.width >= MIN_RESULT_COLUMN_WIDTH && item.width <= MAX_RESULT_COLUMN_WIDTH));
}

export function readResultColumns(saved: readonly ColumnState<ResultColumn>[] | undefined) {
  if (!saved?.length) return DEFAULT_RESULT_COLUMNS;
  // Sem a coluna do período as linhas não diriam de quando são, então ela volta na frente.
  return saved.some(column => column.id === 'period') ? saved : [{ id: 'period' as const }, ...saved];
}

export const validResultPeriod = (value: string): value is ResultPeriod =>
  (RESULT_PERIODS as readonly string[]).includes(value);

/* A segunda-feira da semana do dia, em UTC. As datas do motor são dias de pregão em
   ISO, sem hora, e a semana do mercado se conta de segunda a sexta. */
export function weekStart(date: string) {
  const dia = new Date(date + 'T00:00:00Z');
  const desde = (dia.getUTCDay() + 6) % 7;
  dia.setUTCDate(dia.getUTCDate() - desde);
  return dia.toISOString().slice(0, 10);
}

export const periodKey = (date: string, period: ResultPeriod) =>
  period === 'years' ? date.slice(0, 4) : period === 'months' ? date.slice(0, 7) : weekStart(date);

const MESES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Como a linha se chama: 2026, Mar 2026, ou o dia em que a semana começou. */
export function periodLabel(key: string, period: ResultPeriod) {
  if (period === 'years') return key;
  if (period === 'months') return `${MESES[Number(key.slice(5, 7)) - 1] ?? key.slice(5, 7)} ${key.slice(0, 4)}`;
  return `${key.slice(8, 10)} ${MESES[Number(key.slice(5, 7)) - 1] ?? ''} ${key.slice(0, 4)}`.trim();
}

export type ResultRow = { key: string; label: string; stats: StrategyStats };

/* Uma linha por período que teve trade. Período sem trade nenhum não vira linha vazia:
   a lista ficaria cheia de meses em branco e o que aconteceu sumiria no meio deles.
   Do mais recente para o mais antigo, que é por onde se olha primeiro. */
export function resultRows(trades: readonly BacktestTrade[], period: ResultPeriod): ResultRow[] {
  const grupos = new Map<string, BacktestTrade[]>();
  for (const trade of trades) {
    const key = periodKey(trade.exitDate, period);
    const lista = grupos.get(key);
    if (lista) lista.push(trade); else grupos.set(key, [trade]);
  }
  return [...grupos.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, doPeriodo]) => ({ key, label: periodLabel(key, period), stats: strategyStats(doPeriodo) }));
}

/** A janela da estratégia em uma linha, para saber quando ela mudou. */
export const windowOf = (strategy: { window: { unit: string; amount: number } }) =>
  strategy.window.amount + strategy.window.unit;
