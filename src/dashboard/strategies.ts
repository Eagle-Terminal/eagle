/* Uma estratégia é da conta, não da página: quem cria uma no Markets encontra a mesma
   no Journal, como as watchlists. Ela nasce na caixa Strategies e só lá é editada.

   São três jeitos de dizer o que ela faz. Em "rules" a pessoa monta a regra sem
   escrever nada: métrica da casa, comparação e valor. Em "code" ela escreve, para o
   que as regras não alcançam. Em "manual" não há regra nenhuma — é a estratégia
   discricionária, cujos resultados saem dos trades que já estão no Journal. */

export const STRATEGY_MODES = ['rules', 'code', 'manual'] as const;
export type StrategyMode = typeof STRATEGY_MODES[number];

export const RULE_OPS = ['>', '>=', '<', '<=', 'crosses above', 'crosses below'] as const;
export type RuleOp = typeof RULE_OPS[number];
/* Os dois lados são texto porque o lado direito tanto pode ser um número quanto outra
   métrica: "close > sma(200)" e "rsi(14) < 30" são a mesma forma. */
export type StrategyRule = { left: string; op: RuleOp; right: string };

export const WINDOW_UNITS = ['months', 'years'] as const;
export type WindowUnit = typeof WINDOW_UNITS[number];
/* Quanto de história o backtest usa. Guardado como unidade e quantidade, e não como
   datas, para a mesma estratégia render o mesmo recorte amanhã. */
export type StrategyWindow = { unit: WindowUnit; amount: number };

/** Sobre o que o backtest roda: um ticker só, ou uma watchlist inteira de ativos. */
export type StrategyUniverse = { kind: 'symbol'; symbol: string } | { kind: 'watchlist'; id: string };

/* O que a lista mostra ao lado do nome. Nome e onde roda estão sempre lá; estas são
   as que o + acrescenta e tira, como as colunas da watchlist. */
/* Nome e ativo também são colunas: têm barra dos dois lados e se arrastam como as
   outras. O que elas não têm é o + — tirar o nome da lista não faria sentido. */
export const STRATEGY_FIXED_COLUMNS = ['name', 'universe'] as const;
/** As que o + põe e tira. */
export const STRATEGY_COLUMNS = ['profit', 'drawdown', 'history'] as const;
export const ALL_STRATEGY_COLUMNS = [...STRATEGY_FIXED_COLUMNS, ...STRATEGY_COLUMNS] as const;
export type StrategyColumn = typeof ALL_STRATEGY_COLUMNS[number];
export type StrategyMetricColumn = typeof STRATEGY_COLUMNS[number];
export const STRATEGY_COLUMN_NAMES: Record<StrategyColumn, string> =
  { name: 'Name', universe: 'Runs on', profit: 'Profit', drawdown: 'Drawdown', history: 'History' };
/** O rótulo curto, que é o que cabe na faixa de cima. */
export const STRATEGY_COLUMN_SHORT: Record<StrategyColumn, string> =
  { name: 'Name', universe: 'On', profit: 'P/L', drawdown: 'DD', history: 'Hist' };

/* Em grupos, como o + das colunas da watchlist. Hoje são três, mas a caixa de
   métricas da estratégia traz as pesadas, e elas entram aqui pelo mesmo caminho. */
export const STRATEGY_COLUMN_GROUPS: { name: string; columns: StrategyMetricColumn[] }[] = [
  { name: 'Result', columns: ['profit', 'drawdown'] },
  { name: 'Test', columns: ['history'] },
];

/* Guarda a ordem e a largura, como as colunas da watchlist: a posição no vetor é a
   ordem na tela, e a largura ausente quer dizer "a de fábrica", para a caixa nascer
   arrumada e só guardar o que a pessoa mexeu. */
export type StrategyColumnState = { id: StrategyColumn; width?: number };
export const MIN_STRATEGY_COLUMN_WIDTH = 24;
export const MAX_STRATEGY_COLUMN_WIDTH = 200;
const COLUMN_WIDTH: Record<StrategyColumn, number> =
  { name: 118, universe: 58, profit: 54, drawdown: 42, history: 32 };
/* O que a caixa mostra antes de alguém mexer: o nome, onde ela roda e o lucro.
   Drawdown e history continuam no +, para quem quiser. */
export const DEFAULT_STRATEGY_COLUMNS: readonly StrategyColumnState[] =
  (['name', 'universe', 'profit'] as StrategyColumn[]).map(id => ({ id }));

export const strategyColumnWidth = (column: StrategyColumnState) =>
  clampColumn(column.width ?? COLUMN_WIDTH[column.id]);
export const clampColumn = (width: number) =>
  Math.min(MAX_STRATEGY_COLUMN_WIDTH, Math.max(MIN_STRATEGY_COLUMN_WIDTH, Math.round(width)));

/* A primeira versão guardava só os nomes, sem largura. Um painel que o validador
   recusa derruba o dashboard inteiro no parseWorkspace, e com ele o espaço de
   trabalho salvo, então o formato antigo continua valendo e é convertido na leitura. */
type SavedColumn = StrategyColumnState | StrategyColumn;

const knownColumn = (id: string): id is StrategyColumn =>
  (ALL_STRATEGY_COLUMNS as readonly string[]).includes(id);

export function validStrategyColumns(value: readonly SavedColumn[]) {
  return Array.isArray(value) && value.length <= ALL_STRATEGY_COLUMNS.length &&
    new Set(value.map(item => typeof item === 'string' ? item : item?.id)).size === value.length &&
    value.every(item => typeof item === 'string' ? knownColumn(item)
      : !!item && typeof item === 'object' && knownColumn(item.id) &&
        (item.width === undefined || Number.isFinite(item.width) &&
          item.width >= MIN_STRATEGY_COLUMN_WIDTH && item.width <= MAX_STRATEGY_COLUMN_WIDTH));
}

/* O que foi salvo, no formato de hoje. Nome e ativo entram sempre, mesmo em conta
   salva antes de eles serem colunas: sem eles a lista não teria o que mostrar. */
export function readStrategyColumns(saved: readonly SavedColumn[] | undefined): readonly StrategyColumnState[] {
  if (!saved) return DEFAULT_STRATEGY_COLUMNS;
  const lidas = saved.map(item => typeof item === 'string' ? { id: item } : item);
  const faltando = STRATEGY_FIXED_COLUMNS.filter(id => !lidas.some(column => column.id === id));
  return [...faltando.map(id => ({ id })), ...lidas];
}

/* O resumo da última corrida fica guardado com a estratégia: sem ele a lista abriria
   vazia toda vez, e a pergunta "quanto ela fez até agora" ficaria sem resposta até a
   pessoa rodar de novo. Guarda o resumo, não os trades: quem precisa de trade por
   período é a caixa de resultados, e ela roda por conta própria. */
export type StrategyRun = {
  at: string; from: string;
  trades: number; winRate: number; profit: number; maxDrawdown: number;
  /** Quantos papéis entraram na conta, e quantos ficaram de fora por falta de história. */
  symbols: number; skipped: number;
};

export function validRun(value: StrategyRun) {
  return !!value && typeof value === 'object' && dateValid(value.at) && textWithin(value.from, 30) &&
    [value.trades, value.winRate, value.profit, value.maxDrawdown, value.symbols, value.skipped]
      .every(number => Number.isFinite(number));
}

/* Pastas de estratégia, como as da watchlist: planas, sem pasta dentro de pasta.
   Vivem na conta junto com as estratégias, e cada painel lembra em qual está. */
export type StrategyFolder = { id: string; name: string; pinned?: boolean };
export const MAX_STRATEGY_FOLDERS = 100;

export function validStrategyFolders(folders: readonly StrategyFolder[]) {
  return Array.isArray(folders) && folders.length <= MAX_STRATEGY_FOLDERS &&
    new Set(folders.map(folder => folder?.id)).size === folders.length &&
    folders.every(folder => !!folder && typeof folder === 'object' &&
      textWithin(folder.id, 80) && textWithin(folder.name, 80) && folder.name.trim().length > 0 &&
      (folder.pinned === undefined || typeof folder.pinned === 'boolean'));
}

export type Strategy = {
  id: string;
  name: string;
  mode: StrategyMode;
  entry: StrategyRule[];
  exit: StrategyRule[];
  code: string;
  universe: StrategyUniverse;
  window: StrategyWindow;
  created: string;
  updated: string;
  lastRun?: StrategyRun;
  /** Null, ou ausente, é a raiz: a estratégia aparece fora de qualquer pasta. */
  folderId?: string | null;
  pinned?: boolean;
};

export const MAX_STRATEGIES = 200;
export const MAX_STRATEGY_RULES = 20;
/* O mesmo limite dos painéis do Builder: é o mesmo editor e a mesma ordem de grandeza. */
export const MAX_STRATEGY_CODE = 100_000;
const WINDOW_LIMIT: Record<WindowUnit, number> = { months: 600, years: 50 };

const textWithin = (value: unknown, length: number): value is string =>
  typeof value === 'string' && value.length <= length;
const dateValid = (value: unknown): value is string => textWithin(value, 30) && Number.isFinite(Date.parse(value));

export function validRule(value: StrategyRule) {
  return !!value && typeof value === 'object' && RULE_OPS.includes(value.op) &&
    textWithin(value.left, 120) && !!value.left.trim() && textWithin(value.right, 120) && !!value.right.trim();
}

export function validWindow(value: StrategyWindow) {
  return !!value && typeof value === 'object' && WINDOW_UNITS.includes(value.unit) &&
    Number.isSafeInteger(value.amount) && value.amount >= 1 && value.amount <= WINDOW_LIMIT[value.unit];
}

export function validUniverse(value: StrategyUniverse) {
  if (!value || typeof value !== 'object') return false;
  if (value.kind === 'symbol') return textWithin(value.symbol, 12) && !!value.symbol.trim();
  return value.kind === 'watchlist' && textWithin(value.id, 80) && !!value.id;
}

export function validStrategy(value: Strategy) {
  if (!value || typeof value !== 'object' || !textWithin(value.id, 80) || !value.id ||
    !textWithin(value.name, 80) || !value.name.trim() || !STRATEGY_MODES.includes(value.mode) ||
    !textWithin(value.code, MAX_STRATEGY_CODE) || !dateValid(value.created) || !dateValid(value.updated) ||
    !validWindow(value.window) || !validUniverse(value.universe) ||
    (value.lastRun !== undefined && !validRun(value.lastRun)) ||
    (value.folderId !== undefined && value.folderId !== null && !textWithin(value.folderId, 80)) ||
    (value.pinned !== undefined && typeof value.pinned !== 'boolean')) return false;
  for (const side of [value.entry, value.exit]) {
    if (!Array.isArray(side) || side.length > MAX_STRATEGY_RULES || !side.every(validRule)) return false;
  }
  /* Uma estratégia de regras sem nenhuma regra de entrada não tem o que rodar, e uma de
     código sem código também não. A discricionária, ao contrário, não leva nem um nem
     outro: guardar regra nela seria regra que ninguém executa. */
  if (value.mode === 'rules') return value.entry.length > 0 && !value.code;
  if (value.mode === 'code') return !!value.code.trim() && !value.entry.length && !value.exit.length;
  return !value.code && !value.entry.length && !value.exit.length;
}

export function validStrategies(values: Strategy[]) {
  return Array.isArray(values) && values.length <= MAX_STRATEGIES && values.every(validStrategy) &&
    new Set(values.map(value => value.id)).size === values.length;
}

/** Uma estratégia nova: de regras, sobre o ticker aberto, com um ano de história. */
export function emptyStrategy(id: string, name: string, symbol: string, at: string): Strategy {
  return { id, name, mode: 'rules', entry: [], exit: [], code: '',
    universe: { kind: 'symbol', symbol }, window: { unit: 'years', amount: 1 }, created: at, updated: at };
}

/** A janela curta, para caber numa caixa pequena: "1Y", "6M". */
export const windowShort = (window: StrategyWindow) =>
  window.amount + (window.unit === 'years' ? 'Y' : 'M');

/** A janela em palavras: "1 year", "6 months". */
export const windowText = (window: StrategyWindow) =>
  window.amount + ' ' + (window.amount === 1 ? window.unit.slice(0, -1) : window.unit);

/** A regra em uma linha, do jeito que a lista mostra: "close > sma(200)". */
export const ruleText = (rule: StrategyRule) => rule.left + ' ' + rule.op + ' ' + rule.right;

/** O que a estratégia faz, em uma linha, para a coluna da lista. */
export function strategySummary(strategy: Strategy) {
  if (strategy.mode === 'manual') return 'Manual';
  if (strategy.mode === 'code') return 'Code';
  return strategy.entry.map(ruleText).join(' and ');
}
