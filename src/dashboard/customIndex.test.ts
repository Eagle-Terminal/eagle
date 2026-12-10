import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  INDEX_BASE, indexMovers, indexSeries, indexStats, parseSymbols, validCustomIndexes,
} from './customIndex.ts';
import type { CustomIndex, IndexCloses } from './customIndex.ts';
import { PREVIEW_INDEXES } from './customIndexPreview.ts';
import { previewCloses } from './previewPrices.ts';

const dias = (closes: number[]) => Object.fromEntries(
  closes.map((close, index) => [`2026-03-${String(index + 2).padStart(2, '0')}`, close]));

describe('índices do usuário', () => {
  it('lê os papéis colados de qualquer jeito, sem repetir', () => {
    assert.deepEqual(parseSymbols('aapl, msft\nnvda  aapl; brk.b'), ['AAPL', 'MSFT', 'NVDA', 'BRK.B']);
    assert.deepEqual(parseSymbols('  '), []);
  });

  it('todo papel entra com o mesmo peso e a cesta parte da base', () => {
    const closes: IndexCloses = { UM: dias([10, 20, 20]), DOIS: dias([100, 100, 50]) };
    const series = indexSeries(['UM', 'DOIS'], closes, 1000);
    assert.equal(series?.members, 2);
    assert.equal(series?.points[0].value, 1000, 'no dia de partida a cesta vale a base');
    assert.equal(series?.points[1].value, 1500, 'um dobrou e o outro ficou parado');
    assert.equal(series?.points[2].value, 1250, 'um dobrou e o outro caiu pela metade');
  });

  it('papel que só aparece depois fica de fora, para não dar degrau', () => {
    const closes: IndexCloses = { VELHO: dias([10, 11]), NOVO: { '2026-03-03': 50 } };
    const series = indexSeries(['VELHO', 'NOVO'], closes, 100);
    assert.equal(series?.members, 1);
    assert.equal(Math.round(series?.points[1].value ?? 0), 110);
  });

  it('a data de partida corta o que veio antes', () => {
    const closes: IndexCloses = { UM: dias([10, 20, 40]) };
    const series = indexSeries(['UM'], closes, 100, '2026-03-03');
    assert.equal(series?.start, '2026-03-03');
    assert.deepEqual(series?.points.map(point => point.value), [100, 200]);
  });

  it('sem preço nenhum não há cesta', () => {
    assert.equal(indexSeries(['NADA'], {}, 100), undefined);
    assert.equal(indexStats(undefined), undefined);
  });

  it('os números de hoje: o dia e o que rendeu desde a partida', () => {
    const closes: IndexCloses = { UM: dias([10, 11, 22]) };
    const stats = indexStats(indexSeries(['UM'], closes, 100), 100);
    assert.equal(Math.round(stats?.value ?? 0), 220);
    assert.equal(Math.round(stats?.day ?? 0), 100);
    assert.equal(Math.round(stats?.since ?? 0), 120);
  });

  it('ordena quem mais subiu e quem mais caiu', () => {
    const closes: IndexCloses = { SOBE: dias([10, 15]), CAI: dias([10, 5]) };
    const movers = indexMovers(['CAI', 'SOBE'], closes, '2026-03-02');
    assert.deepEqual(movers.map(item => item.symbol), ['SOBE', 'CAI']);
    assert.equal(movers[0].change, 50);
  });

  it('a cesta de demonstração dá uma linha inteira', () => {
    const index = PREVIEW_INDEXES[0];
    const closes = previewCloses([...index.symbols, index.benchmark as string]);
    const series = indexSeries(index.symbols, closes, index.base, index.start);
    assert.equal(series?.members, index.symbols.length);
    assert.ok((series?.points.length ?? 0) > 100, 'meio ano de pregões, pelo menos');
    assert.equal(series?.points[0].value, INDEX_BASE);
  });

  it('recusa índice estragado', () => {
    assert.ok(validCustomIndexes(PREVIEW_INDEXES));
    assert.ok(validCustomIndexes([]));
    const base = PREVIEW_INDEXES[0];
    const com = (patch: Partial<CustomIndex>) => [{ ...base, ...patch }];
    assert.ok(!validCustomIndexes(com({ name: '' })));
    assert.ok(!validCustomIndexes(com({ symbols: ['aapl'] })), 'ticker em minúscula');
    assert.ok(!validCustomIndexes(com({ symbols: ['AAPL', 'AAPL'] })), 'papel repetido');
    assert.ok(!validCustomIndexes(com({ base: 0 })));
    assert.ok(!validCustomIndexes(com({ start: '25/05/2026' })));
    assert.ok(!validCustomIndexes([base, base]), 'dois índices com o mesmo id');
  });
});
