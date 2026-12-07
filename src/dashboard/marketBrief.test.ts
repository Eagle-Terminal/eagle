import assert from 'node:assert/strict';
import test from 'node:test';
import { validMarketBrief } from './marketBrief.ts';
import { PREVIEW_MARKET_BRIEF } from './marketBriefPreview.ts';

test('accepts a source briefing and the isolated demo snapshot', () => {
  assert.equal(validMarketBrief(PREVIEW_MARKET_BRIEF), true);
  assert.equal(validMarketBrief({
    sentiment: 'Neutral', updatedAt: 1763120700000, summary: ['Briefing available.'], headlines: [],
  }), true);
});

test('rejects invalid update timestamps, unsupported sentiments, and malformed content', () => {
  const valid = PREVIEW_MARKET_BRIEF;
  assert.equal(validMarketBrief({ ...valid, updatedAt: Infinity }), false);
  assert.equal(validMarketBrief({ ...valid, updatedAt: 9e15 }), false);
  assert.equal(validMarketBrief({ ...valid, sentiment: 'Mixed' }), false);
  assert.equal(validMarketBrief({ ...valid, summary: ['   '] }), false);
  assert.equal(validMarketBrief({ ...valid, headlines: [{ text: 'Headline only' }] }), false);
  assert.equal(validMarketBrief({ ...valid, headlines: [null] }), false);
});
