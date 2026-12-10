import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  INDEX_BASE, indexMembers, indexMovers, indexSeries, indexStats, indexWindow, parseSymbols, validCustomIndexes,
} from './customIndex.ts';
import type { CustomIndex, IndexCloses } from './customIndex.ts';
import { shiftCalendarDays } from './calendarDates.ts';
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

  it('a lista mostra papel por papel: o dia, o peso de hoje e quem ficou de fora', () => {
    const closes: IndexCloses = {
      SOBE: dias([10, 15, 30]), CAI: dias([10, 9, 5]), TARDE: { '2026-03-03': 7, '2026-03-04': 8 },
    };
    const lista = indexMembers(['CAI', 'TARDE', 'SOBE'], closes, '2026-03-02');
    assert.deepEqual(lista.map(item => item.symbol), ['SOBE', 'CAI', 'TARDE'], 'quem ficou de fora vai no fim');
    assert.deepEqual(lista.map(item => item.inside), [true, true, false]);
    assert.equal(lista[0].change, 200);
    assert.equal(lista[0].day, 100, 'o último pregão do papel');
    assert.equal(Math.round(lista[0].weight + lista[1].weight), 100, 'os pesos de dentro somam a cesta');
    assert.equal(lista[2].weight, 0);
    assert.deepEqual(indexMovers(['CAI', 'TARDE', 'SOBE'], closes, '2026-03-02').map(item => item.symbol),
      ['SOBE', 'CAI'], 'os movers são só quem entrou');
  });

  it('a cesta de demonstração dá uma linha inteira', () => {
    const index = PREVIEW_INDEXES[0];
    const closes = previewCloses([...index.symbols, index.benchmark as string]);
    const series = indexSeries(index.symbols, closes, index.base, index.start);
    assert.equal(series?.members, index.symbols.length);
    assert.ok((series?.points.length ?? 0) > 100, 'meio ano de pregões, pelo menos');
    assert.equal(series?.points[0].value, INDEX_BASE);
  });

  it('corta a janela do gráfico sem mexer na cesta', () => {
    const points = Array.from({ length: 400 }, (_, day) => ({
      date: shiftCalendarDays('2025-11-10', day), value: INDEX_BASE + day,
    }));
    const last = points[points.length - 1].date;
    assert.equal(indexWindow(points, 'ALL').length, points.length);
    assert.equal(indexWindow(points, '1M')[0].date, shiftCalendarDays(last, -31));
    assert.equal(indexWindow(points, 'YTD')[0].date, last.slice(0, 4) + '-01-01');
    assert.equal(indexWindow(points, '1M').at(-1)?.date, last, 'a janela termina no último dia');
    assert.equal(indexWindow(points, 'outra'), points, 'janela que não existe mostra tudo');
    const curta = points.slice(-2);
    assert.equal(indexWindow(curta, '1M').length, 2, 'uma cesta nova não vira um ponto só');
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
