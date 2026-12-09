/** Sazonalidade por ativo, nos mesmos modelos da planilha Deep Price. */

/** A fileira é fixa: estes cinco gráficos, nesta ordem. */
export const SEASONALITY_ROW = ['intra-month', 'weekday', 'monthly-5y', 'monthly-10y', 'monthly-20y'] as const;
export type SeasonalityModel = typeof SEASONALITY_ROW[number];

export const SEASONALITY_WINDOWS = [20, 10, 5] as const;
export type SeasonalityWindow = typeof SEASONALITY_WINDOWS[number];
/** O gráfico de dias do mês usa uma janela só, para a coluna do dia ficar da grossura das mensais. */
export const INTRA_MONTH_WINDOW = 10;

/** Mês 0 junta todos os meses: a curva vira o dia do mês médio do ano inteiro. */
export const ALL_MONTHS = 0;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/** Desenho escolhido nas configurações do painel, igual para os cinco gráficos. */
export const SEASONALITY_STYLES = ['bars', 'lines'] as const;
export type SeasonalityStyle = typeof SEASONALITY_STYLES[number];
export type SeasonalityShape = 'bars' | 'grouped' | 'lines';

export type SeasonalitySettings = {
  ticker?: string;
  /** Mês do modelo intra-month, de 1 a 12, ou 0 para todos os meses juntos. */
  month: number;
  /** Barras ou linha nos cinco gráficos; ausente vale barras. */
  style?: SeasonalityStyle;
};

export const defaultSeasonality: SeasonalitySettings = { month: new Date().getUTCMonth() + 1 };

export function validSeasonality(settings: SeasonalitySettings) {
  return !!settings &&
    (settings.ticker === undefined || typeof settings.ticker === 'string' && /^[A-Z0-9.=^-]{1,12}$/.test(settings.ticker)) &&
    (settings.style === undefined || SEASONALITY_STYLES.includes(settings.style)) &&
    Number.isInteger(settings.month) && settings.month >= ALL_MONTHS && settings.month <= 12;
}

export const seasonalityModelLabel = (model: SeasonalityModel, month: number) =>
  model === 'weekday' ? 'Weekday'
    : model === 'intra-month' ? (month === ALL_MONTHS ? 'Days in all months' : `Days in ${MONTH_NAMES[month - 1]}`)
      : `Monthly ${model.slice('monthly-'.length).toUpperCase()}`;

/** Com barras, quem tem mais de uma janela vira barras lado a lado; com linha, todos viram linha. */
export const seasonalityShape = (plot: SeasonalityPlot, style: SeasonalityStyle = 'bars'): SeasonalityShape =>
  style === 'lines' ? 'lines' : plot.series.length > 1 ? 'grouped' : 'bars';

/** Fechamentos diários por data, no mesmo formato que o resto do Eagle já guarda. */
export type SeasonalityCloses = Record<string, number>;
type Change = { year: number; month: number; day: number; weekday: number; change: number };

/** Quantos dias tem o mês; 2025 é o ano de referência por não ser bissexto. */
const monthDays = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const average = (values: number[]) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
const compound = (values: number[]) => values.reduce((total, value) => total * (1 + value), 1) - 1;

/** Variação de cada pregão contra o anterior. */
export function seasonalityChanges(closes: SeasonalityCloses): Change[] {
  const dates = Object.keys(closes).sort();
  const changes: Change[] = [];
  for (let index = 1; index < dates.length; index++) {
    const previous = closes[dates[index - 1]];
    const close = closes[dates[index]];
    if (!Number.isFinite(previous) || !Number.isFinite(close) || previous === 0) continue;
    const date = new Date(dates[index] + 'T00:00:00Z');
    changes.push({
      year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), weekday: date.getUTCDay(),
      change: close / previous - 1,
    });
  }
  return changes;
}

/** Os anos civis fechados da janela, como o "COMPLETE YEARS" da planilha. */
export function seasonalityYears(changes: Change[], years: number) {
  const last = changes.at(-1);
  if (!last) return undefined;
  const end = last.month === 12 && last.day >= 28 ? last.year : last.year - 1;
  return { start: end - years + 1, end };
}

const inWindow = (item: Change, window: { start: number; end: number }) =>
  item.year >= window.start && item.year <= window.end;

/** Variação média de cada mês do ano na janela pedida: 12 valores. */
export function monthlyAverages(changes: Change[], years: number): number[] {
  const window = seasonalityYears(changes, years);
  if (!window) return Array(12).fill(0);
  const months: Record<string, number[]> = {};
  for (const item of changes) {
    if (inWindow(item, window)) (months[item.year + '-' + item.month] ??= []).push(item.change);
  }
  const byMonth: number[][] = Array.from({ length: 12 }, () => []);
  for (const [key, values] of Object.entries(months)) byMonth[Number(key.split('-')[1]) - 1].push(compound(values));
  return byMonth.map(average);
}

/** Variação média de cada dia da semana, de segunda a sexta. */
export function weekdayAverages(changes: Change[], years: number): number[] {
  const window = seasonalityYears(changes, years);
  if (!window) return Array(5).fill(0);
  const byWeekday: number[][] = Array.from({ length: 5 }, () => []);
  for (const item of changes) {
    if (inWindow(item, window) && item.weekday >= 1 && item.weekday <= 5) byWeekday[item.weekday - 1].push(item.change);
  }
  return byWeekday.map(average);
}

/**
 * Dia a dia dentro do mês. Cada mês de cada ano da janela vira uma linha e o gráfico é a
 * média delas: em `cumulative` a linha acumula do dia 1 até ali, que é a curva da planilha;
 * sem ele cada dia vale por si, que é o que as barras mostram.
 */
export function intraMonthValues(changes: Change[], month: number, years: number, cumulative = false): number[] {
  const window = seasonalityYears(changes, years);
  const days = month === ALL_MONTHS ? 31 : monthDays(2025, month);
  if (!window) return Array(days).fill(0);
  const periods: Record<string, Record<number, number[]>> = {};
  for (const item of changes) {
    if (!inWindow(item, window) || (month !== ALL_MONTHS && item.month !== month)) continue;
    ((periods[item.year + '-' + item.month] ??= {})[item.day] ??= []).push(item.change);
  }
  const rows = Object.entries(periods).map(([key, period]) => {
    const [year, periodMonth] = key.split('-').map(Number);
    const length = monthDays(year, periodMonth);
    let total = 1;
    return Array.from({ length: days }, (_, index): number | undefined => {
      const moves = period[index + 1];
      const change = compound(moves ?? []);
      total *= 1 + change;
      // A linha acaba no último dia do seu próprio mês, para abril não entrar como parado no 31;
      // e um dia sem pregão fica de fora da média daquele dia, em vez de entrar como zero.
      if (index + 1 > length) return undefined;
      return cumulative ? total - 1 : moves && change;
    });
  });
  return Array.from({ length: days }, (_, index) => average(rows.flatMap(row => row[index] ?? [])));
}

export type SeasonalitySeries = { window: SeasonalityWindow; values: number[] };
export type SeasonalityPlot = {
  labels: string[];
  series: SeasonalitySeries[];
  axis: string;
  range?: { start: number; end: number };
};

const MONTH_LABELS = MONTH_NAMES.map((_, index) => String(index + 1).padStart(2, '0'));
const WEEKDAY_LABELS = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
const monthlyWindow = (model: SeasonalityModel): SeasonalityWindow | undefined =>
  model === 'monthly-20y' ? 20 : model === 'monthly-10y' ? 10 : model === 'monthly-5y' ? 5 : undefined;

export function seasonalityPlot(closes: SeasonalityCloses, model: SeasonalityModel, month: number,
  style: SeasonalityStyle = 'bars'): SeasonalityPlot {
  const changes = seasonalityChanges(closes);
  const monthly = monthlyWindow(model);
  if (monthly !== undefined) {
    return { labels: MONTH_LABELS, axis: 'average monthly change (%)', range: seasonalityYears(changes, monthly),
      series: [{ window: monthly, values: monthlyAverages(changes, monthly) }] };
  }
  if (model === 'weekday') {
    return { labels: WEEKDAY_LABELS, axis: 'average daily change (%)', range: seasonalityYears(changes, 20),
      series: SEASONALITY_WINDOWS.map(window => ({ window, values: weekdayAverages(changes, window) })) };
  }
  const values = intraMonthValues(changes, month, INTRA_MONTH_WINDOW, style === 'lines');
  return {
    labels: Array.from({ length: values.length }, (_, index) => String(index + 1)),
    axis: `average ${style === 'lines' ? 'cumulative' : 'daily'} change (%)`,
    range: seasonalityYears(changes, INTRA_MONTH_WINDOW),
    series: [{ window: INTRA_MONTH_WINDOW, values }],
  };
}
