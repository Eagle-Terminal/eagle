import assert from 'node:assert/strict';
import { it } from 'node:test';
import ts from 'typescript-js';
import { sdkProblems } from './analyzeSdk.ts';
import { functions, widgets } from '../eagle/contract.ts';

function check(source: string) {
  const options = { noLib: true, noResolve: true, allowJs: true, checkJs: true, jsx: ts.JsxEmit.Preserve };
  const file = ts.createSourceFile('Panel.jsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  const program = ts.createProgram(['Panel.jsx'], options, {
    ...ts.createCompilerHost(options), getSourceFile: name => name === 'Panel.jsx' ? file : undefined,
  });
  return sdkProblems(file, program.getTypeChecker());
}

it('flags the MAG7 history argument even while a neighboring declaration is malformed', () => {
  const source = [
    'function Panel({ eagle }) {',
    '  const HISTORY_LIMIT = ;',
    '  const historyOptions = { period: "D", limit: HISTORY_LIMIT, fields: ["openTime","close"] };',
    '  function readHistory(ticker) {',
    '    const history = eagle.history(ticker, "1D");',
    '    return history;',
    '  }',
    '  return <div>{readHistory("MSFT").length}</div>',
    '}',
  ].join('\n');
  const problems = check(source);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].line, 5);
  assert.equal(problems[0].column, 43);
  assert.equal(problems[0].endColumn, 47);
  assert.match(problems[0].message, /eagle\.history.*period/);
  assert.deepEqual(check(source.replace('= ;', '= 280;').replace('"1D"', 'historyOptions')), []);
});

it('accepts all public SDK examples, canonical IDs, aliases, and custom daily SMAs', () => {
  const examples = [...functions, ...widgets].map(entry => '(' + entry.example + ');').join('\n');
  assert.deepEqual(check(examples), []);
  assert.deepEqual(check([
    'eagle.get("AAPL", ["LAB-3","PCT_D","MA9","SMA750","change"]);',
    'eagle.quotes(["AAPL","MSFT"], { fields: ["symbol","price","sma9"], limit: 2 });',
    'eagle.history("AAPL",{period:"1h",limit:5000,fields:["openTime","volume"]});',
    'eagle.security("", "10m", "close");',
  ].join('\n')), []);
});

it('reports independent method, arity, period, option and Registry issues with their own positions', () => {
  const issues = check([
    'eagle.typo("SPY");',
    'eagle.chart.missing("SPY");',
    'eagle.get("AAPL");',
    'eagle.get("AAPL",["price","notAField"]);',
    'eagle.quotes(["AAPL"], {fields:["price","wrong"],timeframe:"D",limit:800});',
    'eagle.history("SPY",{period:"50Z",fields:["price","volume","volume"]});',
    'ta.sma(0);',
    'ui.missing(99);',
  ].join('\n'));
  assert.deepEqual(issues.map(p => p.line).sort(), [1,2,3,4,5,5,5,6,6,6,7,8]);
  assert.ok(issues.every(p => p.severity === 'error'));
});

it('uses the Panel binding, respecting aliases, shadowing and dynamic arguments', () => {
  const issues = check([
    'function Panel({eagle: sdk}) {',
    '  const options = { period:"D", limit:-1 };',
    '  sdk.history(ticker,options);',
    '  const copy = sdk;',
    '  copy.get("SPY", "invalidField");',
    '  const { get: read } = copy;',
    '  read("SPY");',
    '  const eagle = { get() {} }; eagle.get();',
    '  function other(sdk,ui,ta) {sdk.history("ABC",5);ui.foo();ta.wrong()}',
    '  const bypass = name => sdk[name](input);',
    '  sdk.get(symbol, key); sdk.quotes(tickers, opts); sdk.history(...args);',
    '  sdk.scan({...query, order: direction});',
    '}',
  ].join('\n'));
  assert.deepEqual(issues.map(p => p.line), [2,5,7]);
  assert.equal(check('const Panel = props => props.eagle.get(1);')[0]?.code, 'sdk.arity');
});

it('warns about the real combined history budget and duplicate reads in one execution scope', () => {
  const source = Array.from({length: 25}, (_,i) =>
    'const bars' + i + '=eagle.history("SYM' + i + '",{period:"D",limit:5000});').join('\n');
  const issues = check(source);
  assert.deepEqual(issues.map(p => [p.line,p.severity]), [[25,'warning']]);
  const duplicate = check([
    'const a = eagle.get("SPY","price");',
    'const b = eagle.get("SPY","price");',
    'function other(){ return eagle.get("SPY","price"); }',
  ].join('\n'));
  assert.deepEqual(duplicate.map(p => [p.line,p.severity]), [[2,'info']]);
});

it('does not validate stale initializers or assume dynamic fields and overrides', () => {
  assert.deepEqual(check([
    'function Panel({eagle, state}) {',
    '  const history = {limit:0}; const copy=history; copy.limit = 42;',
    '  const fields = ["invalid"]; fields[0] = state.field;',
    '  const opts = {period:"never",...state.overrides};',
    '  eagle.history("AAPL",history);',
    '  eagle.history("MSFT",opts);',
    '  eagle.get("AMD", fields);',
    '  eagle.get("AMD", dynamicField);',
    '  const fake = { eagle: { get() {} } }; fake.eagle.get();',
    '}',
  ].join('\n')), []);
});

it('defers mutable options passed to helpers, preserving primitive, field and SDK alias diagnostics', () => {
  const issues = check([
    'function Panel({eagle: sdk}) {',
    '  function fill(a) { a.push("close") }',
    '  const fields = []; fill(fields); sdk.history("SPY", {fields});',
    '  const opts = { limit: 0 }; function configure(c) { c.limit = 30 }',
    '  const copy = opts; configure(copy); sdk.history("AAPL", opts);',
    '  const list = []; const wrapped = {list}; helper(wrapped); sdk.history("META", {fields: list});',
    '  const nested = {fields: []}; fill(nested.fields); sdk.history("TSLA", nested);',
    '  const n = 0; helper(n); sdk.history("SPY", {limit:n});',
    '  const invalid = []; sdk.history("SPY", {fields: invalid});',
    '  helper(sdk); sdk.unknown();',
    '}',
  ].join('\n'));
  assert.deepEqual(issues.map(p => [p.line, p.code]), [[8,'sdk.argument'], [9,'sdk.argument'], [10,'sdk.method']]);
});

it('follows indirect writes through reassigned, nested and destructured aliases', () => {
  const issues = check([
    'const a = []; let alias = a; alias.push("close"); eagle.history("A", {fields:a});',
    'const b = []; const obj = {b}; obj.b.push("close"); eagle.history("B", {fields:b});',
    'const c = []; let list; list = c; fill(list); eagle.history("C", {fields:c});',
    'const d = []; const {data} = {data:d}; data.push("close"); eagle.history("D", {fields:d});',
    'const cfg = {limit:0}; console.log(cfg.limit); eagle.history("E", cfg);',
    'const bad = []; console.log(bad.length); eagle.history("F", {fields:bad});',
  ].join('\n'));
  assert.deepEqual(issues.map(p => [p.line, p.code]), [[5,'sdk.argument'], [6,'sdk.argument']]);
});

it('recognizes bracket writes and fields or options passed by array iteration', () => {
  const issues = check([
    'const fields = []; fields["push"]("close"); eagle.history("SPY", {fields});',
    'const more = []; [more].forEach(a => a.push("close")); eagle.history("AAPL", {fields: more});',
    'const opts = {limit:0}; const list = [opts]; list["map"](configure); eagle.history("NVDA", opts);',
    'const invalid = []; invalid.map(format); eagle.history("MSFT", {fields: invalid});',
    'const cols = []; for (const f of [cols]) f.push("close"); eagle.history("SPY", {fields: cols});',
  ].join('\n'));
  assert.deepEqual(issues.map(p => [p.line, p.code]), [[4,'sdk.argument']]);
});

it('supports events without payload and optional SDK calls while checking known contracts', () => {
  const issues = check([
    'eagle.events.emit("refresh");',
    'eagle.events.emit("pick", {symbol: "AAPL"});',
    'eagle.historyV2?.("AAPL")?.length ?? eagle.history("AAPL").length;',
    'eagle.events.emit();',
    'eagle.events.emit("pick", {}, 3);',
    'eagle.historyV2("AAPL");',
    'eagle.get?.("AAPL");',
  ].join('\n'));
  assert.deepEqual(issues.map(p => [p.line, p.code]), [
    [4,'sdk.arity'], [5,'sdk.arity'], [6,'sdk.method'], [7,'sdk.arity'],
  ]);
});

it('flags the SDK call limit and duplicate literal history options without charging alternate branches', () => {
  const request = 'eagle.history("AMD", {period:"D",limit:30});';
  const issues = check([request, request, 'if (ok) { ' + request + ' } else { ' + request + '}'].join('\n'));
  assert.deepEqual(issues.map(p => [p.line,p.severity]), [[2,'info']]);
  const many = Array.from({length:257}, (_,i) => 'eagle.get("A' + i + '","price");');
  assert.deepEqual(check(many.join('\n')).map(p => [p.line,p.code]), [[257,'sdk.budget']]);
});

it('estimates direct map requests for static ticker lists only and deduplicates symbol/interval pairs', () => {
  const symbols = Array.from({length: 25}, (_,i) => 'SYM' + i);
  const statement = 'tickers.map(t => eagle.history(t, {period:"D",limit:5000}));';
  const analyze = (list: string[]) => check('const tickers=' + JSON.stringify(list) + ';\n' + statement);
  assert.deepEqual(analyze(symbols).map(p => [p.line,p.severity]), [[2,'warning']]);
  assert.deepEqual(analyze([...symbols.slice(0,24),symbols[0]]), []);
  assert.deepEqual(check(statement), []);
  assert.deepEqual(check('const s=["MSFT","META"];s.map(t=>eagle.get("AAPL","price"))').map(p => p.code), ['sdk.reuse']);
});
