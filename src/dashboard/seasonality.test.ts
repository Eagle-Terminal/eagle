import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALL_MONTHS, INTRA_MONTH_WINDOW, SEASONALITY_ROW, intraMonthValues, monthlyAverages, seasonalityChanges, seasonalityModelLabel, seasonalityPlot, seasonalityShape, validSeasonality, weekdayAverages } from './seasonality.ts';
import type { SeasonalityCloses } from './seasonality.ts';
import { previewSeasonalityCloses } from './seasonalityPreview.ts';

const DEMO = previewSeasonalityCloses('SPY');

/** Dois anos civis fechados, com janeiro subindo 10% e fevereiro caindo 10%. */
function twoYears(): SeasonalityCloses {
  const closes: SeasonalityCloses = {};
  let close = 100;
  for (const year of [2024, 2025]) {
    closes[`${year - 1}-12-31`] = close;
    for (const [month, factor] of [[1, 1.1], [2, .9]] as const) {
      closes[`${year}-${String(month).padStart(2, '0')}-15`] = close *= factor;
    }
    closes[`${year}-12-31`] = close;
  }
  return closes;
}

describe('sazonalidade', () => {
  it('tira a média de cada mês dentro da janela de anos completos', () => {
    const months = monthlyAverages(seasonalityChanges(twoYears()), 2);
    assert.equal(months.length, 12);
    assert.ok(Math.abs(months[0] - .1) < 1e-9, `janeiro ${months[0]}`);
    assert.ok(Math.abs(months[1] + .1) < 1e-9, `fevereiro ${months[1]}`);
    assert.equal(months[5], 0);
  });

  it('só conta os dias úteis no modelo por dia da semana', () => {
    const closes: SeasonalityCloses = { '2024-12-31': 100 };
    // 2025-01-06 é segunda; sobe 1% na segunda e cai 1% na terça, semana após semana.
    let close = 100;
    for (let week = 0; week < 52; week++) {
      closes[new Date(Date.UTC(2025, 0, 6 + week * 7)).toISOString().slice(0, 10)] = close *= 1.01;
      closes[new Date(Date.UTC(2025, 0, 7 + week * 7)).toISOString().slice(0, 10)] = close *= .99;
    }
    closes['2025-12-31'] = close;
    const days = weekdayAverages(seasonalityChanges(closes), 1);
    assert.equal(days.length, 5);
    assert.ok(days[0] > 0, `segunda ${days[0]}`);
    assert.ok(days[1] < 0, `terça ${days[1]}`);
  });

  it('acumula o mês dia a dia e segura o acumulado até o último dia', () => {
    const closes: SeasonalityCloses = { '2024-12-31': 100, '2025-03-03': 101, '2025-03-04': 102, '2025-12-31': 102 };
    const curve = intraMonthValues(seasonalityChanges(closes), 3, 1, true);
    assert.equal(curve.length, 31);
    assert.ok(curve[2] > 0 && curve[3] > curve[2], `curva ${curve.slice(0, 5).join(', ')}`);
    assert.equal(curve[3], curve[30]);
  });

  it('monta cada modelo com os rótulos e as janelas certas', () => {
    const monthly = seasonalityPlot(DEMO, 'monthly-10y', 12);
    assert.equal(monthly.labels.length, 12);
    assert.deepEqual(monthly.series.map(series => series.window), [10]);
    assert.deepEqual(monthly.range, { start: 2016, end: 2025 });

    const weekday = seasonalityPlot(DEMO, 'weekday', 12);
    assert.deepEqual(weekday.labels, ['MON', 'TUE', 'WED', 'THU', 'FRI']);
    assert.deepEqual(weekday.series.map(series => series.window), [20, 10, 5]);

    const intra = seasonalityPlot(DEMO, 'intra-month', 2);
    assert.equal(intra.labels.length, 28, 'fevereiro tem 28 dias');
    assert.deepEqual(intra.series.map(series => series.window), [INTRA_MONTH_WINDOW], 'o gráfico de dias usa uma janela só');
  });

  it('o gráfico de dias acumula em linha e mostra o dia a dia em barras', () => {
    const changes = seasonalityChanges(DEMO);
    const linha = seasonalityPlot(DEMO, 'intra-month', 12, 'lines');
    const barras = seasonalityPlot(DEMO, 'intra-month', 12, 'bars');
    assert.match(linha.axis, /cumulative/);
    assert.match(barras.axis, /daily/);
    assert.deepEqual(linha.series[0].values, intraMonthValues(changes, 12, INTRA_MONTH_WINDOW, true));
    assert.deepEqual(barras.series[0].values, intraMonthValues(changes, 12, INTRA_MONTH_WINDOW));
    assert.ok(barras.series[0].values.some(value => value < 0), 'em barras cada dia tem o seu próprio sinal');
  });

  it('o desenho escolhido vale para os cinco gráficos', () => {
    const mensal = seasonalityPlot(DEMO, 'monthly-10y', 1);
    const semana = seasonalityPlot(DEMO, 'weekday', 1);
    assert.equal(seasonalityShape(mensal), 'bars');
    assert.equal(seasonalityShape(semana), 'grouped');
    assert.equal(seasonalityShape(mensal, 'lines'), 'lines');
    assert.equal(seasonalityShape(semana, 'lines'), 'lines');
  });

  it('com todos os meses, o gráfico cobre 31 dias e junta cada mês de cada ano', () => {
    const todos = seasonalityPlot(DEMO, 'intra-month', ALL_MONTHS);
    assert.equal(todos.labels.length, 31);
    assert.notDeepEqual(todos.series[0].values, seasonalityPlot(DEMO, 'intra-month', 2).series[0].values);
    assert.equal(seasonalityModelLabel('intra-month', ALL_MONTHS), 'Days in all months');
  });

  it('a série de demonstração é sempre a mesma para o mesmo ticker e muda entre tickers', () => {
    assert.deepEqual(previewSeasonalityCloses('SPY'), DEMO);
    assert.notDeepEqual(previewSeasonalityCloses('QQQ'), DEMO);
  });

  it('recusa estado salvo fora do formato', () => {
    assert.deepEqual([...SEASONALITY_ROW], ['intra-month', 'weekday', 'monthly-5y', 'monthly-10y', 'monthly-20y']);
    assert.ok(validSeasonality({ month: 1 }));
    assert.ok(validSeasonality({ ticker: 'CL=F', month: ALL_MONTHS, style: 'lines' }));
    assert.ok(!validSeasonality({ month: 13 }));
    assert.ok(!validSeasonality({ ticker: 'tolowercase', month: 1 }));
    assert.ok(!validSeasonality({ month: 1, style: 'dots' as 'lines' }));
  });
});
