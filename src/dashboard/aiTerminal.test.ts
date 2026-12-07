import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPTY_TERMINAL, terminalReducer, terminalPromptText, validAiTerminal } from './aiTerminal.ts';
import type { TerminalTurn } from './aiTerminal.ts';

const first: TerminalTurn = { id: 'one', question: 'Review my list', reply: ['Local context.'], symbols: ['AAA'], context: ['Universe'] };

test('starts a new chat, remembers the active thread, and appends without dropping earlier turns', () => {
  const started = terminalReducer(EMPTY_TERMINAL, { kind: 'open', chatId: 'chat-1' });
  assert.equal(started.activeId, 'chat-1');
  assert.equal(started.chats.length, 0);
  const sent = terminalReducer(started, { kind: 'send', chatId: 'chat-1', turn: first });
  const second = terminalReducer(sent, { kind: 'send', chatId: 'chat-1', turn: { ...first, id: 'two' } });
  assert.deepEqual(second.chats[0].turns.map(turn => turn.id), ['one', 'two']);
  assert.equal(second.chats[0].title, 'Review my list');
  assert.equal(validAiTerminal(second), true);
  assert.equal(terminalReducer(second, { kind: 'send', chatId: 'chat-1', turn: first }), second);
});

test('saves a prompt and replaces all ticker placeholders without inventing a ticker', () => {
  const prompt = { id: 'p', label: 'Compare', text: 'Compare {TICKER} with peers of {TICKER}.' };
  const saved = terminalReducer(EMPTY_TERMINAL, { kind: 'save-prompt', prompt });
  assert.deepEqual(saved.prompts, [prompt]);
  assert.equal(terminalPromptText(prompt.text, 'AAA'), 'Compare AAA with peers of AAA.');
  assert.equal(terminalPromptText('Review {TICKER}.'), 'Review the selected stock.');
  assert.equal(terminalReducer(saved, { kind: 'save-prompt', prompt }), saved);
});

test('rejects malformed or duplicate history data without accepting unsafe symbol strings', () => {
  const sent = terminalReducer(EMPTY_TERMINAL, { kind: 'send', chatId: 'chat-1', turn: first });
  assert.equal(validAiTerminal({ ...sent, chats: [sent.chats[0], sent.chats[0]] }), false);
  assert.equal(terminalReducer(sent, { kind: 'send', chatId: 'chat-1', turn: { ...first, id: 'two', symbols: ['not a symbol'] } }), sent);
  assert.equal(validAiTerminal({ ...sent, prompts: [null] }), false);
});
