import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dexWindowBuckets } from './dexFlow.ts';
import { previewDexFlow } from './dexFlowPreview.ts';
import {
  WHALE_TIERS, defaultWhale, validWhale, validWhaleBuckets, whaleTierOf, whaleTotals, whaleWindowBuckets,
} from './whaleFlow.ts';
import type { WhaleBucket } from './whaleFlow.ts';
import { previewWhaleFlow } from './whaleFlowPreview.ts';

const agora = new Date('2026-12-10T18:00:00Z');
const hora = (horas: number, buy: number, sell: number, trades = 1): WhaleBucket => ({
  at: new Date(agora.getTime() - horas * 3600_000).toISOString(), buy, sell, trades,
});

describe('fluxo de baleia', () => {
  it('soma o dinheiro grande e conta os negócios', () => {
    const totals = whaleTotals([hora(2, 600, 200, 2), hora(1, 100, 300, 2)]);
    assert.equal(totals.buy, 700);
    assert.equal(totals.sell, 500);
    assert.equal(totals.net, 200);
    assert.equal(totals.trades, 4);
    assert.equal(totals.print, 300, 'o negócio médio é o giro dividido pelos negócios');
  });

  it('diz quanto do giro de todo mundo foi dinheiro grande', () => {
    const totals = whaleTotals([hora(1, 300, 100, 1)], [{ at: hora(1, 0, 0).at, buy: 800, sell: 200 }]);
    assert.equal(totals.share, 40);
    assert.equal(whaleTotals([hora(1, 10, 10)]).share, 0, 'sem o giro de todo mundo não inventa proporção');
  });

  it('aponta o balde em que a baleia mais mexeu, para qualquer lado', () => {
    const saida = hora(5, 50, 950, 3);
    assert.equal(whaleTotals([hora(2, 300, 100), saida, hora(1, 120, 90)]).heaviest, saida);
    assert.equal(whaleTotals([]).heaviest, undefined);
  });

  it('ao juntar baldes os negócios somam junto', () => {
    const horas = Array.from({ length: 24 }, (_, step) => hora(step, 100, 50, 2));
    const semana = whaleWindowBuckets(horas, '7D', agora);
    assert.equal(semana.length, 6, '24 horas em baldes de quatro');
    assert.ok(semana.every(item => item.trades === 8), 'quatro horas de dois negócios cada');
    assert.equal(whaleTotals(semana).trades, 48);
  });

  it('o corte muda o tamanho do negócio e o tanto que passa', () => {
    const cem = previewWhaleFlow('WETH', '100K', agora);
    const milhao = previewWhaleFlow('WETH', '1M', agora);
    const giroCem = whaleTotals(cem);
    const giroMilhao = whaleTotals(milhao);
    assert.ok(giroCem.buy + giroCem.sell > giroMilhao.buy + giroMilhao.sell, 'corte alto deixa menos passar');
    assert.ok(giroMilhao.print > giroCem.print * 2, 'e o negócio que passa é bem maior');
    assert.ok(giroCem.trades > giroMilhao.trades);
  });

  it('a baleia é uma fatia do fluxo total, não um número solto', () => {
    const janela = whaleWindowBuckets(previewWhaleFlow('SOL', '100K', agora), '7D', agora);
    const todos = dexWindowBuckets(previewDexFlow('SOL', agora), '7D', agora);
    const totals = whaleTotals(janela, todos);
    assert.ok(totals.share > 20 && totals.share < 70, `proporção em ${totals.share}`);
    assert.ok(janela.every((item, step) => item.buy + item.sell <= todos[step].buy + todos[step].sell + 1),
      'nenhum balde da baleia passa do giro daquele balde');
    assert.deepEqual(previewWhaleFlow('SOL', '100K', agora), previewWhaleFlow('SOL', '100K', agora));
  });

  it('recusa ajuste e fluxo estragados', () => {
    assert.ok(validWhale(defaultWhale));
    assert.ok(!validWhale({ token: 'WETH', window: '7D', tier: '50K' }), 'corte que não existe');
    assert.ok(!validWhale({ token: 'weth', window: '7D', tier: '1M' }));
    assert.equal(whaleTierOf('nada'), WHALE_TIERS[0]);
    assert.ok(validWhaleBuckets([hora(1, 10, 10, 1)]));
    assert.ok(!validWhaleBuckets([{ at: agora.toISOString(), buy: 1, sell: 1, trades: 1.5 }]), 'meio negócio não existe');
    assert.ok(!validWhaleBuckets([{ at: agora.toISOString(), buy: 1, sell: 1 }]), 'balde sem contagem');
  });
});
