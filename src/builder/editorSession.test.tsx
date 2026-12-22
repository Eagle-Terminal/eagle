import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { act, Activity, useState } from 'react';
import { cleanup, render } from '../../test/render.mjs';
import { SourceEditor } from './SourceEditor.tsx';

test('a session check remounts the editor with the same model and cursor, even across tabs', async t => {
  // Keep the real SourceEditor and sourceMonaco lifecycle; replace only the
  // browser-only Monaco API in jsdom. Monaco owns undo on the text model.
  const disposable = { dispose() {} };
  const models: ReturnType<typeof createModel>[] = [];
  function createModel(value: string) {
    const model = { getValue: () => value, updateOptions() {}, dispose: t.mock.fn() };
    models.push(model);
    return model;
  }
  const editor = {
    createModel, defineTheme() {}, setModelMarkers() {}, EditorOption: { fontInfo: 0 },
    create(_host: HTMLElement, { model }: { model: ReturnType<typeof createModel> }) {
      return {
        model, column: 1, dispose: t.mock.fn(),
        setModel(next: typeof model) { this.model = next; this.column = 1; },
        getPosition() { return { lineNumber: 1, column: this.column }; },
        saveViewState() { return { column: this.column }; },
        restoreViewState(view: { column: number }) { this.column = view.column; },
        getOption: () => ({ typicalFullwidthCharacterWidth: 8 }), getLayoutInfo: () => ({ contentWidth: 600 }),
        onDidChangeCursorPosition: () => disposable, onDidChangeModelContent: () => disposable,
        onDidLayoutChange: () => disposable, createDecorationsCollection: () => ({ set() {} }),
        getContribution() {}, render() {},
      };
    },
  };
  const created = t.mock.method(editor, 'create');
  Object.assign(window, { ResizeObserver: class {}, matchMedia: () => ({}) });
  Object.assign(globalThis, { __testMonaco: editor });
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!specifier.startsWith('monaco-editor/')) return next(specifier, context);
      const code = specifier === 'monaco-editor/editor'
        ? 'export const editor = globalThis.__testMonaco, MarkerSeverity = {}, Range = {}, Uri = { from: x => x }, languages = new Proxy({}, {get: () => () => {}})'
        : 'export default class {}';
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code) };
    },
  });
  t.after(async () => {
    await cleanup();
    hooks.deregister();
    Reflect.deleteProperty(globalThis, '__testMonaco');
    Reflect.deleteProperty(window, 'matchMedia');
    Reflect.deleteProperty(window, 'ResizeObserver');
  });
  await import('./sourceMonaco.ts');
  let show!: (id: string) => void;
  function Workspace() {
    const [id, setId] = useState('first');
    show = setId;
    return <Activity mode={id ? 'visible' : 'hidden'}>
      <SourceEditor documentId={id} openFiles={[{ id: 'first' }, { id: 'second' }]} value={id} kind="Panel"
        fontSize={13} wrap problems={[]} onCursor={() => {}} onChange={assert.fail} onSave={assert.fail} onRun={assert.fail} />
    </Activity>;
  }
  const { unmount } = await render(<Workspace />);
  const before = created.mock.calls[0].result!;
  before.column = 4;
  await act(async () => show('second'));
  before.column = 5;
  await act(async () => show(''));
  assert.equal(before.dispose.mock.callCount(), 1);
  assert.deepEqual(models.map(m => m.dispose.mock.callCount()), [0, 0]);
  await act(async () => show('second'));
  const after = created.mock.calls[1].result!;
  assert.equal(after.model, models[1]);
  assert.equal(after.column, 5);
  await act(async () => show('first'));
  assert.equal(after.model, models[0]);
  assert.equal(after.column, 4);
  await act(async () => show(''));
  await unmount();
  assert.deepEqual(models.map(m => m.dispose.mock.callCount()), [1, 1]);
});
