import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEPTH_RANGES, defaultDepth, depthCurve, depthRangeOf, depthSizeOf, depthSlippage, depthTotals,
  validDepth, validDepthBook,
} from './liquidityDepth.ts';
import type { DepthBook } from './liquidityDepth.ts';
import { previewDepthBook } from './liquidityDepthPreview.ts';

const agora = new Date('2026-12-10T18:00:00Z');
const livro = (steps: { bps: number; bid: number; ask: number }[]): DepthBook =>
  ({ token: 'TEST', price: 100, at: agora.toISOString(), steps });

describe('profundidade de poça', () => {
  it('a curva soma do meio para fora e para onde mandam', () => {
    const curva = depthCurve(livro([
      { bps: 50, bid: 100, ask: 80 },
      { bps: 100, bid: 60, ask: 70 },
      { bps: 300, bid: 500, ask: 500 },
    ]), 100);
    assert.deepEqual(curva, [
      { bps: 50, bid: 100, ask: 80 },
      { bps: 100, bid: 160, ask: 150 },
    ]);
    assert.deepEqual(depthCurve(undefined, 200), []);
  });

  it('o desequilíbrio diz de que lado o livro está mais gordo', () => {
    assert.equal(depthTotals(depthCurve(livro([{ bps: 50, bid: 300, ask: 100 }]), 200)).skew, 50);
    assert.equal(depthTotals(depthCurve(livro([{ bps: 50, bid: 100, ask: 100 }]), 200)).skew, 0);
    assert.equal(depthTotals([]).skew, 0);
  });

  it('a derrapagem come faixa por faixa e para no meio da última', () => {
    const book = livro([
      { bps: 50, bid: 100, ask: 100 },
      { bps: 100, bid: 100, ask: 100 },
    ]);
    assert.equal(depthSlippage(book, 'buy', 100), 50, 'a primeira faixa aguenta sozinha');
    assert.equal(depthSlippage(book, 'buy', 150), 75, 'metade da segunda faixa é metade do caminho');
    assert.equal(depthSlippage(book, 'buy', 500), undefined, 'não tem poça para esse tamanho');
    assert.equal(depthSlippage(book, 'sell', 200), 100);
    assert.equal(depthSlippage(book, 'buy', 0), undefined);
  });

  it('comprar come o lado da venda, não o da compra', () => {
    const book = livro([{ bps: 25, bid: 1000, ask: 10 }, { bps: 500, bid: 10, ask: 1000 }]);
    const compra = depthSlippage(book, 'buy', 500) ?? 0;
    const venda = depthSlippage(book, 'sell', 500) ?? 0;
    assert.ok(compra > venda * 10, 'com o lado da venda vazio, comprar custa caro');
  });

  it('o livro de demonstração é grosso no meio e afina na beirada', () => {
    const book = previewDepthBook('WETH', agora);
    assert.ok(validDepthBook(book));
    assert.equal(book.steps.length, 200, 'de cinco em cinco pontos-base até 10%');
    const perto = depthTotals(depthCurve(book, 100));
    const longe = depthTotals(depthCurve(book, 1000));
    assert.ok(longe.bid > perto.bid, 'mais longe, mais poça somada');
    assert.ok(perto.bid + perto.ask > (longe.bid + longe.ask) * 0.25, 'mas o grosso está colado no preço');
    assert.deepEqual(previewDepthBook('WETH', agora), book);
    assert.notEqual(previewDepthBook('PEPE', agora).steps[0].bid, book.steps[0].bid);
  });

  it('ordem maior derrapa mais, no livro de demonstração', () => {
    const book = previewDepthBook('SOL', agora);
    const cem = depthSlippage(book, 'buy', 100_000) ?? 0;
    const cinco = depthSlippage(book, 'buy', 5_000_000) ?? 0;
    assert.ok(cinco > cem, `cinco milhões (${cinco}) tem de doer mais que cem mil (${cem})`);
    assert.ok(cem > 0 && cem < 100, 'e cem mil não pode mover o preço um por cento');
  });

  it('recusa ajuste e livro estragados', () => {
    assert.ok(validDepth(defaultDepth));
    assert.ok(!validDepth({ token: 'WETH', range: '3', size: '1M' }), 'alcance que não existe');
    assert.ok(!validDepth({ token: 'WETH', range: '2', size: '2M' }), 'tamanho que não existe');
    assert.equal(depthRangeOf('nada'), DEPTH_RANGES[1]);
    assert.equal(depthSizeOf('nada').id, '1M');
    assert.ok(!validDepthBook({ ...livro([]), price: 0 }), 'preço zero não é preço');
    assert.ok(!validDepthBook(livro([{ bps: 0, bid: 1, ask: 1 }])), 'faixa colada no meio não existe');
    assert.ok(!validDepthBook(livro([{ bps: 50, bid: -1, ask: 1 }])));
  });
});
