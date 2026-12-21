import assert from 'node:assert/strict';
import { it } from 'node:test';
import { isError, orderedProblems, problemSummary, type Problem } from './diagnostics.ts';
import { analyzeDocument } from './editorAnalysis.ts';
import { createEditorAnalyzer } from './editorAnalysisClient.ts';

it('reports author directives, JSX, unresolved names and SDK issues together, without running a panel', async () => {
  const issues = await analyzeDocument({ type: 'Panel', source: [
    '//@controls wrong',
    '//@layout wrong',
    'function Panel({ eagle }) {',
    '  const a = ;',
    '  const b = eagle.history("AAPL", "1D");',
    '  return <p>{missingName} {a} {b}</p>;',
    '}',
  ].join('\n') });
  assert.deepEqual(issues.filter(isError).map(p => p.line), [1, 2, 4, 5, 6]);
  assert.equal(problemSummary(issues), '5 errors');
  assert.deepEqual(await analyzeDocument({ type: 'Panel', source: 'function Panel(){ return <p>OK</p> }' }), []);
});

it('keeps actionable errors first, removes duplicates and caps very large diagnostic lists', () => {
  const info: Problem = { severity: 'info', line: 1, message: 'reuse' };
  const error = { line: 4, message: 'missing' };
  const warning: Problem = { severity: 'warning', line: 2, message: 'unused' };
  const issues = orderedProblems([info, warning, error, { ...error }]);
  assert.deepEqual(issues, [error, warning, info]);
  assert.equal(problemSummary(issues), '1 error · 1 warning · 1 info');
  assert.equal(issues.filter(isError).length, 1);
  assert.equal(orderedProblems([info, warning]).some(isError), false);
  const large = orderedProblems([...Array.from({ length: 111 }, (_, i) => ({ ...warning, line: i + 1 })), error]);
  assert.deepEqual(large[0], error);
  assert.equal(large.length, 101);
  assert.equal(large.at(-1)?.severity, 'info');
});

it('reuses completed checks, cancels obsolete drafts and keeps syntax diagnostics when a worker fails', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const workers: LocalWorker[] = [];
  class LocalWorker {
    onmessage?: (event: {data: Problem[]}) => void;
    onerror?: () => void;
    stopped = false;
    constructor() { workers.push(this); }
    terminate() { this.stopped = true; }
    postMessage() {}
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: LocalWorker });
  const client = createEditorAnalyzer();
  t.after(() => {
    client.dispose();
    if (previous) Object.defineProperty(globalThis, 'Worker', previous);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  const draft = { type: 'Panel' as const, source: 'function Panel() { return <p/> }' };
  const first = client.analyze(draft);
  assert.equal(client.analyze(draft), first);
  const next = client.analyze({ ...draft, source: draft.source + ' ' });
  assert.equal(workers[0].stopped, true);
  assert.deepEqual(await first, []);
  workers[1].onmessage!({ data: [{ line: 1, message: 'Example' }] });
  assert.equal((await next)[0].message, 'Example');
  assert.equal(next, client.analyze({ ...draft, source: draft.source + ' ' }));
  const fallback = client.analyze({ type: 'Panel', source: 'function Panel(){\n const value = ;\n}' });
  workers[1].onerror!();
  assert.equal((await fallback)[0].line, 2);
  assert.equal(workers[1].stopped, true);
});

it('flags incomplete analysis, retries an unchanged revision and never caches worker startup failures', async t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  let attempts = 0;
  class UnstableWorker {
    constructor() { if (++attempts === 1) throw Error('Could not load worker'); }
    onmessage?: (event: { data: Problem[] | null }) => void;
    postMessage() {
      const data = attempts === 2 ? null : [{ line: 1, message: 'Unknown function' }];
      queueMicrotask(() => this.onmessage?.({ data }));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: UnstableWorker });
  const analyzer = createEditorAnalyzer();
  t.after(() => {
    analyzer.dispose();
    if (prior) Object.defineProperty(globalThis, 'Worker', prior);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  const doc = { type: 'Panel' as const, source: 'function Panel(){ return <button onClick={()=>missingFn()}/> }' };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const [issue] = await analyzer.analyze(doc);
    assert.equal(issue.code, 'analysis.unavailable');
    assert.ok(isError(issue));
    assert.equal(attempts, attempt);
  }
  assert.equal((await analyzer.analyze(doc))[0].message, 'Unknown function');
  assert.equal(attempts, 3);
  analyzer.dispose();
  Reflect.deleteProperty(globalThis, 'Worker');
  const [unavailable] = await analyzer.analyze(doc);
  assert.equal(unavailable.code, 'analysis.unavailable');
  const [partial] = await analyzer.analyze({ type: 'Metric', source: 'PRICE / MA200' });
  assert.equal(partial.severity, 'warning');
  const [syntax] = await analyzer.analyze({ type: 'Metric', source: 'PRICE @' });
  assert.ok(isError(syntax));
  assert.equal(syntax.column, 7);
});
