import assert from 'node:assert/strict';
import test from 'node:test';
import { breaker } from './breaker.mjs';

test('the same failure in two versions in a row stops the scenario, whatever the numbers in it', () => {
  const guard = breaker();
  assert.equal(guard.failed('main', 'Failed tabs: No answer in 60 s'), undefined);
  assert.equal(guard.failed('work', 'Failed tabs: No answer in 61 s'), 'stop');
});

test('a version that fails the same way twice is left out, and the ones that pass go on', () => {
  const guard = breaker();
  assert.equal(guard.failed('old', 'a'), undefined);
  guard.passed();
  assert.equal(guard.failed('old', 'a'), 'skip');
  guard.passed();
  assert.equal(guard.failed('new', 'b'), undefined);
});

test('one version alone does not repeat its failure, and gets three tries when they differ', () => {
  const guard = breaker();
  assert.equal(guard.failed('work', 'a'), undefined);
  assert.equal(guard.failed('work', 'a'), 'skip');
  const other = breaker();
  assert.deepEqual(['a', 'b', 'c'].map(text => other.failed('work', text)), [undefined, undefined, 'skip']);
});

test('a run that reached its time limit is not repeated', () => assert.equal(breaker().failed('work', 'No end', true), 'stop'));

test('a scenario stopped before stops at the first equal failure', () => {
  const first = breaker();
  first.failed('work', 'Failed tabs: x');
  assert.equal(breaker(first.kind).failed('work', 'Failed tabs: x'), 'stop');
});
