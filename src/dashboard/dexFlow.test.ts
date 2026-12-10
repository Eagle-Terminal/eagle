import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEX_TOKENS, DEX_WINDOWS, defaultDexFlow, dexTotals, dexWindowBuckets, dexWindowOf, validDexBuckets, validDexFlow,
} from './dexFlow.ts';
import type { DexBucket } from './dexFlow.ts';
import { previewDexFlow } from './dexFlowPreview.ts';

const agora = new Date('2026-12-10T18:00:00Z');
const hora = (horas: number, buy: number, sell: number): DexBucket => ({
  at: new Date(agora.getTime() - horas * 3600_000).toISOString(), buy, sell,
});

describe('fluxo de DEX', () => {
  it('soma o que entrou comprando e o que saiu vendendo', () => {
    const totals = dexTotals([hora(2, 300, 100), hora(1, 100, 300)]);
    assert.equal(totals.buy, 400);
    assert.equal(totals.sell, 400);
    assert.equal(totals.net, 0);
    assert.equal(totals.share, 50);
  });

  it('a parte comprada é o que manda no sinal', () => {
    const totals = dexTotals([hora(1, 750, 250)]);
    assert.equal(totals.net, 500);
    assert.equal(totals.share, 75);
    assert.deepEqual(dexTotals([]).share, 50, 'sem fluxo nenhum, meio a meio');
  });

  it('aponta o balde de maior líquido, para qualquer lado', () => {
    const forte = hora(5, 100, 900);
    assert.equal(dexTotals([hora(2, 300, 100), forte, hora(1, 120, 90)]).heaviest, forte);
  });

  it('a janela corta pelas horas e junta no balde dela', () => {
    const horas = Array.from({ length: 48 }, (_, step) => hora(step, 100, 50));
    const dia = dexWindowBuckets(horas, '24H', agora);
    assert.equal(dia.length, 24, '24H vem hora a hora');
    assert.equal(dexTotals(dia).buy, 2400);
    const semana = dexWindowBuckets(horas, '7D', agora);
    assert.equal(semana.length, 12, '48 horas em baldes de quatro');
    assert.equal(dexTotals(semana).buy, 4800, 'juntar não pode perder volume');
    assert.ok(semana.every(item => item.buy === 400 && item.sell === 200));
    assert.deepEqual(dexWindowBuckets([], '7D', agora), []);
  });

  it('a lista sai do mais velho para o mais novo', () => {
    const fora = [hora(1, 10, 10), hora(30, 20, 20), hora(10, 30, 30)];
    const ordem = dexWindowBuckets(fora, '24H', agora).map(item => item.at);
    assert.deepEqual(ordem, [...ordem].sort(), 'em ordem de hora');
    assert.equal(ordem.length, 2, 'o de 30 horas atrás fica fora da janela de 24H');
  });

  it('o fluxo de demonstração dá 30 dias de hora em hora, sempre igual', () => {
    const fluxo = previewDexFlow('WETH', agora);
    assert.equal(fluxo.length, 24 * 30);
    assert.ok(validDexBuckets(fluxo), 'passa pela validação do fluxo de verdade');
    assert.deepEqual(previewDexFlow('WETH', agora), fluxo, 'o mesmo token na mesma hora dá o mesmo fluxo');
    assert.notDeepEqual(previewDexFlow('PEPE', agora)[0], fluxo[0], 'cada token tem o seu giro');
    const dia = dexTotals(dexWindowBuckets(fluxo, '24H', agora));
    const token = DEX_TOKENS[0];
    assert.ok(dia.buy + dia.sell > token.daily * 0.4 && dia.buy + dia.sell < token.daily * 2,
      'o giro do dia fica na ordem de grandeza do token');
    assert.ok(dia.share > 30 && dia.share < 70, 'nenhum lado come tudo');
  });

  it('recusa ajuste e fluxo estragados', () => {
    assert.ok(validDexFlow(defaultDexFlow));
    assert.ok(!validDexFlow({ token: 'weth', window: '7D' }), 'token em minúscula');
    assert.ok(!validDexFlow({ token: 'WETH', window: '2Y' }), 'janela que não existe');
    assert.equal(dexWindowOf('2Y'), DEX_WINDOWS[0], 'janela desconhecida cai na primeira');
    assert.ok(!validDexBuckets([{ at: 'ontem', buy: 1, sell: 1 }]));
    assert.ok(!validDexBuckets([{ at: agora.toISOString(), buy: -1, sell: 1 }]), 'volume negativo não existe');
  });
});
