import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rowWindow } from './useRowWindow.ts';

const height = ({ rows, after }: ReturnType<typeof rowWindow>) => rows.length + rows.reduce((sum, row) => sum + row.skipped, 0) + after;

test('mounts the visible rows and accounts for every other one as empty space', () => {
  for (const scrollTop of [-50, 0, 137, 24_990, 49_600, 90_000]) {
    const result = rowWindow(2000, scrollTop, 400, 25);
    assert.equal(height(result), 2000);
    assert.ok(result.rows.length <= 60);
    const first = Math.min(1999, Math.max(0, Math.floor(scrollTop / 25)));
    for (let index = first; index < Math.min(2000, first + 16); index++) assert.ok(result.rows.some(row => row.index === index));
  }
});

test('keeps the dragged and focused rows mounted in order, ignoring rows that left the list', () => {
  const result = rowWindow(2000, 25_000, 400, 25, [3, -1, 1990, 5000, 1000]);
  assert.equal(height(result), 2000);
  const indexes = result.rows.map(row => row.index);
  assert.deepEqual([indexes[0], indexes.at(-1)], [3, 1990]);
  assert.deepEqual(indexes, [...new Set(indexes)].sort((a, b) => a - b));
});

test('a list that got shorter than the scroll position still mounts its end', () => {
  const result = rowWindow(120, 40_000, 400, 25);
  assert.equal(height(result), 120);
  assert.ok(result.rows.some(row => row.index === 119));
});
