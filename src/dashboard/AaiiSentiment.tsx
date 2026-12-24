import { useId, useMemo } from 'react';
import { calendarUTC, validCalendarDate } from './calendarDates.ts';
import { historyPilot } from '../chart/historyPilot.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { feedState, useDelivery } from '../monitor/delivery.ts';
import {
  AAII_AVERAGE, AAII_SLICES, AAII_SMOOTH, aaiiAgainstAverage, aaiiSmoothed, aaiiSpread, aaiiStats, aaiiWeekChange,
} from './aaiiSentiment.ts';
import type { AaiiSurvey } from './aaiiSentiment.ts';

const decimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const reportDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const axisLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const SLICE_NAME = { bullish: 'Bullish', neutral: 'Neutral', bearish: 'Bearish' } as const;
const HISTORY_WEEKS = 104;
const plotWidth = 1000;
const plotHeight = 110;
/** A fatia só ganha o número por dentro quando há espaço para ele caber. */
const WIDE_ENOUGH = 12;

const EXTREME = {
  optimism: 'Unusual optimism',
  pessimism: 'Unusual pessimism',
} as const;

function validSurveys(value: unknown): value is { series: AaiiSurvey[]; snapshot?: boolean } {
  return !!value && typeof value === 'object' && 'series' in value && Array.isArray(value.series)
    && value.series.every(row => row && validCalendarDate(row.date) &&
      [row.bullish, row.neutral, row.bearish].every(number => typeof number === 'number' && number >= 0 && number <= 100));
}

export function AaiiSentiment({ series }: {
  series?: AaiiSurvey[];
}) {
  const clip = useId();
  const feed = usePanelFeed(historyPilot && !series ? '/api/research?feed=aaii' : undefined, validSurveys, 3_600_000);
  // The snapshot shipped with Eagle is old data, even when the route does not say so.
  useDelivery('aaii', 'aaii-sentiment', feed.denied ? undefined :
    feedState(feed.data?.snapshot && feed.status === 'ready' ? 'stale' : feed.status, !!feed.data?.series.length), feed.data);
  const surveys = useMemo(() => series ?? feed.data?.series ?? [], [series, feed.data]);
  const chart = useMemo(() => {
    const window = surveys.slice(-HISTORY_WEEKS);
    const spread = aaiiSpread(window);
    const smoothed = aaiiSmoothed(aaiiSpread(surveys));
    const smooth = smoothed.slice(-window.length);
    /* A escala é simétrica em volta do zero: o lado otimista e o pessimista têm de valer
       a mesma altura, senão a linha mente sobre de que lado ela está mais longe. */
    const reach = Math.max(10, ...spread.map(Math.abs)) * 1.12;
    const step = window.length > 1 ? plotWidth / (window.length - 1) : plotWidth;
    const y = (value: number) => plotHeight * (1 - (value + reach) / (reach * 2));
    const point = (value: number, index: number) => `${(index * step).toFixed(1)},${y(value).toFixed(1)}`;
    const line = spread.map(point).join(' ');
    const average = smooth.map((value, index) => value === undefined ? '' :
      (smooth[index - 1] === undefined ? 'M' : 'L') + point(value, index)).join(' ');
    /* As marcas embaixo caem na virada de trimestre; as de semestre vêm mais fortes. */
    const ticks = window.flatMap((survey, index) => {
      if (!index) return [];
      const month = calendarUTC(survey.date).getUTCMonth();
      if (month === calendarUTC(window[index - 1].date).getUTCMonth() || month % 3) return [];
      return [{ index, date: survey.date, half: month % 6 === 0 }];
    });
    const scale = [reach, reach / 2, 0, -reach / 2, -reach].map(value => ({ value, y: y(value) }));
    return { window, spread, step, line, average, ticks, scale, y, zero: y(0), last: smoothed[smoothed.length - 1] };
  }, [surveys]);
  const stats = useMemo(() => aaiiStats(surveys), [surveys]);
  if (!surveys.length) return <p className="aaii-empty" role="status">
    {feed.status === 'loading' ? 'Loading AAII surveys.' : 'No AAII surveys available.'}
    {feed.status === 'failed' && <> <button type="button" onClick={feed.retry}>Retry</button></>}
  </p>;

  const latest = surveys[surveys.length - 1];
  const spread = latest.bullish - latest.bearish;
  const change = aaiiWeekChange(surveys, 'spread');
  const tone = spread > 0 ? 'up' : spread < 0 ? 'down' : undefined;
  const area = `0,${chart.zero} ${chart.line} ${(chart.window.length - 1) * chart.step},${chart.zero}`;
  return <section className="aaii" aria-label="AAII weekly sentiment survey">
    {feed.data?.snapshot && <small className="panel-price-source">AAII · Last verified survey {reportDate.format(calendarUTC(latest.date))}</small>}
    <div className="aaii-head">
      <div className="aaii-reading">
        <strong data-tone={tone}>{signed.format(spread)}</strong>
        <div>
          <span>Bull − Bear</span>
          <small>
            1W {change === undefined ? '—' : signed.format(change) + ' pp'}
            {' · '}{AAII_SMOOTH}W avg {chart.last === undefined ? '—' : signed.format(chart.last)}
          </small>
        </div>
      </div>
      {stats && <div className="aaii-extreme" data-extreme={stats.extreme}>
        <strong>{stats.extreme ? EXTREME[stats.extreme] : 'Normal range'}</strong>
        <small>{Math.round(stats.percentile)}th percentile · {signed.format(stats.zScore)}σ over 3 years</small>
      </div>}
    </div>

    <div className="aaii-history">
      <div className="aaii-plot">
        <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} preserveAspectRatio="none"
          role="img" aria-label={`Bull minus bear spread across ${chart.window.length} weekly reports`}>
          <defs>
            <clipPath id={`${clip}-up`}><rect x={0} y={0} width={plotWidth} height={chart.zero} /></clipPath>
            <clipPath id={`${clip}-down`}><rect x={0} y={chart.zero} width={plotWidth} height={plotHeight - chart.zero} /></clipPath>
          </defs>
          {stats && <rect className="aaii-band" x={0} width={plotWidth}
            y={chart.y(stats.average + stats.deviation)}
            height={Math.abs(chart.y(stats.average - stats.deviation) - chart.y(stats.average + stats.deviation))} />}
          {chart.scale.map(tick => <line key={tick.value} data-zero={!tick.value || undefined}
            x1={0} x2={plotWidth} y1={tick.y} y2={tick.y} />)}
          {chart.ticks.map(tick => <line key={tick.date} data-half={tick.half || undefined}
            x1={tick.index * chart.step} x2={tick.index * chart.step} y1={0} y2={plotHeight} />)}
          <polygon data-tone="up" points={area} clipPath={`url(#${clip}-up)`} />
          <polygon data-tone="down" points={area} clipPath={`url(#${clip}-down)`} />
          <polyline className="aaii-line" points={chart.line} />
          <path className="aaii-average" d={chart.average} />
        </svg>
        <span className="aaii-dot" data-tone={tone} aria-hidden="true"
          style={{ top: chart.y(spread) / plotHeight * 100 + '%' }} />
      </div>
      <div className="aaii-axis-y" aria-hidden="true">
        {chart.scale.map(tick => <span key={tick.value} style={{ top: tick.y / plotHeight * 100 + '%' }}>
          {Math.round(tick.value)}
        </span>)}
      </div>
    </div>
    <div className="aaii-axis-x" aria-hidden="true">
      {chart.ticks.map(tick => <span key={tick.date} data-half={tick.half || undefined}
        style={{ left: tick.index * chart.step / plotWidth * 100 + '%' }}>
        {axisLabel.format(calendarUTC(tick.date))}
      </span>)}
    </div>

    <div className="aaii-bar" role="img"
      aria-label={AAII_SLICES.map(slice => `${SLICE_NAME[slice]} ${decimal.format(latest[slice])}%`).join(', ')}>
      {AAII_SLICES.map(slice => <span key={slice} data-slice={slice} style={{ width: latest[slice] + '%' }}>
        {latest[slice] >= WIDE_ENOUGH && Math.round(latest[slice])}
      </span>)}
    </div>
    <dl className="aaii-slices">
      {AAII_SLICES.map(slice => <div key={slice} data-slice={slice}>
        <dt>{SLICE_NAME[slice]}</dt>
        <dd>{decimal.format(latest[slice])}%</dd>
        <small title={`Historical average ${decimal.format(AAII_AVERAGE[slice])}%`}>
          {signed.format(aaiiAgainstAverage(latest, slice))} vs avg
        </small>
      </div>)}
    </dl>
    <p className="aaii-source">Survey {reportDate.format(calendarUTC(latest.date))} · weekly · average since 1987</p>
  </section>;
}
