import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  defaultTransfers, transferMoved, transferTotals, transferWindowBuckets, validTransferBuckets, validTransfers,
} from './largeTransfers.ts';
import type { TransferBucket } from './largeTransfers.ts';
import { previewLargeTransfers } from './largeTransfersPreview.ts';
import { previewWhaleFlow } from './whaleFlowPreview.ts';
import { whaleTotals } from './whaleFlow.ts';

const agora = new Date('2026-12-10T18:00:00Z');
const hora = (horas: number, toExchange: number, fromExchange: number, between = 0, count = 1): TransferBucket => ({
  at: new Date(agora.getTime() - horas * 3600_000).toISOString(), toExchange, fromExchange, between, count,
});

describe('transferências grandes', () => {
  it('o que andou é a soma dos três destinos', () => {
    assert.equal(transferMoved(hora(1, 300, 200, 500)), 1000);
    const totals = transferTotals([hora(2, 300, 100, 100, 2), hora(1, 100, 400, 0, 3)]);
    assert.equal(totals.moved, 1000);
    assert.equal(totals.count, 5);
    assert.equal(totals.print, 200, 'o tamanho médio é o que andou dividido pelas transferências');
  });

  it('o líquido é entrada menos saída de corretora, e para cima é oferta chegando', () => {
    assert.equal(transferTotals([hora(1, 700, 200)]).net, 500);
    assert.equal(transferTotals([hora(1, 200, 700)]).net, -500);
    assert.equal(transferTotals([]).net, 0);
    assert.equal(transferTotals([]).print, 0);
  });

  it('o balde mais pesado é o de maior desequilíbrio, para qualquer lado', () => {
    const fuga = hora(5, 20, 900);
    assert.equal(transferTotals([hora(3, 300, 100), fuga, hora(1, 400, 250)]).heaviest, fuga);
    assert.equal(transferTotals([]).heaviest, undefined);
  });

  it('ao juntar baldes os três destinos e a contagem somam junto', () => {
    const horas = Array.from({ length: 24 }, (_, step) => hora(step, 100, 50, 25, 2));
    const semana = transferWindowBuckets(horas, '7D', agora);
    assert.equal(semana.length, 6, '24 horas em baldes de quatro');
    assert.ok(semana.every(item => item.toExchange === 400 && item.fromExchange === 200
      && item.between === 100 && item.count === 8));
    assert.equal(transferTotals(semana).moved, 4200);
    assert.deepEqual(transferWindowBuckets([], '24H', agora), []);
  });

  it('a janela corta pelas horas e devolve em ordem', () => {
    const ordem = transferWindowBuckets([hora(1, 10, 10), hora(40, 10, 10), hora(9, 10, 10)], '24H', agora);
    assert.equal(ordem.length, 2, 'o de quarenta horas atrás fica fora');
    assert.deepEqual(ordem.map(item => item.at), [...ordem.map(item => item.at)].sort());
  });

  it('a demonstração move mais do que a baleia negocia, e sempre igual', () => {
    const moves = previewLargeTransfers('WETH', '100K', agora);
    const trocas = whaleTotals(previewWhaleFlow('WETH', '100K', agora));
    const totals = transferTotals(moves);
    assert.ok(validTransferBuckets(moves));
    assert.ok(totals.moved > trocas.buy + trocas.sell, 'o mesmo dinheiro anda antes e depois de negociar');
    assert.ok(totals.moved < (trocas.buy + trocas.sell) * 2.5, 'mas não vira outro mercado');
    assert.ok(totals.toExchange > 0 && totals.fromExchange > 0 && totals.between > 0, 'os três destinos existem');
    assert.deepEqual(previewLargeTransfers('WETH', '100K', agora), moves);
  });

  it('corte maior deixa passar menos transferências, e maiores', () => {
    const cem = transferTotals(previewLargeTransfers('ARB', '100K', agora));
    const milhao = transferTotals(previewLargeTransfers('ARB', '1M', agora));
    assert.ok(cem.count > milhao.count);
    assert.ok(milhao.print > cem.print * 2);
  });

  it('recusa ajuste e transferência estragados', () => {
    assert.ok(validTransfers(defaultTransfers));
    assert.ok(!validTransfers({ token: 'WETH', window: '7D', tier: '50K' }));
    assert.ok(!validTransferBuckets([{ ...hora(1, 10, 10), count: -1 }]));
    assert.ok(!validTransferBuckets([{ ...hora(1, 10, 10), between: -5 }]));
    assert.ok(!validTransferBuckets([{ at: 'ontem', toExchange: 1, fromExchange: 1, between: 1, count: 1 }]));
  });
});
