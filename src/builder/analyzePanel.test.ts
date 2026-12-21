import assert from 'node:assert/strict';
import { it } from 'node:test';
import { analyzePanel } from './analyzePanel.ts';
import { sdkEntries } from './sdkEntries.ts';

it('reports all three MAG7 faults in one pass, then clears them on the corrected source', () => {
  const panel = [
    'function Panel({ eagle, state }) {',
    '  const TITULO_MAG7 = "MAG7 PERFORMANCE";',
    '  const HISTORY_LIMIT = ;',
    '  const historyOptions = { period: "D", limit: HISTORY_LIMIT, fields: ["openTime", "close"] };',
    '  function readHistory(ticker) {',
    '    const history = eagle.history(ticker, "1D");',
    '    return history.filter(bar => Number.isFinite(bar.close));',
    '  }',
    '  const data = ["AAPL", "MSFT"].map(readHistory);',
    '  const panelTitle = TITULO_MAG77;',
    '  return <div>{panelTitle} {state.period || "3M"} {data.length}</div>;',
    '}',
  ].join('\n');

  const issues = analyzePanel(panel);
  const errors = issues.filter(issue => issue.severity === 'error').sort((a, b) => a.line! - b.line!);
  assert.deepEqual(errors.map(issue => [issue.line, issue.column, issue.endColumn]), [
    [3, 25, 26], [6, 43, 47], [10, 22, 34],
  ]);
  assert.match(errors[0].message, /expected/i);
  assert.match(errors[1].message, /eagle\.history/);
  assert.match(errors[2].message, /TITULO_MAG77.+TITULO_MAG7/);
  assert.ok(issues.some(issue => issue.severity === 'warning' && issue.message.includes('historyOptions')));
  assert.deepEqual(analyzePanel(panel.replace('= ;', '= 280;').replace('"1D"', 'historyOptions')
    .replace('TITULO_MAG77', 'TITULO_MAG7')), []);
});

it('collects independent syntax faults and scope errors across lines and JSX expressions', () => {
  const problems = analyzePanel([
    'function Panel() {',
    '  const a = ;',
    '  const b = ;',
    '  const c = { missingField };',
    '  return <Fragment>{a}{b}{c}{missingFunction()}</Fragment>;',
    '}',
  ].join('\r\n'));
  assert.deepEqual(problems.map(p => p.line), [2, 3, 4, 5, 5]);
  assert.match(problems[2].message, /missingField/);
  assert.match(problems[3].message, /Fragment/);
  assert.match(problems[4].message, /missingFunction/);
});

it('marks duplicate bindings, unused locals and calling a number, including a top-level arrow panel', () => {
  const problems = analyzePanel([
    'const Panel = () => {',
    '  const duplicate = "x";',
    '  const duplicate = "y";',
    '  const unused = true;',
    '  const maxBars = 500;',
    '  return <div>{duplicate}{maxBars()}</div>;',
    '};',
  ].join('\n'));
  assert.deepEqual(problems.map(p => [p.line, p.severity]), [
    [2, 'error'], [3, 'error'], [4, 'warning'], [6, 'error'],
  ]);
  assert.match(problems[3].message, /not callable/i);
});

it('respects local shadowing, QuickJS builtins and dynamically assigned callbacks', () => {
  const panel = [
    'const theme = { accent: "#444" };',
    'function Panel({state, bars}) {',
    '  let action = 1;',
    '  action = () => state.value++;',
    '  const eagle = { local: () => new Map().size };',
    '  if (typeof optionalHelper !== "undefined") console.log("available");',
    '  return <Eagle.Card style={{color:theme.accent}} onClick={() => action()}>',
    '    {bars.map(bar => <p>{new Date(bar.openTime).getUTCDate()} {Math.round(bar.close)}</p>)}',
    '    {eagle.local()} {String(state.value ?? 0)} {JSON.stringify({title: "missingName"})}',
    '  </Eagle.Card>;',
    '}',
  ].join('\n');
  assert.deepEqual(analyzePanel(panel), []);
});

it('accepts typeof feature checks only within their guarded branches', () => {
  const issues = analyzePanel([
    'function Panel() {',
    '  const text = typeof Intl === "undefined" ? "ok" : Intl.NumberFormat("pt-BR").format(12);',
    '  if (typeof optionalHelper === "function") optionalHelper();',
    '  typeof optionalHelper !== "undefined" && optionalHelper();',
    '  if (typeof Intl === "undefined") Intl.NumberFormat();',
    '  optionalHelper();',
    '  return <p>{text}</p>;',
    '}',
  ].join('\n'));
  assert.deepEqual(issues.map(p => [p.line, p.severity]), [[5, 'error'], [6, 'error']]);
});

it('narrows typeof after a fallback return only until the enclosing block ends', () => {
  assert.deepEqual(analyzePanel([
    'function Panel() {',
    '  if (typeof Intl === "undefined") return <p>ok</p>;',
    '  return <p>{new Intl.NumberFormat().format(12)}</p>;',
    '}',
  ].join('\n')), []);
  const issues = analyzePanel([
    'function Panel({state}) {',
    '  if (state.enabled) {',
    '    if (typeof Intl === "undefined") { return <p>ok</p> }',
    '    console.log(new Intl.NumberFormat());',
    '  }',
    '  if (typeof Intl === "undefined") { if (state.hidden) return <p/> }',
    '  return <p>{new Intl.NumberFormat().format(12)}</p>;',
    '}',
  ].join('\n'));
  assert.deepEqual(issues.map(p => [p.line, p.severity]), [[7, 'error']]);
});

it('accepts the published JSX guide examples in the panel context', () => {
  const body = sdkEntries.filter(entry => entry.kind === 'Panel').map(entry => '(' + entry.code + ');').join('\n');
  assert.deepEqual(analyzePanel('function Panel({bars, symbol, state, eagle, ta, ui, theme, universe, controls, period, layout, width, height}) {\n' +
    body + '\nreturn <p/>;\n}'), []);
});

it('never runs author code while diagnosing it', () => {
  const problems = analyzePanel('throw Error("do not run"); function Panel(){return <p>{missingName}</p>}');
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /missingName/);
});
