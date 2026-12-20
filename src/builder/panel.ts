import { fail } from './pine.ts';

// O Visual e os dois caminhos do compilador compartilham o contrato de apresentação.
export const seriesViews = {
  sparkline: 'Minigráfico', columns: 'Colunas', heatmap: 'Mapa de calor',
  distribution: 'Distribuição', historyTable: 'Tabela de histórico',
};
export type SeriesView = keyof typeof seriesViews;
export type PanelView = { kind: SeriesView; length: number } | { kind: 'gauge'; min: number; max: number };
export type Widget = PanelView | { kind: 'status'; yes: string; no: string }
  | { kind: 'scatter'; length: number }
  | { kind: 'ranking' | 'watchlist'; columns: string[] };
export type PanelRow = { name: string; values: (number | null)[] };
export type PanelData = { rows: PanelRow[] } | { points: { x: number; y: number; index: number }[] };

export function isSeriesView(name: string): name is SeriesView {
  return Object.hasOwn(seriesViews,name);
}
export function validView(view: PanelView): boolean {
  if (!view || typeof view !== 'object') return false;
  return view.kind === 'gauge'
    ? Number.isFinite(view.min) && Number.isFinite(view.max) && Number.isFinite(view.max-view.min) && view.min < view.max
    : isSeriesView(view.kind) && Number.isInteger(view.length) && view.length >= 2 && view.length <= 200;
}
export function windowLength(n: number) {
  if (!Number.isInteger(n) || n < 2 || n > 200) fail('A janela do componente aceita de 2 a 200 barras.');
  return n;
}

// Copia só os escalares da última barra. Objetos e referências Pine não chegam ao DOM.
export function panelRows(labels: unknown, columns: unknown[]): PanelRow[] {
  if (!Array.isArray(labels) || labels.length > 100) fail('Use um array com até 100 rótulos.');
  if (columns.some(col => !Array.isArray(col) || col.length !== labels.length))
    fail('Cada coluna do painel deve ter tantos valores quanto rótulos.');
  return labels.map((name,i) => {
    if (typeof name !== 'string' || !name.trim() || name.length > 80) fail('Use rótulos de 1 a 80 caracteres.');
    return {name, values: columns.map(col => {
      const v: unknown = (col as unknown[])[i];
      if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e100))
        fail('Cada valor do painel deve ser um número ou na.');
      return v;
    })};
  });
}

export function orderedRows(rows: PanelRow[], column: number, descending: boolean, query = '') {
  const match = query.trim().toLocaleLowerCase();
  return rows.filter(r => r.name.toLocaleLowerCase().includes(match)).sort((a,b) => {
    const x = a.values[column], y = b.values[column];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return (descending ? -1 : 1) * (x-y);
  });
}

export function distribution(values: readonly (number | null)[]) {
  const data = values.filter((x): x is number => x !== null);
  if (!data.length) return [];
  const min = Math.min(...data), max = Math.max(...data);
  const count = min === max ? 1 : Math.min(16, Math.ceil(Math.sqrt(data.length)));
  const width = (max-min)/count;
  const bins = Array.from({length: count}, (_,i) => ({
    from:min+i*width, to:i === count-1 ? max : min+(i+1)*width, count:0,
  }));
  for (const value of data) bins[width ? Math.min(count-1,Math.floor((value-min)/width)) : 0].count++;
  return bins;
}
