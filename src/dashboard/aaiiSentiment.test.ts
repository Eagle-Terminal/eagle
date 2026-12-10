import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AAII_AVERAGE, aaiiAgainstAverage, aaiiValue, aaiiWeekChange } from './aaiiSentiment.ts';
import type { AaiiSurvey } from './aaiiSentiment.ts';
import { previewAaiiSurveys } from './aaiiSentimentPreview.ts';

const DEMO = previewAaiiSurveys();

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

  it('toda pesquisa da demonstração fecha em cem', () => {
    for (const survey of DEMO) {
      const total = Number((survey.bullish + survey.neutral + survey.bearish).toFixed(1));
      assert.equal(total, 100, `${survey.date} somou ${total}`);
      assert.ok(survey.neutral > 0, `${survey.date} ficou com neutro negativo`);
    }
  });

  it('a demonstração anda de quinta em quinta', () => {
    const quintas = new Set(DEMO.map(survey => new Date(survey.date + 'T00:00:00Z').getUTCDay()));
    assert.deepEqual([...quintas], [4]);
  });
});
