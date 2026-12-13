import assert from 'node:assert/strict';
import test from 'node:test';
import { terminalContextReply, terminalMetricSymbols } from './aiTerminalContext.ts';
import { EMPTY_TERMINAL, terminalReducer, validAiTerminal } from './aiTerminal.ts';
import type { MarketData } from './marketData.ts';

const market: MarketData = {
  symbol: 'AAA', folders: [], notes: {},
  lists: [
    { id: 'list-1', name: 'Research', folderId: null, symbols: ['AAA', 'BBB'] },
    { id: 'list-2', name: 'Long List', folderId: null, symbols: ['BBB', 'CCC'] },
  ],
  companies: { AAA: { sector: 'Energy' }, BBB: { sector: 'Energy' }, CCC: { sector: 'Health Care' } },
  fundamentals: { BBB: { 'EPS Rating': 0, 'ROE': '12%' } },
};

test('shows only attached list membership and classifies overlapping symbols once', () => {
  const turn = terminalContextReply(market, ['list-1', 'list-2']);
  assert.deepEqual(turn.symbols, ['AAA', 'BBB', 'CCC']);
  assert.deepEqual(turn.context, ['Research', 'Long List']);
  assert.deepEqual(turn.sections?.[1]?.rows, [
    { label: 'Energy', value: '2' }, { label: 'Health Care', value: '1' },
  ]);
});

test('attaches metrics for the explicit symbol and preserves a zero value', () => {
  assert.deepEqual(terminalMetricSymbols(market), ['AAA', 'BBB', 'CCC']);
  const turn = terminalContextReply(market, [], 'BBB');
  assert.ok(turn.context.includes('Metrics · BBB'));
  assert.ok(turn.symbols.includes('BBB'));
  assert.deepEqual(turn.sections?.at(-1)?.rows, [
    { label: 'EPS Rating', value: '0' }, { label: 'ROE', value: '12%' },
  ]);
  assert.equal(terminalContextReply(market, [], 'CCC').sections?.at(-1)?.title, 'Company profile');
});

test('keeps saved turns compatible and rejects malformed structured replies', () => {
  const state = terminalReducer(EMPTY_TERMINAL, { kind: 'send', chatId: 'test', turn: {
    id: 'one', question: 'Review my lists', ...terminalContextReply(market, ['list-1']),
  } });
  assert.equal(validAiTerminal(state), true);
  assert.equal(terminalReducer(state, { kind: 'send', chatId: 'test', turn: {
    id: 'two', question: 'Malformed', reply: ['Local'], symbols: [], context: [],
    sections: [{ title: 'Metrics', rows: [{ label: 'EPS', value: ' ' }] }],
  } }), state);
});
