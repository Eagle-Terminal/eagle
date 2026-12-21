import assert from 'node:assert/strict';
import { it } from 'node:test';
import { builderPinePlan } from '../chart/builderPinePlan.ts';
import { compileWatchFormula } from '../dashboard/watchFormula.ts';
import { analyzeStudy } from './analyzeStudies.ts';
import { isError } from './diagnostics.ts';

const indicator = (body: string) => '//@version=6\nindicator("Test")\n' + body;

it('recovers Pine statements without losing valid references or changing the execution parser', () => {
  const script = indicator('a =\nb =\nplot(a + b + missing)\nplot(unknownFn(close))');
  const issues = analyzeStudy(script, 'Indicator');
  assert.deepEqual(issues.map(p => [p.line, p.column]), [[3, undefined], [4, undefined], [5, 14], [6, 6]]);
  assert.match(issues[0].message, /incompleta/);
  assert.match(issues[2].message, /missing/);
  assert.match(issues[3].message, /unknownFn/);
  assert.throws(() => builderPinePlan(script), /Linha 3/);
  const typo = analyzeStudy(indicator('plto(close)\nx = 2'), 'Indicator');
  assert.equal(typo.length, 1);
  assert.match(typo[0].message, /plto/);
});

it('locates multiple Pine names on a continued line, ignoring strings and comments', () => {
  const source = indicator('plot(\n  // missing\n  close + other + missing, "other")\nplot(close))');
  const issues = analyzeStudy(source, 'Indicator');
  assert.deepEqual(issues.map(p => [p.line, p.column, p.endColumn]), [
    [5, 11, 16], [5, 19, 26], [6, undefined, undefined],
  ]);
  assert.match(issues[2].message, /Fechamento/);
});

it('recovers the arguments of one-letter Pine calls without shifting later diagnostics', () => {
  const script = indicator('x = a(foo)\nplot(y)');
  const issues = analyzeStudy(script, 'Indicator');
  assert.deepEqual(issues.map(p => [p.line, p.column, p.endColumn]), [[3, 5, 6], [3, 7, 10], [4, 6, 7]]);
  assert.match(issues[0].message, /“a”/);
  assert.match(issues[1].message, /“foo”/);
  assert.throws(() => builderPinePlan(script), /Função desconhecida “a”/);
  assert.deepEqual(analyzeStudy(script.padEnd(100_000), 'Indicator'), issues);

  const nested = indicator('plot(a(b(foo), bar) + c(baz) +\n  d(last))');
  const found = analyzeStudy(nested, 'Indicator');
  const lines = nested.split('\n');
  assert.deepEqual(found.map(p => lines[p.line! - 1].slice(p.column! - 1, p.endColumn! - 1)),
    ['a', 'b', 'foo', 'bar', 'c', 'baz', 'd', 'last']);
});

it('reports repeated declarations and independent errors after unmatched brackets', () => {
  const issues = analyzeStudy(indicator('x = close\nx = 5\nplot(x))\nplot(ta.bad(unknown, 12))'), 'Indicator');
  assert.deepEqual(issues.map(p => p.line), [4, 5, 6, 6]);
  assert.match(issues[0].message, /repetido/);
  assert.match(issues[2].message, /ta\.bad/);
  assert.match(issues[3].message, /unknown/);
});

it('preserves metric offsets and does not introduce secondary errors while masking lexical failures', () => {
  const formula = '  return PRICE @ 2 +\n  VOLUME # 3;';
  assert.deepEqual(analyzeStudy(formula, 'Metric').map(p => [p.line, p.column]), [[1, 16], [2, 10]]);
  assert.deepEqual(analyzeStudy('PRICE + * 2 + VOLUME + / 4', 'Metric').map(p => p.column), [9, 24]);
  assert.deepEqual(analyzeStudy('PRICE 2 + VOLUME 3', 'Metric').map(p => p.column), [7, 18]);
  assert.equal(compileWatchFormula(formula), undefined);
});

it('reports a single non-blocking notice when a recovery budget runs out', () => {
  const many = indicator('missing\n'.repeat(30));
  for (const [source, type, count] of [
    ['@'.repeat(100), 'Metric', 12],
    [many, 'Indicator', 12],
    [many.padEnd(99_268), 'Indicator', 5],
  ] as const) {
    const issues = analyzeStudy(source, type);
    assert.equal(issues.length, count + 1);
    assert.equal(issues.filter(isError).length, count);
    assert.equal(issues.at(-1)?.severity, 'info');
    assert.equal(issues.at(-1)?.code, 'analysis.limit');
    assert.equal(issues.at(-1)?.line, undefined);
  }
  assert.equal(analyzeStudy('@'.repeat(11), 'Metric').length, 11);
});

it('leaves valid indicators and custom dashboard fields alone and rejects oversized scripts', () => {
  assert.deepEqual(analyzeStudy(indicator('x = ta.sma(close, 20)\nplot(x, "missing")'), 'Indicator'), []);
  assert.deepEqual(analyzeStudy('return MY_METRIC + PRICE;', 'Metric'), []);
  assert.match(analyzeStudy('x'.repeat(241), 'Metric')[0].message, /240/);
  assert.match(analyzeStudy('x'.repeat(100_001), 'Indicator')[0].message, /100,000/);
});
