import assert from 'node:assert/strict';
import { afterEach, it, type TestContext } from 'node:test';
import '../../test/dom.mjs';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import { initialWorkspace } from '../workspace.ts';
import { prepareProjectChange } from '../dashboard/builderStorage.ts';
import type { CommitBuilderProject } from '../useWorkspace.ts';
import { analyzeDocument, type EditorDocument } from './editorAnalysis.ts';
import { createEditorAnalyzer } from './editorAnalysisClient.ts';
import { problemText } from './diagnostics.ts';
import { libraryKey, readLibrary, serializeLibrary } from './library/libraryStore.ts';
import { localLibrary } from './library/localLibrary.ts';
import { panelHost } from './program/panelHost.ts';
import type { HostRequest } from './program/panelMessages.ts';
import { newPublishDraft } from './publishDraft.ts';
import { newScript } from './scripts.ts';
import { validateSave } from './validateSave.ts';

const engine = await newQuickJSWASMModuleFromVariant(variant);
const broken = 'function Panel(){ return <button onClick={()=>missingFn()}>Click</button> }';
const valid = 'function Panel(){ const unused = 1; return <p>OK</p> }';
afterEach(() => localStorage.clear());

// Only the browser transport is replaced. Both the analyzer and the trial
// render use the actual compilers and QuickJS in this test process.
function transport(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const sent = { analyses: 0, renders: 0, live: 0 };
  class LocalWorker {
    host?: ReturnType<typeof panelHost>;
    onmessage?: (event: {data: unknown}) => void;
    constructor() { sent.live++; }
    async postMessage(request: EditorDocument | HostRequest) {
      if ('source' in request) {
        sent.analyses++;
        const data = await analyzeDocument(structuredClone(request));
        this.onmessage?.({data});
      } else {
        sent.renders++;
        this.host = panelHost(engine);
        const data = this.host.handle(structuredClone(request));
        queueMicrotask(() => this.onmessage?.({data}));
      }
    }
    terminate() { this.host?.dispose(); sent.live--; }
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: LocalWorker });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'Worker', previous);
    else Reflect.deleteProperty(globalThis, 'Worker');
    assert.equal(sent.live, 0);
  });
  return sent;
}

function library() {
  let state = initialWorkspace();
  const commit: CommitBuilderProject = async (key, prepare) => {
    const change = prepare(state);
    localStorage.setItem(key, change.value);
    state = change.state;
  };
  return () => localLibrary(readLibrary(), state, commit);
}

it('rejects the same callback error in Run, Save, Publish and a legacy installation before rendering', async t => {
  const sent = transport(t);
  const file = newScript('Panel', [], broken);
  const draft = { ...newPublishDraft(file), description: 'Callback' };
  const run = createEditorAnalyzer();
  const [issue] = await run.analyze(file);
  run.dispose();
  assert.match(issue.message, /missingFn/);
  const error = { message: problemText(issue) };
  const repository = library();
  await assert.rejects(validateSave(file), error);
  await assert.rejects(repository().publish({ file, draft }), error);
  assert.equal(localStorage.getItem(libraryKey), null);
  const data = readLibrary();
  data.publications.push({ id: 'legacy', projectId: file.id, type: 'Panel', author: 'You',
    releases: [{ draft, source: broken, version: '1.0.0', date: new Date().toISOString(), note: '' }] });
  localStorage.setItem(libraryKey, serializeLibrary(data));
  const repo = repository();
  await assert.rejects(repo.actions.install(repo.view.items[0], file.section), error);
  assert.deepEqual(readLibrary().installations, []);
  assert.deepEqual(sent, { analyses: 4, renders: 0, live: 0 });
});

it('allows warnings through Save, Publish and installation but preserves the installed release after a bad update', async t => {
  const sent = transport(t);
  const file = newScript('Panel', [], valid);
  const draft = { ...newPublishDraft(file), description: 'Warnings only' };
  const checked = await validateSave(file);
  const saved = prepareProjectChange(initialWorkspace(), undefined, file, undefined, checked);
  assert.equal(saved.state.catalogApps?.[0].source, valid);
  const repository = library();
  const expectedVersion = await repository().publish({ file, draft });
  const repo = repository();
  await repo.actions.install(repo.view.items[0], file.section);
  assert.equal(readLibrary().installations[0].source, valid);
  const before = localStorage.getItem(libraryKey);
  await assert.rejects(repository().publish({ file: { ...file, source: broken }, draft, expectedVersion }), /missingFn/);
  assert.equal(localStorage.getItem(libraryKey), before);
  assert.deepEqual(sent, { analyses: 4, renders: 3, live: 0 });
});

it('ties validation to the submitted source and retains the isolated runtime check', async t => {
  transport(t);
  const file = newScript('Panel', [], valid);
  const pending = validateSave(file);
  file.source = broken;
  const checked = await pending;
  assert.deepEqual(checked, { type: 'Panel', source: valid });
  assert.throws(() => prepareProjectChange(initialWorkspace(), undefined, file, undefined, checked), /Validate the script/);
  await assert.rejects(validateSave({ ...file, source: 'function Panel(){ throw Error("trial failed") }' }), /trial failed/);
});

it('does not promote a panel when analysis is unavailable, and still checks native studies', async () => {
  await assert.rejects(validateSave(newScript('Panel', [], valid)), /analysis incomplete/);
  await assert.rejects(validateSave(newScript('Indicator', [], 'indicator("Test")\nplot(missing)')), /missing/);
  await assert.rejects(validateSave(newScript('Metric', [], 'PRICE @')), /column 7/);
  assert.equal(await validateSave(newScript('Metric', [], 'PRICE / MA200')), undefined);
});
