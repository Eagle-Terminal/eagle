import assert from 'node:assert/strict';
import test from 'node:test';
import { heatGroups, heatLayout, heatMapSymbols, heatMapView } from './heatMap.ts';
import { DEFAULT_MARKET } from './marketData.ts';

test('uses the selected watchlist instead of the overview when the list is configured', () => {
  const watchlist = { id: 'stocks', name: 'Stocks', folderId: null, symbols: ['AAPL', 'MSFT'] };
  const data = { ...DEFAULT_MARKET, lists: [...DEFAULT_MARKET.lists, watchlist] };
  const selected = heatMapView(data, { view: { source: 'list:stocks', color: 'PCT_WTD', size: 'PRICE' } }, true);
  assert.deepEqual(selected.view, { source: 'list:stocks', color: 'PCT_WTD', size: 'PRICE' });
  assert.deepEqual(heatMapSymbols(data, selected.source), watchlist.symbols);
});

test('groups assets and sizes each block independently of its color metric', () => {
  const groups = heatGroups(['AAA', 'BBB', 'CCC', 'AAA'], {
    AAA: { PCT_D: -5, MARKET_CAP: 40 }, BBB: { PCT_D: 2, MARKET_CAP: 10 }, CCC: { PCT_D: 0, MARKET_CAP: 20 },
  }, {
    AAA: { sector: 'Technology', industry: 'Software' }, BBB: { sector: 'Technology', industry: 'Hardware' },
  }, { color: 'PCT_D', size: 'MARKET_CAP' });
  assert.deepEqual(groups.map(sector => [sector.name, sector.weight]), [['Technology', 50], ['Unclassified', 20]]);
  assert.deepEqual(groups[0].industries.map(industry => [industry.name, industry.tiles[0].value]), [['Software', -5], ['Hardware', 2]]);
});

test('preserves proportional tile areas across wide and tall panels', () => {
  for (const [width, height] of [[300, 180], [180, 300]]) {
    const boxes = heatLayout([{ weight: 2 }, { weight: 5 }, { weight: 3 }], { x: 0, y: 0, width, height });
    for (const { item, rect } of boxes) {
      assert.ok(Math.abs(rect.width * rect.height - width * height * item.weight / 10) < 1e-8);
      assert.ok(rect.x >= 0 && rect.x + rect.width <= width + 1e-8);
      assert.ok(rect.y >= 0 && rect.y + rect.height <= height + 1e-8);
    }
  }
});

test('uses an even layout when sizing values are missing from the source', () => {
  const [sector] = heatGroups(['AAA', 'BBB'], { AAA: { PCT_D: 2 } }, undefined, { color: 'PCT_D', size: 'MARKET_CAP' });
  assert.deepEqual(sector.industries[0].tiles.map(tile => [tile.weight, tile.value]), [[1, 2], [1, undefined]]);
});

test('keeps equally weighted tiles square and out of each other’s space', () => {
  const boxes = heatLayout(Array.from({ length: 16 }, () => ({ weight: 1 })), { x: 0, y: 0, width: 200, height: 200 });
  assert.equal(boxes.length, 16);
  for (const [{ rect }, index] of boxes.map((box, index) => [box, index] as const)) {
    assert.equal(rect.width, 50);
    assert.equal(rect.height, 50);
    assert.ok(boxes.slice(index + 1).every(({ rect: other }) =>
      rect.x + rect.width <= other.x || other.x + other.width <= rect.x ||
      rect.y + rect.height <= other.y || other.y + other.height <= rect.y));
  }
});
