import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DexBucket } from './dexFlow.ts';
import { median, rvolFromPoolVolume, rvolProfile, rvolReading, rvolSeries, rvolState, rvolStateName } from './dexRelativeVolume.ts';

const agora = new Date('2026-12-10T18:00:00Z');
const hora = (horas: number, buy: number, sell: number): DexBucket => ({
  at: new Date(agora.getTime() - horas * 3600_000).toISOString(), buy, sell,
});
/** Horas seguidas, da mais velha para a mais nova, terminando agora. */
const serie = (volumes: number[]) =>
  volumes.map((volume, step) => hora(volumes.length - 1 - step, volume / 2, volume / 2));

describe('volume relativo de DEX', () => {
  it('a mediana histórica não usa barras futuras nem a própria barra', () => {
    const rows = Array.from({ length: 61 * 24 }, (_, i) => ({
      at: new Date(Date.UTC(2026, 8, 1, i)).toISOString(), volume: i < 31 * 24 ? 10 : 30,
    }));
    const result = rvolFromPoolVolume(rows, '30D');
    assert.equal(result.length, 30);
    assert.equal(result[0].ratio, 3);
    assert.equal(result[29].ratio, 1);
    assert.equal(rvolFromPoolVolume(rows, '7D').length, 42);
    assert.equal(rvolFromPoolVolume(rows, '24H').length, 24);
  });

  it('a mediana aguenta o estouro que a média não aguenta', () => {
    assert.equal(median([10, 12, 11, 9, 400]), 11);
    assert.equal(median([10, 20]), 15);
    assert.equal(median([]), 0);
  });

  it('a régua é por pedaço do dia, contada da ponta para trás', () => {
    const dias = serie(Array.from({ length: 48 }, (_, step) => step % 24 === 5 ? 1000 : 100));
    const perfil = rvolProfile(dias, 1);
    assert.equal(perfil.length, 24, 'uma régua por hora do dia');
    assert.equal(perfil.filter(value => value === 1000).length, 1, 'a hora cheia dos dois dias cai no mesmo lugar');
    assert.equal(perfil.filter(value => value === 100).length, 23, 'o resto é hora comum');
  });

  it('em balde de um dia a régua é o dia normal do token', () => {
    const perfil = rvolProfile(serie([100, 300, 200]), 24);
    assert.deepEqual(perfil, [200]);
  });

  it('divide o balde pelo que é normal naquela hora', () => {
    const pontos = rvolSeries(serie(Array.from({ length: 72 }, (_, step) => step === 71 ? 900 : 100)), '24H', agora);
    assert.equal(pontos.length, 24);
    const ultimo = pontos[pontos.length - 1];
    assert.equal(ultimo.usual, 100, 'o estouro de agora não entra na própria régua pela mediana');
    assert.equal(ultimo.ratio, 9);
    assert.equal(pontos[0].ratio, 1, 'hora comum é uma vez o normal');
  });

  it('nomeia o estado pelo tanto de vezes', () => {
    assert.equal(rvolState(0.3), 'quiet');
    assert.equal(rvolState(1), 'normal');
    assert.equal(rvolState(1.8), 'busy');
    assert.equal(rvolState(4), 'spike');
    assert.equal(rvolStateName('spike'), 'Spike');
  });

  it('a leitura traz a ponta, a janela inteira e a hora mais cheia', () => {
    const volumes = Array.from({ length: 72 }, (_, step) => step === 60 ? 500 : 100);
    const leitura = rvolReading(rvolSeries(serie(volumes), '24H', agora));
    assert.equal(leitura?.now.ratio, 1);
    assert.equal(leitura?.peak.ratio, 5);
    assert.ok((leitura?.window ?? 0) > 1.1 && (leitura?.window ?? 0) < 1.3, 'uma hora cheia puxa pouco a janela');
    assert.equal(leitura?.volume, 2800);
    assert.equal(rvolReading([]), undefined);
  });

  it('a barra sabe de que lado o balde pendeu', () => {
    const pontos = rvolSeries([hora(2, 900, 100), hora(1, 100, 900)], '24H', agora);
    assert.deepEqual(pontos.map(item => item.net > 0), [true, false]);
  });

});
