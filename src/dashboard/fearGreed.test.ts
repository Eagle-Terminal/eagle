import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FEAR_GREED_ZONE, fearGreedBack, fearGreedZoneOf } from './fearGreed.ts';
import type { FearGreedDay } from './fearGreed.ts';


describe('fear & greed', () => {
  it('põe cada nota na faixa da CNN, inclusive nas bordas', () => {
    assert.equal(fearGreedZoneOf(0), 'extreme-fear');
    assert.equal(fearGreedZoneOf(24), 'extreme-fear');
    assert.equal(fearGreedZoneOf(25), 'fear');
    assert.equal(fearGreedZoneOf(44), 'fear');
    assert.equal(fearGreedZoneOf(45), 'neutral');
    assert.equal(fearGreedZoneOf(55), 'neutral');
    assert.equal(fearGreedZoneOf(56), 'greed');
    assert.equal(fearGreedZoneOf(75), 'greed');
    assert.equal(fearGreedZoneOf(76), 'extreme-greed');
    assert.equal(fearGreedZoneOf(100), 'extreme-greed');
  });

  it('as faixas cobrem a escala inteira sem buraco nem sobreposição', () => {
    const names = Object.values(FEAR_GREED_ZONE).map(zone => zone.upTo);
    assert.deepEqual(names, [...names].sort((first, second) => first - second));
    assert.equal(names[names.length - 1], 100);
  });

  it('o fechamento anterior é o dia de trás, não o mais próximo', () => {
    const series: FearGreedDay[] = [
      { date: '2026-12-07', score: 10 },
      { date: '2026-12-08', score: 20 },
      { date: '2026-12-09', score: 30 },
    ];
    assert.deepEqual(fearGreedBack(series, 1), series[1]);
  });

});
