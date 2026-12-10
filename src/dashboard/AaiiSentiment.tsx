import { useMemo } from 'react';
import { calendarUTC } from './calendarDates.ts';
import { AAII_READINGS, AAII_SLICES, aaiiValue, aaiiWeekChange } from './aaiiSentiment.ts';
import type { AaiiSurvey } from './aaiiSentiment.ts';
import { previewAaiiSurveys } from './aaiiSentimentPreview.ts';

const percent = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const surveyDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const reportDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const SURVEYS = 4;
const AXIS = [0, 25, 50, 75, 100];
const SLICE_NAME = { bullish: 'Bullish', neutral: 'Neutral', bearish: 'Bearish' } as const;

/** A fatia só ganha o número por dentro quando há espaço para ele caber. */
const WIDE_ENOUGH = 14;

export function AaiiSentiment({ series }: {
  /** Sem fonte real ainda: a caixa cai na série de demonstração. */
  series?: AaiiSurvey[];
}) {
  const surveys = useMemo(() => series ?? previewAaiiSurveys(), [series]);
  if (!surveys.length) return <p className="aaii-empty" role="status">No AAII surveys available.</p>;

  const latest = surveys[surveys.length - 1];
  const recent = surveys.slice(-SURVEYS).reverse();
  return <section className="aaii" aria-label="AAII weekly sentiment survey">
    <dl className="aaii-readings">
      {AAII_READINGS.map(({ key, name, unit }) => {
        const value = aaiiValue(latest, key);
        const change = aaiiWeekChange(surveys, key);
        return <div key={key} data-reading={key}>
          <dt>{name}</dt>
          <dd data-tone={key === 'bearish' ? 'down' : value > 0 ? 'up' : 'down'}>{percent.format(value)}{unit}</dd>
          <small>1W {change === undefined ? '—' : signed.format(change) + ' pp'}</small>
        </div>;
      })}
    </dl>
    <div className="aaii-legend" aria-hidden="true">
      {AAII_SLICES.map(slice => <span key={slice} data-slice={slice}>{SLICE_NAME[slice]}</span>)}
    </div>
    <div className="aaii-surveys">
      {recent.map(survey => <div key={survey.date} className="aaii-survey">
        <time dateTime={survey.date}>{surveyDate.format(calendarUTC(survey.date))}</time>
        <div className="aaii-bar" role="img"
          aria-label={AAII_SLICES.map(slice => `${SLICE_NAME[slice]} ${percent.format(survey[slice])}%`).join(', ')}>
          {AAII_SLICES.map(slice => <span key={slice} data-slice={slice} style={{ width: survey[slice] + '%' }}>
            {survey[slice] >= WIDE_ENOUGH && Math.round(survey[slice])}
          </span>)}
        </div>
      </div>)}
      <div className="aaii-axis" aria-hidden="true">
        {AXIS.map(tick => <span key={tick} style={{ left: tick + '%' }}>{tick}%</span>)}
      </div>
    </div>
    <p className="aaii-source">Survey {reportDate.format(calendarUTC(latest.date))} · weekly</p>
  </section>;
}
