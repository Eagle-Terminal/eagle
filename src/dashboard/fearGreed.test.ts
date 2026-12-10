import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FEAR_GREED_ZONE, fearGreedBack, fearGreedZoneOf } from './fearGreed.ts';
import type { FearGreedDay } from './fearGreed.ts';
import { previewFearGreed } from './fearGreedPreview.ts';

const DEMO = previewFearGreed();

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

  it('procura o dia mais próximo da data pedida', () => {
    const week = fearGreedBack(DEMO, 7);
    const last = new Date(DEMO[DEMO.length - 1].date + 'T00:00:00Z').getTime();
    assert.ok(week, 'dois anos de série alcançam uma semana atrás');
    const distance = Math.abs(last - new Date(week.date + 'T00:00:00Z').getTime()) / 86_400_000;
    assert.ok(Math.abs(distance - 7) <= 3, `caiu a ${distance} dias de distância`);
  });

  it('não compara com o começo do histórico quando a série não alcança', () => {
    assert.equal(fearGreedBack(previewFearGreed(30), 365), undefined);
    assert.equal(fearGreedBack([{ date: '2026-12-09', score: 50 }], 1), undefined);
  });

  it('a série de demonstração passeia pelas cinco faixas', () => {
    const zones = new Set(DEMO.map(day => fearGreedZoneOf(day.score)));
    assert.equal(zones.size, 5, `só chegou em ${[...zones].join(', ')}`);
  });
});
