import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALL_MONTHS, INTRA_MONTH_WINDOW, SEASONALITY_ROW, intraMonthValues, monthlyAverages, seasonalityChanges, seasonalityModelLabel, seasonalityPlot, seasonalityShape, validSeasonality, weekdayAverages } from './seasonality.ts';
import type { SeasonalityCloses } from './seasonality.ts';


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

  it('recusa estado salvo fora do formato', () => {
    assert.deepEqual([...SEASONALITY_ROW], ['intra-month', 'weekday', 'monthly-5y', 'monthly-10y', 'monthly-20y']);
    assert.ok(validSeasonality({ month: 1 }));
    assert.ok(validSeasonality({ ticker: 'CL=F', month: ALL_MONTHS, style: 'lines' }));
    assert.ok(!validSeasonality({ month: 13 }));
    assert.ok(!validSeasonality({ ticker: 'tolowercase', month: 1 }));
    assert.ok(!validSeasonality({ month: 1, style: 'dots' as 'lines' }));
  });
});
