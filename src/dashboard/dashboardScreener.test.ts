import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesScreen, validDashboardScreens } from './dashboardScreener.ts';
import type { DashboardScreen } from './dashboardScreener.ts';

const screen: DashboardScreen = {
  id: 'leaders',
  name: 'Leaders',
  match: 'all',
  filters: [{ field: 'PRICE', operator: '>=', value: 10 }, { field: 'PCT_D', operator: '<', value: 0 }],
};

test('saves valid scans while rejecting corrupt conditions and duplicate identities', () => {
  assert.equal(validDashboardScreens([screen]), true);
  assert.equal(validDashboardScreens([screen, screen]), false);
  assert.equal(validDashboardScreens([{ ...screen, filters: [{ field: 'PRICE', operator: '>=', value: Infinity }] }]), false);
});

test('scans respect boundaries, missing values and all or any matching', () => {
  assert.equal(matchesScreen(screen, field => field === 'PRICE' ? 10 : -1), true);
  assert.equal(matchesScreen(screen, field => field === 'PRICE' ? 10 : undefined), false);
  assert.equal(matchesScreen({ ...screen, match: 'any' }, field => field === 'PRICE' ? 10 : undefined), true);
  assert.equal(matchesScreen({ ...screen, match: 'any' }, () => undefined), false);
  assert.equal(matchesScreen({ ...screen, match: 'any', filters: [] }, () => undefined), true);
});
