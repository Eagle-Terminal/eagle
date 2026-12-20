import type { Entry } from './contract.ts';
import type { PanelRow } from '../builder/panel.ts';
import { list, numberOrNull, numeric, precision, record, text, widgetColor } from './widgetValues.ts';
import { advancedComponents, advancedCost, isAdvanced, validateAdvanced, type AdvancedWidget } from './advancedComponents.ts';

const seriesHelp = ' Até 200 números ou null, em ordem cronológica. Em options.labels, passe um texto por posição.';
const tableHelp = ' Use até 100 linhas de eagle.query com symbol e os campos numéricos ou null.';
const catalog = {
  card: {
    name: 'Cartão', args: 'title, value',
    description: 'Exibe um número, texto de até 160 caracteres, booleano ou null. Mostra um traço quando falta o valor.',
    example: 'ui.card("Último preço", eagle.universe().length ? eagle.get(eagle.universe()[0], "price") : null)',
  },
  gauge: {
    name: 'Medidor', args: 'title, value, min, max',
    description: 'Posiciona um número na escala de min a max. A barra respeita os limites e a leitura mantém o valor original. Aceita null.',
    example: 'ui.gauge("RSI 14", ta.rsi(14).at(-1) ?? null, 0, 100)',
  },
  sparkline: {
    name: 'Minigráfico', args: 'title, values',
    description: 'Mostra o último valor e uma linha com intervalos nas lacunas.' + seriesHelp,
    example: 'ui.sparkline("Média de 20 barras", ta.sma(20).slice(-60))',
  },
  columns: {
    name: 'Colunas', args: 'title, values',
    description: 'Compara valores em colunas acima e abaixo de zero.' + seriesHelp,
    example: 'ui.columns("Variação (%)", ta.roc(1).slice(-30))',
  },
  heatmap: {
    name: 'Mapa de calor', args: 'title, values',
    description: 'Colore cada posição pelo sinal e pela intensidade do valor.' + seriesHelp,
    example: 'ui.heatmap("Retornos (%)", ta.roc(1).slice(-50))',
  },
  distribution: {
    name: 'Distribuição', args: 'title, values',
    description: 'Agrupa os valores por faixa e exibe a frequência em um histograma.' + seriesHelp,
    example: 'ui.distribution("Retornos (%)", ta.roc(1).slice(-100))',
  },
  historyTable: {
    name: 'Tabela de histórico', args: 'title, values',
    description: 'Tabela com busca e ordenação, começando pelo dado mais recente.' + seriesHelp,
    example: 'ui.historyTable("RSI 14", ta.rsi(14).slice(-20))',
  },
  status: {
    name: 'Condição', args: 'title, activeOrStates',
    description: 'Mostra o estado atual e destaca os períodos ativos. Aceita booleano, 0, 1, null ou até 200 desses valores. Personalize options.yes, options.no e options.labels.',
    example: 'ui.status("RSI acima de 50", ta.rsi(14).slice(-40).map(v => v == null ? null : v > 50), {yes: "Acima", no: "Até 50"})',
  },
  scatter: {
    name: 'Dispersão', args: 'title, xs, ys',
    description: 'Cruza duas séries de mesmo tamanho e omite pares incompletos.' + seriesHelp,
    example: 'ui.scatter("Retorno × RSI", ta.roc(1).slice(-60), ta.rsi(14).slice(-60))',
  },
  watchlist: {
    name: 'Lista de ativos', args: 'title, rows, fields',
    description: 'Tabela com filtro por ativo e ordenação. Em fields, passe uma lista de 1 a 6 nomes de campos.' + tableHelp,
    example: 'ui.watchlist("Ativos", eagle.query({fields: ["symbol", "price", "rsi14"], limit: 20}), ["price", "rsi14"])',
  },
  ranking: {
    name: 'Ranking', args: 'title, rows, field',
    description: 'Ordena ativos pelo campo indicado em field e compara os valores com barras proporcionais.' + tableHelp,
    example: 'ui.ranking("Variação (%)", eagle.query({fields: ["symbol", "changePct"], sort: "changePct", order: "desc", limit: 10}), "changePct")',
  },
};

export const components: readonly Entry[] = [...Object.entries(catalog).map(([kind, info]):Entry => ({
  id: 'ui.' + kind, name: info.name, category: 'Painel visual', kind: 'component', status: 'available',
  aliases: [kind], type: 'JSX', signature: 'ui.' + kind + '(' + info.args + ', options?)', example: info.example,
  description: info.description + ' Use color com #RGB, #RRGGBB ou theme.accent e digits para escolher de 0 a 8 casas decimais.',
})), ...advancedComponents];

type Value = number | null;
type Series = 'sparkline' | 'columns' | 'heatmap' | 'distribution' | 'status';
export type WidgetData = AdvancedWidget | { title: string; color?: string; digits: number } & (
  | { kind: 'card'; value: Value | string | boolean }
  | { kind: 'gauge'; value: Value; min: number; max: number }
  | { kind: 'historyTable' | 'watchlist' | 'ranking'; columns: string[]; rows: PanelRow[] }
  | { kind: 'scatter'; history: { date: string }[]; points: { x: number; y: number; index: number }[] }
  | { kind: Series; values: Value[]; history: { date: string }[]; yes: string; no: string }
);

function condition(value: unknown): Value {
  if (value === null) return null;
  if (typeof value === 'boolean' || value === 0 || value === 1) return Number(value);
  throw Error('ui.status aceita booleanos, 0, 1 ou null.');
}

// O worker recebe JSON do painel. Reconstrua apenas os valores usados pelos renderizadores.
export function validateWidget(kind: unknown, args: unknown): WidgetData {
  if (isAdvanced(kind)) return validateAdvanced(kind,args);
  if (typeof kind !== 'string' || !Object.hasOwn(catalog, kind)) throw Error('Componente do painel desconhecido.');
  const key = kind as keyof typeof catalog;
  const table = key === 'watchlist' || key === 'ranking';
  const arity = key === 'gauge' ? 4 : table || key === 'scatter' ? 3 : 2;
  if (!Array.isArray(args) || (args.length !== arity && args.length !== arity + 1)) {
    throw Error('Use ui.' + key + '(' + catalog[key].args + ', options?).');
  }
  const options = args.length === arity ? {} : record(args[arity]);
  const series = key !== 'card' && key !== 'gauge' && !table;
  for (const opt of Object.keys(options)) {
    if (opt !== 'color' && opt !== 'digits' && !(series && opt === 'labels') &&
        !(key === 'status' && (opt === 'yes' || opt === 'no'))) throw Error('Opção sem suporte em ui.' + key + '.');
  }
  const base = { title: text(args[0]), color: widgetColor(options.color), digits: precision(options.digits === undefined ? 2 : options.digits) };
  const value: unknown = args[1];
  if (key === 'card') {
    return { ...base, kind: key, value: typeof value === 'string' ? text(value, 160) : typeof value === 'boolean' ? value : numberOrNull(value) };
  }
  if (key === 'gauge') {
    const min = numeric(args[2]), max = numeric(args[3]);
    if (min >= max) throw Error('Em ui.gauge, min deve ser menor que max.');
    return { ...base, kind: key, min, max, value: numberOrNull(value) };
  }
  if (table) {
    const fields = key === 'ranking' ? [args[2]] : list(args[2], 6);
    const columns = Array.from(fields, field => text(field));
    if (!columns.length || new Set(columns).size !== columns.length ||
        columns.some(name => ['symbol', '__proto__', 'prototype', 'constructor'].includes(name))) {
      throw Error('Escolha campos numéricos distintos de symbol.');
    }
    const rows = Array.from(list(value, 100), item => {
      const row = record(item);
      if (!Object.hasOwn(row, 'symbol') || columns.some(name => !Object.hasOwn(row, name))) {
        throw Error('Cada linha precisa de symbol e dos campos indicados.');
      }
      return { name: text(row.symbol), values: columns.map(name => numberOrNull(row[name])) };
    });
    return { ...base, kind: key, columns, rows };
  }
  const values = key === 'status' && !Array.isArray(value) ? [condition(value)]
    : Array.from(list(value, 200), key === 'status' ? condition : numberOrNull);
  const labels = options.labels === undefined ? undefined : list(options.labels, 200);
  if (labels && labels.length !== values.length) throw Error('Use um rótulo em labels por posição da série.');
  const history = values.map((_, i) => ({ date: labels ? text(labels[i]) : String(i + 1) }));
  if (key === 'historyTable') {
    const rows = values.map((value, i) => ({ name: history[i].date, values: [value] })).reverse();
    return { ...base, kind: key, columns: ['Valor'], rows };
  }
  if (key === 'scatter') {
    const ys = Array.from(list(args[2], 200), numberOrNull);
    if (ys.length !== values.length) throw Error('Use séries do mesmo tamanho em ui.scatter.');
    const points = values.flatMap((x, index) => {
      const y = ys[index];
      return x === null || y === null ? [] : [{ x, y, index }];
    });
    return { ...base, kind: key, history, points };
  }
  const yes = options.yes === undefined ? 'Sim' : text(options.yes);
  const no = options.no === undefined ? 'Não' : text(options.no);
  return { ...base, kind: key, values, history, yes, no };
}

// Inclui o custo dos nós React criados após a validação da árvore JSX.
export function widgetCost(widget: Record<string, unknown>): number {
  const data = widget as WidgetData;
  if ('advanced' in data) return advancedCost(data);
  if ('rows' in data) return 20 + data.columns.length * 5 + data.rows.length * (6 + data.columns.length * 3);
  if ('points' in data) return 24 + data.points.length * 3;
  if ('values' in data) return 16 + data.values.length * 3;
  return 16;
}
