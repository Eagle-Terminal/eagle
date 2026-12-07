import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPTY_TERMINAL, insertTerminalPrompt, terminalComposerTrigger, terminalReducer, terminalPromptText, validAiTerminal } from './aiTerminal.ts';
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

test('detects slash commands and mentions at the caret without matching URLs or emails', () => {
  assert.deepEqual(terminalComposerTrigger('Review /ear tomorrow', 11), { kind: 'prompt', start: 7, end: 11, query: 'ear' });
  assert.deepEqual(terminalComposerTrigger('Review @Res tomorrow', 11), { kind: 'context', start: 7, end: 11, query: 'Res' });
  assert.deepEqual(terminalComposerTrigger('First line\n/', 12), { kind: 'prompt', start: 11, end: 12, query: '' });
  assert.equal(terminalComposerTrigger('person@domain', 13), undefined);
  assert.equal(terminalComposerTrigger('https://eagle', 13), undefined);
  assert.equal(terminalComposerTrigger('3/4', 3), undefined);
});

test('inserts a chosen prompt at the saved selection and preserves surrounding text', () => {
  assert.deepEqual(insertTerminalPrompt('Before   after', 7, 9, 'Compare AAA.'), { value: 'Before Compare AAA. after', caret: 20 });
  assert.deepEqual(insertTerminalPrompt('Keep this.', 10, 10, 'Summarize.'), { value: 'Keep this. Summarize.', caret: 21 });
  assert.deepEqual(insertTerminalPrompt('A,B', 1, 1, 'Check'), { value: 'A Check,B', caret: 7 });
});

test('trims inserted text to the input limit while keeping the existing suffix', () => {
  const draft = 'A'.repeat(3990) + ' suffix';
  const edit = insertTerminalPrompt(draft, 3990, 3990, 'compare');
  assert.equal(edit.value.length, 4000);
  assert.ok(edit.value.endsWith(' suffix'));
});
