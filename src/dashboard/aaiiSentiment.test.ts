import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AAII_AVERAGE, AAII_SMOOTH, aaiiAgainstAverage, aaiiSmoothed, aaiiSpread, aaiiStats, aaiiValue, aaiiWeekChange,
} from './aaiiSentiment.ts';
import type { AaiiSurvey } from './aaiiSentiment.ts';


describe('pesquisa da AAII', () => {
  it('a diferença é a alta menos a queda', () => {
    const survey: AaiiSurvey = { date: '2026-12-03', bullish: 42.7, neutral: 22.6, bearish: 34.7 };
    assert.equal(aaiiValue(survey, 'bullish'), 42.7);
    assert.equal(aaiiValue(survey, 'bearish'), 34.7);
    assert.equal(Number(aaiiValue(survey, 'spread').toFixed(1)), 8);
  });

  it('a variação da semana é contra a pesquisa anterior', () => {
    const series: AaiiSurvey[] = [
      { date: '2026-11-26', bullish: 37.1, neutral: 17.5, bearish: 45.4 },
      { date: '2026-12-03', bullish: 42.7, neutral: 22.6, bearish: 34.7 },
    ];
    assert.equal(Number(aaiiWeekChange(series, 'bullish')?.toFixed(1)), 5.6);
    assert.equal(Number(aaiiWeekChange(series, 'bearish')?.toFixed(1)), -10.7);
    assert.equal(Number(aaiiWeekChange(series, 'spread')?.toFixed(1)), 16.3);
    assert.equal(aaiiWeekChange(series.slice(0, 1), 'bullish'), undefined);
  });

  it('mede a distância para a média histórica', () => {
    const survey: AaiiSurvey = { date: '2026-12-03', bullish: AAII_AVERAGE.bullish + 10, neutral: 21.5, bearish: 31 };
    assert.equal(aaiiAgainstAverage(survey, 'bullish'), 10);
    assert.equal(aaiiAgainstAverage(survey, 'bearish'), 0);
  });

  it('a média móvel só começa quando há oito semanas', () => {
    const values = Array.from({ length: 10 }, (_, index) => index + 1);
    const smooth = aaiiSmoothed(values);
    assert.deepEqual(smooth.slice(0, AAII_SMOOTH - 1), Array(AAII_SMOOTH - 1).fill(undefined));
    assert.equal(smooth[7], 4.5, 'média de 1 a 8');
    assert.equal(smooth[9], 6.5, 'média de 3 a 10');
  });

  it('marca o extremo só quando passa de um desvio', () => {
    /* Uma série que balança sozinha: a semana que fica dentro do balanço não é extremo,
       a que sai dele por várias semanas é. */
    const balanco = (week: number) => 8 * Math.sin(week / 2.5);
    const semana = (week: number, spread: number): AaiiSurvey => ({
      date: `2026-01-${String(1 + week % 28).padStart(2, '0')}`,
      bullish: 35 + spread / 2, neutral: 30, bearish: 35 - spread / 2,
    });
    const base = Array.from({ length: 60 }, (_, week) => semana(week, balanco(week)));

    const dentro = [...base, semana(60, 6)];
    assert.equal(aaiiStats(dentro)?.extreme, undefined, `z = ${aaiiStats(dentro)?.zScore}`);

    const euforia = [...base, ...Array.from({ length: 6 }, (_, week) => semana(61 + week, 34))];
    const stats = aaiiStats(euforia);
    assert.equal(stats?.extreme, 'optimism', `z = ${stats?.zScore}`);
    assert.ok(stats && stats.percentile > 80, `percentil ${stats?.percentile}`);

    const panico = [...base, ...Array.from({ length: 6 }, (_, week) => semana(61 + week, -34))];
    assert.equal(aaiiStats(panico)?.extreme, 'pessimism');
  });

});
