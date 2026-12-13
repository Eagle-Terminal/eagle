import assert from 'node:assert/strict';
import { it } from 'node:test';
import { classifyStage, stageRows, stageShare } from './stageAnalysis.ts';
import type { StageMember } from './stageAnalysis.ts';

function history(start: number, end: number) {
  return Array.from({ length: 52 }, (_, index) => {
    const date = new Date(Date.UTC(2025, 0, 3 + index * 7)).toISOString().slice(0, 10);
    const close = index === 51 ? 100 : start + (end - start) * index / 50;
    return { date, close, high: close + 1, low: close - 1, volume: 100_000 };
  });
}

it('classifies the four Weinstein stages with the Lab averages and requires enough weekly history', () => {
  assert.equal(classifyStage(history(105, 76)), 1);
  assert.equal(classifyStage(history(64, 95)), 2);
  assert.equal(classifyStage(history(101, 131)), 3);
  assert.equal(classifyStage(history(136, 107)), 4);
  assert.equal(classifyStage(history(64, 95).slice(-42)), undefined);
});

it('calculates the stage percentage against the entire classification', () => {
  const members: StageMember[] = Array.from({ length: 14 }, (_, index) => ({
    symbol: 'TEST' + index, stage: index < 10 ? 2 : index < 12 ? 4 : undefined,
  }));
  const companies = Object.fromEntries(members.map(({ symbol }) => [symbol, { industry: 'Test Industry' }]));
  const [row] = stageRows(members, companies, 'industry');
  assert.deepEqual(row.counts, { 1: 0, 2: 10, 3: 0, 4: 2 });
  assert.equal(Math.round(stageShare(row, 2) * 100), 71);
  assert.equal(Math.round(stageShare(row, 4) * 100), 14);
});
