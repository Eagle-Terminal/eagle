import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeOutputs, emptyStats, parseSide, ruleReads, runStrategyOn, strategyStats } from './backtest.ts';
import type { BacktestTrade } from './backtest.ts';
import { emptyStrategy } from './strategies.ts';
import type { Bar } from '../builder/series.ts';

const dia = (n: number) => '2026-01-' + String(n).padStart(2, '0');
/* Barras planas, abertura igual ao fechamento, menos a última: assim dá para conferir
   na mão em que preço cada entrada e cada saída caiu. */
const barras = (precos: number[], ultimaClose?: number): Bar[] => precos.map((preco, i) => ({
  date: dia(i + 1), open: preco, close: i === precos.length - 1 && ultimaClose !== undefined ? ultimaClose : preco,
  high: Math.max(preco, ultimaClose ?? preco), low: Math.min(preco, ultimaClose ?? preco), volume: 1000,
}));

const base = emptyStrategy('s', 'Teste', 'AAPL', '2026-01-01T00:00:00.000Z');
const regra = (left: string, op: '>' | '<' | 'crosses above', right: string) => ({ left, op, right } as const);
const perto = (value: number | undefined, esperado: number, o: string) =>
  assert.ok(value !== undefined && Math.abs(value - esperado) < 1e-4, `${o}: ${value} vs ${esperado}`);

test('cada lado da regra lê preço, número e chamada de método', () => {
  assert.deepEqual(parseSide('close'), { kind: 'metric', metric: { source: 'close', method: 'value', period: 1 } });
  assert.deepEqual(parseSide(' HIGH '), { kind: 'metric', metric: { source: 'high', method: 'value', period: 1 } });
  assert.deepEqual(parseSide('30'), { kind: 'number', value: 30 });
  assert.deepEqual(parseSide('-1.5'), { kind: 'number', value: -1.5 });
  // Sem fonte, a chamada vale sobre o fechamento.
  assert.deepEqual(parseSide('sma(200)'), { kind: 'metric', metric: { source: 'close', method: 'sma', period: 200 } });
  assert.deepEqual(parseSide('ema(high, 21)'), { kind: 'metric', metric: { source: 'high', method: 'ema', period: 21 } });

  for (const texto of ['', 'sma()', 'sma(0)', 'sma(201)', 'sma(1.5)', 'rsi(14)', 'sma(preco, 20)',
    'sma(close, high, 20)', 'close > 10', 'drop table']) {
    assert.equal(parseSide(texto), undefined, texto);
  }
  assert.equal(ruleReads(regra('close', '>', 'sma(200)')), true);
  assert.equal(ruleReads(regra('close', '>', 'rsi(14)')), false);
});

test('entra e sai na abertura da barra seguinte ao sinal, nunca no fechamento que o gerou', () => {
  const strategy = { ...base, entry: [regra('close', '>', '10')], exit: [regra('close', '<', '10')] };
  const trades = runStrategyOn(strategy, 'AAPL', barras([8, 9, 11, 12, 9, 8, 13, 14], 16));
  assert.ok(Array.isArray(trades), String(trades));
  assert.equal(trades.length, 2);

  // O sinal nasce no dia 3 (preço 11); a entrada é a abertura do dia 4, que é 12.
  assert.equal(trades[0].entryDate, dia(4));
  assert.equal(trades[0].entryPrice, 12);
  // A saída nasce no dia 5 (preço 9); sai na abertura do dia 6, que é 8.
  assert.equal(trades[0].exitDate, dia(6));
  assert.equal(trades[0].exitPrice, 8);
  perto(trades[0].percent, -33.3333, 'primeiro trade');
  assert.equal(trades[0].open, undefined);

  // O último fica aberto e é fechado pelo fechamento da última barra, marcado como tal.
  assert.equal(trades[1].entryPrice, 14);
  assert.equal(trades[1].exitPrice, 16);
  assert.equal(trades[1].open, true);
  perto(trades[1].percent, 14.2857, 'segundo trade');
});

test('o cruzamento só vale na barra em que atravessa, não enquanto fica acima', () => {
  const strategy = { ...base, entry: [regra('close', 'crosses above', '10')], exit: [regra('close', '<', '10')] };
  // Sobe o 10 no dia 3 e fica acima: tem de haver uma entrada só, não uma por dia.
  const trades = runStrategyOn(strategy, 'AAPL', barras([8, 9, 11, 12, 13, 14, 15, 16]));
  assert.ok(Array.isArray(trades), String(trades));
  assert.equal(trades.length, 1);
  assert.equal(trades[0].entryDate, dia(4));
});

test('uma regra que o motor não lê não vira backtest torto: vira recado', () => {
  assert.equal(runStrategyOn({ ...base, entry: [regra('close', '>', 'rsi(14)')] }, 'AAPL', barras([1, 2, 3])),
    'One of the entry rules could not be read.');
  assert.equal(runStrategyOn({ ...base, entry: [regra('close', '>', '1')] }, 'AAPL', barras([1])),
    'Not enough history to test this strategy.');
});

test('as métricas da estratégia saem dos trades, com o capital somando um sobre o outro', () => {
  assert.deepEqual(strategyStats([]), emptyStats);
  const trade = (percent: number): BacktestTrade =>
    ({ symbol: 'AAPL', entryDate: dia(1), entryPrice: 10, exitDate: dia(2), exitPrice: 10, percent });

  const stats = strategyStats([trade(10), trade(-5), trade(-5), trade(20)]);
  assert.equal(stats.trades, 4);
  assert.equal(stats.wins, 2);
  assert.equal(stats.losses, 2);
  assert.equal(stats.winRate, 50);
  perto(stats.avgWin, 15, 'ganho médio');
  perto(stats.avgLoss, 5, 'perda média');
  perto(stats.riskReward, 3, 'risco retorno');
  // 1 × 1,10 × 0,95 × 0,95 × 1,20 = 1,19130
  perto(stats.profit, 19.13, 'lucro');
  // Pico em 1,10 e vale em 0,99275: queda de 9,75%.
  perto(stats.maxDrawdown, 9.75, 'drawdown');
  assert.equal(stats.best, 20);
  assert.equal(stats.worst, -5);
  assert.equal(stats.winStreak, 1);
  assert.equal(stats.lossStreak, 2);

  // Sem perda nenhuma não há risco/retorno para mostrar, e inventar um seria mentira.
  assert.equal(strategyStats([trade(5), trade(7)]).riskReward, undefined);
  assert.equal(strategyStats([trade(5), trade(7)]).maxDrawdown, 0);
  // O zero a zero não conta nem como ganho nem como perda.
  const neutro = strategyStats([trade(0), trade(0)]);
  assert.equal(neutro.wins, 0);
  assert.equal(neutro.losses, 0);
  assert.equal(neutro.winStreak, 0);
});

test('as barras de aquecimento alimentam o indicador mas não abrem trade na janela', () => {
  const strategy = { ...base, entry: [regra('close', '>', '10')], exit: [regra('close', '<', '10')] };
  const precos = [11, 12, 9, 8, 11, 12, 9, 8];
  // Sem janela: dois trades, um começando no dia 2 e outro no dia 6.
  const todos = runStrategyOn(strategy, 'AAPL', barras(precos));
  assert.ok(Array.isArray(todos), String(todos));
  assert.deepEqual(todos.map(trade => trade.entryDate), [dia(2), dia(6)]);

  // Com a janela abrindo no dia 5, o trade do começo não entra, e a média segue valendo.
  const janela = runStrategyOn(strategy, 'AAPL', barras(precos), dia(5));
  assert.ok(Array.isArray(janela), String(janela));
  assert.deepEqual(janela.map(trade => trade.entryDate), [dia(6)]);
});

test('a estratégia de código roda pelo compilador do Builder, e dá o mesmo que a de regras', () => {
  const precos = [8, 9, 11, 12, 9, 8, 13, 14];
  const porRegra = runStrategyOn(
    { ...base, entry: [regra('close', '>', '10')], exit: [regra('close', '<', '10')] }, 'AAPL', barras(precos, 16));
  // A primeira saída do script é a entrada; a segunda, a saída.
  const porCodigo = runStrategyOn(
    { ...base, mode: 'code', entry: [], exit: [], code: 'indicator("T")\nplot(close > 10)\nplot(close < 10)' },
    'AAPL', barras(precos, 16));
  assert.ok(Array.isArray(porRegra) && Array.isArray(porCodigo), String(porRegra) + ' | ' + String(porCodigo));
  assert.deepEqual(porCodigo, porRegra);

  // Sem a segunda saída, a posição só fecha no fim da janela.
  const semSaida = runStrategyOn({ ...base, mode: 'code', entry: [], exit: [], code: 'plot(close > 10)' },
    'AAPL', barras(precos, 16));
  assert.ok(Array.isArray(semSaida), String(semSaida));
  assert.equal(semSaida.length, 1);
  assert.equal(semSaida[0].open, true);
  assert.equal(semSaida[0].entryDate, dia(4));

  // Script que não compila, ou que não desenha nada, vira recado.
  assert.equal(runStrategyOn({ ...base, mode: 'code', entry: [], exit: [], code: 'isto não é pine' }, 'AAPL', barras(precos)),
    'Linha 1 · Esperado “=”.');
  assert.equal(codeOutputs(''), 'Use plot(expressão) ou metric("Rótulo", expressão).');

  // A discricionária não é medida por backtest, e dizer isso é melhor que rodar vazio.
  assert.equal(runStrategyOn({ ...base, mode: 'manual' }, 'AAPL', barras(precos)),
    'A manual strategy is measured by its Journal trades, not by a backtest.');
});
