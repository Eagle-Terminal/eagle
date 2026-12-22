import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampColumn, DEFAULT_STRATEGY_COLUMNS, emptyStrategy, MAX_STRATEGIES, MAX_STRATEGY_CODE,
  MAX_STRATEGY_COLUMN_WIDTH, MAX_STRATEGY_RULES, MIN_STRATEGY_COLUMN_WIDTH, readStrategyColumns, RULE_OPS,
  MAX_STRATEGY_FOLDERS, STRATEGY_MODES, strategyColumnWidth, strategySummary, validStrategies, validStrategy,
  validStrategyColumns, validStrategyFolders, windowShort, windowText } from './strategies.ts';
import type { StrategyColumn } from './strategies.ts';
import type { Strategy } from './strategies.ts';

const at = '2026-12-22T00:00:00.000Z';
const base = emptyStrategy('s1', 'Breakout', 'AAPL', at);
const rules: Strategy = { ...base, entry: [{ left: 'close', op: '>', right: 'sma(200)' }] };
const code: Strategy = { ...base, mode: 'code', code: 'entry(close > sma(200));' };
const manual: Strategy = { ...base, mode: 'manual' };

test('uma estratégia só vale se o jeito dela combinar com o que ela carrega', () => {
  assert.deepEqual([...STRATEGY_MODES], ['rules', 'code', 'manual']);
  for (const item of [rules, code, manual]) assert.ok(validStrategy(item), item.mode);

  // De regras sem regra de entrada não tem o que rodar.
  assert.equal(validStrategy(base), false);
  // De código sem código, idem.
  assert.equal(validStrategy({ ...base, mode: 'code' }), false);
  assert.equal(validStrategy({ ...base, mode: 'code', code: '   ' }), false);
  // Os três jeitos não se misturam: regra guardada numa de código ninguém executa.
  assert.equal(validStrategy({ ...code, entry: rules.entry }), false);
  assert.equal(validStrategy({ ...code, exit: rules.entry }), false);
  assert.equal(validStrategy({ ...manual, entry: rules.entry }), false);
  assert.equal(validStrategy({ ...manual, code: 'x' }), false);
  assert.equal(validStrategy({ ...rules, code: 'x' }), false);
});

test('o que a caixa mostra em cada linha diz o jeito ou a própria regra', () => {
  assert.equal(strategySummary(manual), 'Manual');
  assert.equal(strategySummary(code), 'Code');
  assert.equal(strategySummary(rules), 'close > sma(200)');
  assert.equal(strategySummary({ ...rules, entry: [...rules.entry, { left: 'rsi(14)', op: '<', right: '30' }] }),
    'close > sma(200) and rsi(14) < 30');
});

test('nome, regra, janela e universo têm limite, e o id não se repete', () => {
  assert.equal(validStrategy({ ...rules, name: '' }), false);
  assert.equal(validStrategy({ ...rules, name: ' ' }), false);
  assert.equal(validStrategy({ ...rules, name: 'a'.repeat(81) }), false);
  assert.ok(validStrategy({ ...rules, name: 'a'.repeat(80) }));
  assert.equal(validStrategy({ ...rules, id: '' }), false);

  for (const op of RULE_OPS) assert.ok(validStrategy({ ...rules, entry: [{ left: 'close', op, right: '1' }] }));
  assert.equal(validStrategy({ ...rules, entry: [{ left: 'close', op: '!=' as never, right: '1' }] }), false);
  assert.equal(validStrategy({ ...rules, entry: [{ left: '', op: '>', right: '1' }] }), false);
  const muitas = Array.from({ length: MAX_STRATEGY_RULES + 1 }, () => rules.entry[0]);
  assert.equal(validStrategy({ ...rules, entry: muitas }), false);
  assert.ok(validStrategy({ ...rules, entry: muitas.slice(1) }));

  assert.equal(validStrategy({ ...code, code: 'x'.repeat(MAX_STRATEGY_CODE + 1) }), false);

  // A janela é unidade e quantidade, para o mesmo recorte valer amanhã.
  assert.ok(validStrategy({ ...rules, window: { unit: 'months', amount: 6 } }));
  assert.equal(validStrategy({ ...rules, window: { unit: 'years', amount: 0 } }), false);
  assert.equal(validStrategy({ ...rules, window: { unit: 'years', amount: 51 } }), false);
  assert.equal(validStrategy({ ...rules, window: { unit: 'months', amount: 601 } }), false);
  assert.equal(validStrategy({ ...rules, window: { unit: 'weeks' as never, amount: 2 } }), false);

  // O backtest roda num ticker ou numa watchlist inteira, e em mais nada.
  assert.ok(validStrategy({ ...rules, universe: { kind: 'watchlist', id: 'lista' } }));
  assert.equal(validStrategy({ ...rules, universe: { kind: 'symbol', symbol: '' } }), false);
  assert.equal(validStrategy({ ...rules, universe: { kind: 'folder' as never, id: 'x' } }), false);

  assert.equal(validStrategy({ ...rules, created: 'ontem' }), false);
  assert.equal(validStrategy({ ...rules, updated: 'ontem' }), false);

  assert.ok(validStrategies([rules, { ...code, id: 's2' }]));
  assert.equal(validStrategies([rules, { ...code, id: 's1' }]), false);
  assert.equal(validStrategies(Array.from({ length: MAX_STRATEGIES + 1 }, (_, i) => ({ ...rules, id: 's' + i }))), false);
});

test('a janela aparece no singular quando é uma só', () => {
  assert.equal(windowText({ unit: 'years', amount: 1 }), '1 year');
  assert.equal(windowText({ unit: 'years', amount: 3 }), '3 years');
  assert.equal(windowText({ unit: 'months', amount: 1 }), '1 month');
  assert.equal(windowText({ unit: 'months', amount: 6 }), '6 months');
});

test('as colunas da lista e o resumo guardado só aceitam o que sabem mostrar', () => {
  assert.equal(validStrategyColumns([{ id: 'profit' }, { id: 'history', width: 40 }]), true);
  assert.equal(validStrategyColumns([]), true);
  // Repetida desenharia a mesma coluna duas vezes; inventada não desenharia nada.
  assert.equal(validStrategyColumns([{ id: 'profit' }, { id: 'profit' }]), false);
  assert.equal(validStrategyColumns([{ id: 'sharpe' as StrategyColumn }]), false);
  // Largura fora do limite não é desenhável: ou some, ou come a linha inteira.
  assert.equal(validStrategyColumns([{ id: 'profit', width: 2 }]), false);
  assert.equal(validStrategyColumns([{ id: 'profit', width: 9999 }]), false);

  /* O formato da primeira versão era só o nome. Um painel que o validador recusa
     derruba o dashboard inteiro, e com ele o espaço de trabalho de quem já usou. */
  assert.equal(validStrategyColumns(['profit', 'history']), true);
  /* Nome e ativo viraram colunas depois; entram sempre na frente, senão uma conta
     salva antes disso abriria a lista sem nome e sem onde a estratégia roda. */
  assert.deepEqual(readStrategyColumns(['profit', 'history']),
    [{ id: 'name' }, { id: 'universe' }, { id: 'profit' }, { id: 'history' }]);
  // Já salvas, ficam onde a pessoa pôs, com a largura que ela deu.
  assert.deepEqual(readStrategyColumns([{ id: 'profit' }, { id: 'name', width: 90 }, { id: 'universe' }]),
    [{ id: 'profit' }, { id: 'name', width: 90 }, { id: 'universe' }]);
  assert.deepEqual(readStrategyColumns(undefined), DEFAULT_STRATEGY_COLUMNS);
  assert.deepEqual(DEFAULT_STRATEGY_COLUMNS.map(column => column.id), ['name', 'universe', 'profit']);

  // A largura de fábrica vale enquanto ninguém arrastou, e o arrasto é limitado.
  assert.equal(strategyColumnWidth({ id: 'history' }), 32);
  assert.equal(strategyColumnWidth({ id: 'history', width: 90 }), 90);
  assert.equal(clampColumn(5), MIN_STRATEGY_COLUMN_WIDTH);
  assert.equal(clampColumn(9999), MAX_STRATEGY_COLUMN_WIDTH);

  const resumo = { at: '2026-12-22T10:00:00.000Z', from: '2025-12-22', trades: 3, winRate: 66.7,
    profit: 12.5, maxDrawdown: 4.2, symbols: 1, skipped: 0 };
  const base = emptyStrategy('s1', 'Teste', 'AAPL', '2026-12-22T10:00:00.000Z');
  const comRegra = { ...base, entry: [{ left: 'close', op: '>' as const, right: 'sma(200)' }] };
  assert.equal(validStrategy({ ...comRegra, lastRun: resumo }), true);
  // Um número que não é número derrubaria a lista inteira na hora de desenhar.
  assert.equal(validStrategy({ ...comRegra, lastRun: { ...resumo, profit: Number.NaN } }), false);
  assert.equal(validStrategy({ ...comRegra, lastRun: { ...resumo, at: 'ontem' } }), false);

  // A janela curta é o que cabe na coluna estreita.
  assert.equal(windowShort({ unit: 'years', amount: 1 }), '1Y');
  assert.equal(windowShort({ unit: 'months', amount: 6 }), '6M');
});

test('as pastas e o pin só valem com o que a barra lateral consegue mostrar', () => {
  assert.equal(validStrategyFolders([]), true);
  assert.equal(validStrategyFolders([{ id: 'f1', name: 'Sistemáticas' }, { id: 'f2', name: 'Testes', pinned: true }]), true);
  // Pasta sem nome não teria no que a pessoa apertar.
  assert.equal(validStrategyFolders([{ id: 'f1', name: '   ' }]), false);
  // Duas com o mesmo id: a lista não saberia qual abrir.
  assert.equal(validStrategyFolders([{ id: 'f1', name: 'Uma' }, { id: 'f1', name: 'Outra' }]), false);
  assert.equal(validStrategyFolders(Array.from({ length: MAX_STRATEGY_FOLDERS + 1 },
    (_, i) => ({ id: 'f' + i, name: 'Pasta ' + i }))), false);

  const base = emptyStrategy('s1', 'Teste', 'AAPL', '2026-12-22T10:00:00.000Z');
  const comRegra = { ...base, entry: [{ left: 'close', op: '>' as const, right: 'sma(200)' }] };
  // Fora de pasta é o normal, e vale tanto ausente como null.
  assert.equal(validStrategy(comRegra), true);
  assert.equal(validStrategy({ ...comRegra, folderId: null, pinned: true }), true);
  assert.equal(validStrategy({ ...comRegra, folderId: 'f1' }), true);
  assert.equal(validStrategy({ ...comRegra, folderId: 'x'.repeat(200) }), false);
});
