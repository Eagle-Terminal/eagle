import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  WORLD_BAND, WORLD_MARKETS, WORLD_RANGES, defaultWorldMap, marketCountryOf, validWorldMap,
  worldLeaders, worldSpread, worldTone,
} from './worldMarkets.ts';
import { WORLD_SHAPES, worldShapeOf } from './worldShapes.ts';

test('toda praça da lista tem onde ser pintada no mapa', () => {
  for (const country of WORLD_MARKETS) {
    const shape = worldShapeOf(country.id);
    assert.ok(shape || country.at,
      `${country.name} não tem contorno nem ponto: ficaria de fora do mapa`);
    assert.ok(country.indexes.length > 0, `${country.name} precisa de ao menos um índice`);
  }
});

test('nenhum país aparece duas vezes na lista', () => {
  const ids = new Set(WORLD_MARKETS.map(country => country.id));
  assert.equal(ids.size, WORLD_MARKETS.length);
  const codes = new Set(WORLD_MARKETS.map(country => country.code));
  assert.equal(codes.size, WORLD_MARKETS.length);
});

test('o contorno cobre o mundo e fica dentro das coordenadas que existem', () => {
  assert.ok(WORLD_SHAPES.length > 150);
  for (const shape of WORLD_SHAPES) {
    for (const ring of shape.rings) {
      assert.ok(ring.length >= 8 && ring.length % 2 === 0, `${shape.name} tem anel quebrado`);
      for (let at = 0; at < ring.length; at += 2) {
        assert.ok(ring[at] >= -180.1 && ring[at] <= 180.1, `${shape.name} fora da longitude`);
        assert.ok(ring[at + 1] >= -90.1 && ring[at + 1] <= 90.1, `${shape.name} fora da latitude`);
      }
    }
  }
});

test('a cor satura na banda da janela e respeita o lado', () => {
  assert.equal(worldTone(0, '1D'), 0);
  assert.equal(worldTone(WORLD_BAND['1D'], '1D'), 1);
  assert.equal(worldTone(-WORLD_BAND['1D'] * 3, '1D'), -1, 'passou da banda, continua cheio');
  assert.ok(worldTone(1, '1D') > 0.6, 'metade da banda já tem cor para valer');
  /* A mesma alta pinta forte no dia e quase nada no ano. */
  assert.ok(worldTone(2, '1D') > worldTone(2, 'YTD'));
});

test('o placar separa quem sobe, quem cai e quem ficou parado', () => {
  const spread = worldSpread([
    { id: 1, change: 0.4, indexes: [] },
    { id: 2, change: -0.2, indexes: [] },
    { id: 3, change: 0, indexes: [] },
    { id: 4, change: -1.1, indexes: [] },
  ]);
  assert.deepEqual(spread, { up: 1, down: 2, flat: 1 });
});

test('a lista do topo vem da maior alta para baixo', () => {
  const leaders = worldLeaders([
    { id: 1, change: 0.4, indexes: [] },
    { id: 2, change: 2.6, indexes: [] },
    { id: 3, change: -0.9, indexes: [] },
  ], 2);
  assert.deepEqual(leaders.map(quote => quote.id), [2, 1]);
});

test('o ajuste salvo só entra se for vista e janela que existem', () => {
  assert.equal(validWorldMap(defaultWorldMap), true);
  assert.equal(validWorldMap({ view: 'flat', range: 'YTD' }), true);
  assert.equal(validWorldMap({ view: 'cube', range: '1D' }), false);
  assert.equal(validWorldMap({ view: 'globe', range: '5Y' }), false);
  assert.equal(validWorldMap({ view: 'globe' }), false);
  assert.equal(validWorldMap({ view: 'globe', range: '1D', aside: false }), true, 'a coluna fechada');
  assert.equal(validWorldMap({ view: 'globe', range: '1D', aside: 'no' }), false);
  assert.equal(validWorldMap(undefined), false);
});
