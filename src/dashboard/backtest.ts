import { createSeriesCalculator } from '../builder/series.ts';
import type { Bar } from '../builder/series.ts';
import { compile, MAX_PERIOD, methods, sources } from '../builder/script.ts';
import type { Output } from '../builder/script.ts';
import type { Metric } from '../builder/model.ts';
import type { Strategy, StrategyRule } from './strategies.ts';
import { round } from './strategyStats.ts';
import type { BacktestTrade } from './strategyStats.ts';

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

/* Entra e sai na abertura da barra seguinte ao sinal, nunca no fechamento que o gerou:
   no fechamento daquela barra o sinal ainda não existia, e contar assim faria o
   resultado parecer melhor do que a estratégia é. */
export function runStrategyOn(strategy: Strategy, symbol: string, bars: readonly Bar[], from?: string): BacktestTrade[] | string {
  if (strategy.mode === 'manual') return 'A manual strategy is measured by its Journal trades, not by a backtest.';
  if (bars.length < 2) return 'Not enough history to test this strategy.';
  const evaluateMetric = createSeriesCalculator(bars);
  // O calculador aceita Output, que é mais largo que Metric: aqui ele entra pelo tipo das regras.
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
