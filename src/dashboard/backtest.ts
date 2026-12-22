import { createSeriesCalculator } from '../builder/series.ts';
import type { Bar } from '../builder/series.ts';
import { compile, MAX_PERIOD, methods, sources } from '../builder/script.ts';
import type { Output } from '../builder/script.ts';
import type { Metric } from '../builder/model.ts';
import type { Strategy, StrategyRule } from './strategies.ts';

/* O backtest não traz indicador próprio: ele usa o calculador de séries do Builder, o
   mesmo que desenha as métricas no gráfico. Assim "sma(200)" aqui e "sma(200)" lá são
   a mesma conta, e não duas que um dia divergem. */

export const SIDE_SOURCES = Object.keys(sources) as Metric['source'][];
export const SIDE_METHODS: Metric['method'][] = (Object.keys(methods) as Metric['method'][]).filter(method => method !== 'value');

export type Side = { kind: 'metric'; metric: Metric } | { kind: 'number'; value: number };

/* Um lado da regra em texto. Aceita o preço cru ("close"), um número ("30") e a chamada
   de método ("sma(200)", "ema(high, 21)"). Sem fonte, a chamada vale sobre o fechamento,
   que é o que a pessoa quer dizer em nove de cada dez regras. */
export function parseSide(text: string): Side | undefined {
  const clean = text.trim().toLowerCase();
  if (!clean) return undefined;
  if (SIDE_SOURCES.includes(clean as Metric['source'])) {
    return { kind: 'metric', metric: { source: clean as Metric['source'], method: 'value', period: 1 } };
  }
  if (/^-?\d+(\.\d+)?$/.test(clean)) return { kind: 'number', value: Number(clean) };
  const call = /^([a-z]+)\(([^()]*)\)$/.exec(clean);
  if (!call) return undefined;
  const method = call[1] as Metric['method'];
  if (!SIDE_METHODS.includes(method)) return undefined;
  const args = call[2].split(',').map(part => part.trim()).filter(Boolean);
  if (!args.length || args.length > 2) return undefined;
  const source = (args.length === 2 ? args[0] : 'close') as Metric['source'];
  const period = Number(args[args.length - 1]);
  if (!SIDE_SOURCES.includes(source) || !Number.isInteger(period) || period < 1 || period > MAX_PERIOD) return undefined;
  return { kind: 'metric', metric: { source, method, period } };
}

/** O texto de uma regra entra no motor? Serve ao editor, para avisar antes de salvar. */
export const ruleReads = (rule: StrategyRule) => !!parseSide(rule.left) && !!parseSide(rule.right);

type Series = readonly (number | null)[];
type Evaluate = (metric: Metric) => Series;

function sideSeries(side: Side, evaluate: Evaluate, length: number): Series {
  return side.kind === 'number' ? Array.from({ length }, () => side.value) : evaluate(side.metric);
}

/* Em que barras a regra é verdadeira. Um cruzamento olha a barra anterior: só vale
   quando o lado esquerdo estava abaixo e passou para cima, e não enquanto fica acima. */
function ruleHits(rule: StrategyRule, evaluate: Evaluate, length: number): boolean[] | undefined {
  const left = parseSide(rule.left), right = parseSide(rule.right);
  if (!left || !right) return undefined;
  const a = sideSeries(left, evaluate, length), b = sideSeries(right, evaluate, length);
  return Array.from({ length }, (_, i) => {
    const value = a[i], other = b[i];
    if (value == null || other == null) return false;
    if (rule.op === 'crosses above' || rule.op === 'crosses below') {
      const before = a[i - 1], otherBefore = b[i - 1];
      if (before == null || otherBefore == null) return false;
      return rule.op === 'crosses above'
        ? before <= otherBefore && value > other
        : before >= otherBefore && value < other;
    }
    return rule.op === '>' ? value > other : rule.op === '>=' ? value >= other
      : rule.op === '<' ? value < other : value <= other;
  });
}

/** Todas as regras do lado têm de valer na mesma barra. Sem regra, nunca dispara. */
function sideHits(rules: readonly StrategyRule[], evaluate: Evaluate, length: number) {
  if (!rules.length) return undefined;
  const each = rules.map(rule => ruleHits(rule, evaluate, length));
  if (each.some(hits => !hits)) return undefined;
  return Array.from({ length }, (_, i) => each.every(hits => hits![i]));
}

/* O modo código não ganha linguagem nova: é o mesmo script do Builder, compilado pelo
   mesmo compilador. A primeira saída do script é o sinal de entrada e a segunda, se
   houver, o de saída; qualquer valor acima de zero conta como verdadeiro. Sem a
   segunda, a posição só fecha no fim da janela. */
export function codeOutputs(code: string): Output[] | string {
  const { program, error } = compile(code);
  if (error || !program) return error ?? 'This script could not be read.';
  const outputs = program.type === 'panel' ? program.blocks
    : program.type === 'indicator' ? (program.plots ?? [{ metric: program.metric }]).map(plot => plot.metric) : [];
  if (!outputs.length) return 'This script plots nothing, so there is no signal to trade.';
  return outputs;
}

const truthy = (series: Series, length: number) =>
  Array.from({ length }, (_, i) => (series[i] ?? 0) > 0);

export type BacktestTrade = {
  symbol: string;
  entryDate: string; entryPrice: number;
  exitDate: string; exitPrice: number;
  /** Resultado da operação em por cento, sempre do ponto de vista comprado. */
  percent: number;
  /** Fechada pelo fim da janela, e não pela regra de saída. */
  open?: true;
};

const round = (value: number) => Math.round(value * 1e6) / 1e6;

/* Entra e sai na abertura da barra seguinte ao sinal, nunca no fechamento que o gerou:
   no fechamento daquela barra o sinal ainda não existia, e contar assim faria o
   resultado parecer melhor do que a estratégia é. */
export function runStrategyOn(strategy: Strategy, symbol: string, bars: readonly Bar[], from?: string): BacktestTrade[] | string {
  if (strategy.mode === 'manual') return 'A manual strategy is measured by its Journal trades, not by a backtest.';
  if (bars.length < 2) return 'Not enough history to test this strategy.';
  const evaluateMetric = createSeriesCalculator(bars);
  const evaluate: Evaluate = metric => evaluateMetric(metric);
  let entries: boolean[] | undefined;
  let exits: boolean[] = [];
  if (strategy.mode === 'code') {
    const outputs = codeOutputs(strategy.code);
    if (typeof outputs === 'string') return outputs;
    entries = truthy(evaluateMetric(outputs[0]), bars.length);
    if (outputs[1]) exits = truthy(evaluateMetric(outputs[1]), bars.length);
  } else {
    entries = sideHits(strategy.entry, evaluate, bars.length);
    if (!entries) return 'One of the entry rules could not be read.';
    const saidas = strategy.exit.length ? sideHits(strategy.exit, evaluate, bars.length) : [];
    if (!saidas) return 'One of the exit rules could not be read.';
    exits = saidas;
  }

  const trades: BacktestTrade[] = [];
  let open: { date: string; price: number } | undefined;
  for (let i = 0; i < bars.length - 1; i++) {
    const next = bars[i + 1];
    if (!open) {
      /* As barras antes de "from" vieram só para a média já ter valor no primeiro dia
         da janela. Elas alimentam o indicador, mas não abrem trade: senão a janela de
         um ano renderia trades de dois anos atrás. */
      if (entries[i] && (!from || next.date >= from)) open = { date: next.date, price: next.open };
      continue;
    }
    if (exits.length && exits[i]) {
      trades.push({ symbol, entryDate: open.date, entryPrice: open.price, exitDate: next.date, exitPrice: next.open,
        percent: round((next.open - open.price) / open.price * 100) });
      open = undefined;
    }
  }
  /* A posição que a janela pegou aberta entra pelo último fechamento, marcada: deixá-la
     de fora esconderia justamente o trade que está perdendo. */
  if (open) {
    const last = bars[bars.length - 1];
    trades.push({ symbol, entryDate: open.date, entryPrice: open.price, exitDate: last.date, exitPrice: last.close,
      percent: round((last.close - open.price) / open.price * 100), open: true });
  }
  return trades;
}

export type StrategyStats = {
  trades: number; wins: number; losses: number;
  /** Por cento de acerto, 0 a 100. */
  winRate: number;
  avgWin: number; avgLoss: number;
  /** Ganho médio dividido pela perda média. Sem perda nenhuma, não tem conta: undefined. */
  riskReward?: number;
  /** Resultado do período somando um trade sobre o outro, em por cento. */
  profit: number;
  /** Maior queda do pico ao vale da curva de capital, em por cento. */
  maxDrawdown: number;
  best: number; worst: number;
  winStreak: number; lossStreak: number;
};

export const emptyStats: StrategyStats = { trades: 0, wins: 0, losses: 0, winRate: 0, avgWin: 0, avgLoss: 0,
  profit: 0, maxDrawdown: 0, best: 0, worst: 0, winStreak: 0, lossStreak: 0 };

/* As métricas dos três apps saem daqui: a caixa de resultados corta os trades por
   período e pede isto de cada corte, e a de métricas pesadas usa as sequências. */
export function strategyStats(trades: readonly BacktestTrade[]): StrategyStats {
  if (!trades.length) return emptyStats;
  const wins = trades.filter(trade => trade.percent > 0);
  const losses = trades.filter(trade => trade.percent < 0);
  const sum = (list: readonly BacktestTrade[]) => list.reduce((total, trade) => total + trade.percent, 0);
  let equity = 1, peak = 1, drawdown = 0, run = 0, loseRun = 0, winStreak = 0, lossStreak = 0;
  for (const trade of trades) {
    equity *= 1 + trade.percent / 100;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, (peak - equity) / peak * 100);
    if (trade.percent > 0) { run++; loseRun = 0; } else if (trade.percent < 0) { loseRun++; run = 0; }
    winStreak = Math.max(winStreak, run);
    lossStreak = Math.max(lossStreak, loseRun);
  }
  const avgWin = wins.length ? sum(wins) / wins.length : 0;
  const avgLoss = losses.length ? Math.abs(sum(losses)) / losses.length : 0;
  return {
    trades: trades.length, wins: wins.length, losses: losses.length,
    winRate: round(wins.length / trades.length * 100),
    avgWin: round(avgWin), avgLoss: round(avgLoss),
    riskReward: avgLoss ? round(avgWin / avgLoss) : undefined,
    profit: round((equity - 1) * 100),
    maxDrawdown: round(drawdown),
    best: round(Math.max(...trades.map(trade => trade.percent))),
    worst: round(Math.min(...trades.map(trade => trade.percent))),
    winStreak, lossStreak,
  };
}
