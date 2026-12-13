import assert from 'node:assert/strict';
import test from 'node:test';
import { validMarketBrief } from './marketBrief.ts';

const briefing = {
  sentiment: 'Neutral', updatedAt: 1763120700000, summary: ['Briefing available.'], headlines: [],
} as const;

test('accepts a source briefing and rejects malformed content', () => {
  assert.equal(validMarketBrief(briefing), true);
  assert.equal(validMarketBrief({ ...briefing, updatedAt: Infinity }), false);
  assert.equal(validMarketBrief({ ...briefing, updatedAt: 9e15 }), false);
  assert.equal(validMarketBrief({ ...briefing, sentiment: 'Mixed' }), false);
  assert.equal(validMarketBrief({ ...briefing, summary: ['   '] }), false);
  assert.equal(validMarketBrief({ ...briefing, headlines: [{ text: 'Headline only' }] }), false);
  assert.equal(validMarketBrief({ ...briefing, headlines: [null] }), false);
});
