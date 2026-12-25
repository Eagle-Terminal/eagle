import assert from 'node:assert/strict';
import test from 'node:test';
import { breaker } from './breaker.mjs';

test('the same failure twice stops the scenario, whatever the numbers in it', () => {
  const guard = breaker();
  assert.equal(guard.failed('Failed tabs: No answer in 60 s'), undefined);
  assert.equal(guard.failed('Failed tabs: No answer in 61 s'), 'the same failure again');
});

test('a run that passes in between starts the count of equal failures again, but three failures stop anyway', () => {
  const guard = breaker();
  assert.equal(guard.failed('a'), undefined);
  guard.passed();
  assert.equal(guard.failed('a'), undefined);
  guard.passed();
  assert.equal(guard.failed('a'), 'three failures');
});

test('a run that reached its time limit is not repeated', () => assert.equal(breaker().failed('No end', true), 'the run reached its time limit'));

test('a scenario stopped before stops at the first equal failure', () => {
  const first = breaker();
  first.failed('Failed tabs: x');
  assert.equal(breaker(first.kind).failed('Failed tabs: x'), 'the same failure again');
});
