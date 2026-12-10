import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dexWindowBuckets } from './dexFlow.ts';
import type { DexBucket } from './dexFlow.ts';
import { previewDexFlow } from './dexFlowPreview.ts';
import { CVD_DIVERGENCE, cvdReading, cvdSeries } from './onChainCvd.ts';

const agora = new Date('2026-12-10T18:00:00Z');
const hora = (horas: number, buy: number, sell: number, price?: number): DexBucket => ({
  at: new Date(agora.getTime() - horas * 3600_000).toISOString(), buy, sell, price,
});

describe('CVD on-chain', () => {
  it('soma o líquido de balde em balde, saindo do zero', () => {
    const pontos = cvdSeries([hora(3, 300, 100), hora(2, 100, 400), hora(1, 250, 50)]);
    assert.deepEqual(pontos.map(item => item.delta), [200, -300, 200]);
    assert.deepEqual(pontos.map(item => item.cvd), [200, -100, 100]);
    assert.deepEqual(cvdSeries([]), []);
  });

  it('acha o pico e o fundo da linha', () => {
    const leitura = cvdReading(cvdSeries([hora(3, 500, 100), hora(2, 100, 900), hora(1, 300, 100)]));
    assert.equal(leitura?.peak.cvd, 400);
    assert.equal(leitura?.trough.cvd, -400);
    assert.equal(leitura?.cvd, -200, 'o valor é o da ponta, não o pico');
  });

  it('preço subindo com a linha caindo é venda na força', () => {
    const leitura = cvdReading(cvdSeries([hora(3, 100, 300, 10), hora(2, 100, 300, 10.4), hora(1, 100, 300, 10.8)]));
    assert.equal(leitura?.divergence, 'selling');
    assert.ok((leitura?.priceChange ?? 0) > 7);
    assert.equal(CVD_DIVERGENCE.selling.name, 'Selling into strength');
  });

  it('preço caindo com a linha subindo é compra na queda', () => {
    const leitura = cvdReading(cvdSeries([hora(3, 400, 100, 10), hora(2, 400, 100, 9.6), hora(1, 400, 100, 9.2)]));
    assert.equal(leitura?.divergence, 'buying');
  });

  it('os dois para o mesmo lado não é divergência', () => {
    const subindo = cvdReading(cvdSeries([hora(2, 400, 100, 10), hora(1, 400, 100, 10.5)]));
    assert.equal(subindo?.divergence, 'aligned');
    const parado = cvdReading(cvdSeries([hora(2, 100, 300, 10), hora(1, 100, 300, 10.01)]));
    assert.equal(parado?.divergence, 'aligned', 'preço de lado não acusa nada');
  });

  it('sem preço nenhum a caixa ainda lê o fluxo', () => {
    const leitura = cvdReading(cvdSeries([hora(2, 400, 100), hora(1, 100, 400)]));
    assert.equal(leitura?.priceChange, undefined);
    assert.equal(leitura?.divergence, 'aligned');
  });

  it('a janela de demonstração vira uma linha inteira, com preço', () => {
    const pontos = cvdSeries(dexWindowBuckets(previewDexFlow('WETH', agora), '7D', agora));
    assert.equal(pontos.length, 42, 'sete dias em baldes de quatro horas');
    assert.ok(pontos.every(item => item.price !== undefined), 'todo balde fecha com preço');
    const leitura = cvdReading(pontos);
    assert.ok(leitura && leitura.peak.cvd >= leitura.cvd && leitura.trough.cvd <= leitura.cvd);
    assert.ok(Math.abs(leitura?.priceChange ?? 0) < 40, 'o preço anda, mas não enlouquece');
  });
});
