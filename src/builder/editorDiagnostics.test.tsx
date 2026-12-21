import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { act, createRef } from 'react';
import { byLabel, cleanup, dispatch, key, render } from '../../test/render.mjs';
import { markerMessage, problemColumns, problemFromMessage, problemText } from './diagnostics.ts';
import { checkSource, newScript } from './scripts.ts';
import { SourceEditor, type SourceActions } from './SourceEditor.tsx';

afterEach(cleanup);

it('identifies the offending JSX token, and the Pine line when no column is available', async () => {
  const jsx = await checkSource(newScript('Panel', [], 'function Panel() {\n  const a = ;\n  return <p/>\n}'));
  assert.deepEqual(jsx, { line: 2, column: 13, message: 'Unexpected token' });
  assert.deepEqual(problemColumns('  const a = ;', jsx.column), { startColumn: 13, endColumn: 14 });
  const pine = await checkSource(newScript('Indicator', [], '//@version=6\nindicator("Test")\nplot(close))'));
  assert.equal(pine?.line, 3);
  assert.equal(pine.column, undefined);
  assert.equal(problemText(pine), 'Line 3 · Fechamento inesperado.');
  assert.deepEqual(problemColumns('  plot(close))  '), { startColumn: 3, endColumn: 15 });
});

it('maps metric diagnostics back to the original formula with whitespace and return intact', async () => {
  const check = (source: string) => checkSource(newScript('Metric', [], source));
  assert.deepEqual(await check('  return PRICE +\n  * 2;  '), {
    line: 2, column: 3, message: 'Expected a field, number or expression.',
  });
  assert.equal((await check('return PRICE @ 2;'))?.column, 14);
  assert.equal((await check('return PRICE 2;'))?.column, 14);
  assert.equal((await check('return (PRICE + 2;'))?.column, 18);
  assert.equal(await check('  return PRICE +\n  2;  '), undefined);
});

it('preserves useful coordinates once and never attributes unrelated failures to line 1', () => {
  assert.equal(problemText(problemFromMessage('Linha 21 · missing data')), 'Line 21 · missing data');
  assert.equal(problemText(problemFromMessage('Line 9, column 2 · syntax error')), 'Line 9, column 2 · syntax error');
  assert.deepEqual(problemFromMessage('Service unavailable'), { message: 'Service unavailable' });
  assert.equal(markerMessage('Choose limit or period.\nMore info', 14), 'Choose limit\nor period.\nMore info');
  assert.deepEqual(problemColumns(''), { startColumn: 1, endColumn: 1 });
  assert.deepEqual(problemColumns('  value + 1', 3), { startColumn: 3, endColumn: 8 });
});

it('retains search, wraparound and error navigation when the rich editor is unavailable', async () => {
  const ref = createRef<SourceActions>();
  const source = 'value\n  someValue\n  problem()';
  const unexpected = () => assert.fail('Navigation must not edit, save or run the script');
  await render(<SourceEditor ref={ref} value={source} kind="Panel" fontSize={13} wrap
    problems={[{ line: 3, message: 'Unknown function' }]} onCursor={() => {}}
    onChange={unexpected} onSave={unexpected} onRun={unexpected}/>);
  const code = byLabel('Source code') as HTMLTextAreaElement;
  code.setSelectionRange(0, 5);
  await dispatch(code, new window.KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
  const search = byLabel('Find in code') as HTMLInputElement;
  assert.equal(search.value, 'value');
  await dispatch(search, new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
  assert.equal(code.selectionStart, 12);
  await key(search, 'Enter');
  assert.equal(code.selectionStart, 0);
  await key(search, 'Escape');
  await key(code, 'F8');
  assert.equal(source.slice(code.selectionStart, code.selectionEnd), 'problem()');
  await act(async () => ref.current!.find());
  assert.equal((byLabel('Find in code') as HTMLInputElement).value, 'problem()');
  await act(async () => ref.current!.find());
  assert.equal(document.querySelector('.eb-plain-find'), null);
  assert.equal(document.activeElement, code);
});
