import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultIndustryRanks, industryRows, validIndustryRankHistory } from './industryRanks.ts';

const companies = {
  AAA: { sector: 'Technology', industryGroup: 'Software' },
  BBB: { sector: 'Energy', industryGroup: 'Oil and Gas' },
  CCC: { sector: 'Technology', industryGroup: 'Equipment' },
  DDD: { sector: 'Health Care' },
};
const history = {
  current: { sector: { Technology: { '1M': 20 }, Energy: { '1M': 10 } } },
  previous: { sector: { Energy: { '1M': 30 }, Technology: { '1M': 12 } } },
};

test('shows ordinal ranks, changes and member counts and keeps missing readings blank', () => {
  const [tech, energy, health] = industryRows(companies, history, defaultIndustryRanks);
  assert.deepEqual(tech.symbols, ['AAA', 'CCC']);
  assert.deepEqual(tech.cells['1M'], { rank: 1, change: 1, total: 2 });
  assert.equal(energy.cells['1M']?.change, -1);
  assert.equal(health.name, 'Health Care');
  assert.equal(health.cells['1M'], undefined);
  assert.equal(tech.cells['3M'], undefined);
});

test('sorts by improvement independently from current rank and preserves the GICS level', () => {
  const snapshots = {
    current: { sector: { Technology: { '1M': 30 }, Energy: { '1M': 22 }, 'Health Care': { '1M': 15 } } },
    previous: { sector: { Technology: { '1M': 30 }, 'Health Care': { '1M': 20 }, Energy: { '1M': 15 } } },
  };
  assert.deepEqual(industryRows(companies, snapshots, { ...defaultIndustryRanks, mode: 'change' }).map(row => row.name),
    ['Energy', 'Technology', 'Health Care']);
  assert.deepEqual(industryRows(companies, snapshots, { ...defaultIndustryRanks, level: 'industryGroup' }).map(row => row.name),
    ['Equipment', 'Oil and Gas', 'Software']);
});

test('validates provider snapshots and matches tied readings without inventing a change', () => {
  const snapshots = { current: { sector: { Technology: { '1M': 12 }, Energy: { '1M': 12 } } } };
  assert.equal(validIndustryRankHistory(snapshots), true);
  assert.equal(validIndustryRankHistory({ ...snapshots, current: { sector: { Technology: { '1M': Infinity } } } }), false);
  assert.deepEqual(industryRows(companies, snapshots, defaultIndustryRanks).slice(0, 2).map(row => row.cells['1M']?.rank), [1, 1]);
  assert.equal(industryRows(companies, snapshots, defaultIndustryRanks)[0].cells['1M']?.change, undefined);
});
