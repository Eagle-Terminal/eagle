import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_RESULT_COLUMNS, DEFAULT_RESULT_COLUMNS, MAX_RESULT_COLUMN_WIDTH, periodKey, periodLabel,
  readResultColumns, resultColumnWidth, resultRows, validResultColumns, validResultPeriod,
  weekStart } from './strategyResults.ts';
import type { BacktestTrade } from './strategyStats.ts';

const trade = (exitDate: string, percent: number): BacktestTrade =>
  ({ symbol: 'AAPL', entryDate: exitDate, entryPrice: 100, exitDate, exitPrice: 100 + percent, percent });

test('o período de um trade é aquele em que ele fechou', () => {
  assert.equal(periodKey('2026-03-18', 'years'), '2026');
  assert.equal(periodKey('2026-03-18', 'months'), '2026-03');
  // 18 de março de 2026 é uma quarta; a semana dele começou na segunda, dia 16.
  assert.equal(periodKey('2026-03-18', 'weeks'), '2026-03-16');
  // Domingo pertence à semana que começou na segunda anterior, não à seguinte.
  assert.equal(weekStart('2026-03-22'), '2026-03-16');
  assert.equal(weekStart('2026-03-16'), '2026-03-16');

  assert.equal(periodLabel('2026', 'years'), '2026');
  assert.equal(periodLabel('2026-03', 'months'), 'Mar 2026');
  assert.equal(periodLabel('2026-03-16', 'weeks'), '16 Mar 2026');
});

test('cada período vira uma linha com as métricas dele, do mais novo para o mais velho', () => {
  const trades = [trade('2025-11-04', 10), trade('2026-02-10', -5), trade('2026-02-20', 8)];

  const anos = resultRows(trades, 'years');
  assert.deepEqual(anos.map(linha => linha.key), ['2026', '2025']);
  assert.equal(anos[0].stats.trades, 2);
  assert.equal(anos[0].stats.wins, 1);
  assert.equal(anos[0].stats.losses, 1);
  assert.equal(anos[0].stats.winRate, 50);
  assert.equal(anos[1].stats.trades, 1);
  assert.equal(anos[1].stats.winRate, 100);

  const meses = resultRows(trades, 'months');
  assert.deepEqual(meses.map(linha => linha.label), ['Feb 2026', 'Nov 2025']);

  /* Semana sem trade nenhum não vira linha: a lista ficaria cheia de semanas em branco
     e o que aconteceu sumiria no meio delas. */
  const semanas = resultRows(trades, 'weeks');
  assert.equal(semanas.length, 3);
  assert.deepEqual(semanas.map(linha => linha.stats.trades), [1, 1, 1]);

  assert.deepEqual(resultRows([], 'months'), []);
});

test('as colunas dos resultados só aceitam o que a caixa sabe mostrar', () => {
  assert.equal(validResultColumns([{ id: 'period' }, { id: 'profit', width: 70 }]), true);
  assert.equal(validResultColumns([{ id: 'sharpe' } as never]), false);
  assert.equal(validResultColumns([{ id: 'profit' }, { id: 'profit' }]), false);
  assert.equal(validResultColumns([{ id: 'profit', width: MAX_RESULT_COLUMN_WIDTH + 1 }]), false);

  // Sem a coluna do período as linhas não diriam de quando são, então ela volta na frente.
  assert.deepEqual(readResultColumns([{ id: 'profit' }]), [{ id: 'period' }, { id: 'profit' }]);
  assert.deepEqual(readResultColumns(undefined), DEFAULT_RESULT_COLUMNS);
  assert.deepEqual(readResultColumns([]), DEFAULT_RESULT_COLUMNS);
  assert.deepEqual(DEFAULT_RESULT_COLUMNS.map(column => column.id), ['period']);
  assert.ok(DEFAULT_RESULT_COLUMNS.length < ALL_RESULT_COLUMNS.length);

  assert.equal(resultColumnWidth({ id: 'period' }), 64);
  assert.equal(resultColumnWidth({ id: 'period', width: 9999 }), MAX_RESULT_COLUMN_WIDTH);

  assert.equal(validResultPeriod('weeks'), true);
  assert.equal(validResultPeriod('decades'), false);
});
