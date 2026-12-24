import { useId, useMemo } from 'react';
import { calendarUTC, validCalendarDate } from './calendarDates.ts';
import { historyPilot } from '../chart/historyPilot.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { feedState, useDelivery } from '../monitor/delivery.ts';
import {
  FEAR_GREED_BACK, FEAR_GREED_MIDDLE, FEAR_GREED_SMOOTH, FEAR_GREED_ZONE, FEAR_GREED_ZONES,
  fearGreedBack, fearGreedZoneOf,
} from './fearGreed.ts';
import type { FearGreedDay } from './fearGreed.ts';
import { movingAverage } from './seriesMath.ts';

const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const axisLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const SPARK_DAYS = 252;
const TICKS = [100, 75, 50, 25, 0];
/** A faixa neutra da CNN, que no gráfico faz o papel do normal. */
const NEUTRAL = { from: FEAR_GREED_ZONE.fear.upTo + 1, to: FEAR_GREED_ZONE.neutral.upTo };
const plotWidth = 1000;
const plotHeight = 100;

/** A régua das cinco faixas, cada uma larga como a fatia que ocupa na nota. */
const SEGMENTS = FEAR_GREED_ZONES.reduce<{ zone: string; from: number; width: number }[]>((bands, zone) => {
  const from = bands.length ? bands[bands.length - 1].from + bands[bands.length - 1].width : 0;
  return [...bands, { zone, from, width: FEAR_GREED_ZONE[zone].upTo + 1 - from }];
}, []);
const SCALE = SEGMENTS[SEGMENTS.length - 1].from + SEGMENTS[SEGMENTS.length - 1].width;

/** A nota vira altura no gráfico, de 0 embaixo a 100 em cima. */
const plotY = (score: number) => plotHeight * (1 - score / 100);

function validReadings(value: unknown): value is { source: 'Feargreedflow'; series: FearGreedDay[]; snapshot?: boolean } {
  const report = value as { source: string; series: FearGreedDay[] };
  return !!report && report.source === 'Feargreedflow' && Array.isArray(report.series) &&
    report.series.every(day => day && validCalendarDate(day.date) && Number.isFinite(day.score) && day.score >= 0 && day.score <= 100);
}

type PublishedIndex = { dates: string[]; values: number[] };
function readPublishedIndex(signal: AbortSignal) {
  return fetch('https://feargreedflow.com/api/fear-greed', {
    signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
  });
}

function validPublishedIndex(value: unknown): value is PublishedIndex {
  const index = value as PublishedIndex;
  return !!index && Array.isArray(index.dates) && Array.isArray(index.values) &&
    index.dates.length > 0 && index.dates.length === index.values.length &&
    index.dates.every(date => validCalendarDate(date)) &&
    index.values.every(score => Number.isFinite(score) && score >= 0 && score <= 100);
}

export function FearGreed({ series }: {
  series?: FearGreedDay[];
}) {
  const clip = useId();
  const feed = usePanelFeed(historyPilot && !series ? '/api/research?feed=fear-greed' : undefined, validReadings, 1_800_000);
  const fallback = !feed.denied && (feed.status === 'failed' || feed.data?.snapshot);
  const published = usePanelFeed(fallback ? readPublishedIndex : undefined, validPublishedIndex, 1_800_000);
  const newerPublished = !!published.data &&
    (published.data.dates.at(-1) ?? '') >= (feed.data?.series.at(-1)?.date ?? '');
  // One source, two paths: judge what the panel shows once the public index, when needed, has answered.
  useDelivery('fear', 'fear-greed', feed.denied || fallback && published.status === 'loading' ? undefined :
    newerPublished ? feedState(published.status, true) :
    feedState(feed.data?.snapshot && feed.status === 'ready' ? 'stale' : feed.status, !!feed.data?.series.length),
  newerPublished ? published.data : feed.data);
  const days = useMemo(() => {
    if (series) return series;
    const saved = feed.data?.series ?? [];
    if (!published.data || !newerPublished) return saved;
    const { dates, values } = published.data;
    return dates.map((date, index) => ({ date, score: values[index] }));
  }, [series, feed.data, published.data, newerPublished]);
  const history = useMemo(() => {
    const window = days.slice(-SPARK_DAYS);
    const step = window.length > 1 ? plotWidth / (window.length - 1) : plotWidth;
    const point = (score: number, index: number) => `${(index * step).toFixed(1)},${plotY(score).toFixed(1)}`;
    const line = window.map((day, index) => point(day.score, index)).join(' ');
    const smooth = movingAverage(days.map(day => day.score), FEAR_GREED_SMOOTH).slice(-window.length);
    const average = smooth.map((value, index) => value === undefined ? '' :
      (smooth[index - 1] === undefined ? 'M' : 'L') + point(value, index)).join(' ');
    /* As marcas embaixo caem na virada de trimestre; as de semestre, janeiro e julho,
       vêm mais fortes. */
    const ticks = window.flatMap((day, index) => {
      if (!index) return [];
      const month = calendarUTC(day.date).getUTCMonth();
      if (month === calendarUTC(window[index - 1].date).getUTCMonth() || month % 3) return [];
      return [{ index, date: day.date, half: month % 6 === 0 }];
    });
    return { window, step, line, average, ticks };
  }, [days]);
  if (!days.length) return <p className="fear-greed-empty" role="status">
    {feed.status === 'loading' ? 'Loading Fear & Greed…' : 'No Fear & Greed readings available.'}
    {feed.status === 'failed' && <> <button type="button" onClick={feed.retry}>Retry</button></>}
  </p>;

  const latest = days[days.length - 1];
  const zone = fearGreedZoneOf(Math.round(latest.score));
  const middle = plotY(FEAR_GREED_MIDDLE);
  const area = `0,${middle} ${history.line} ${(history.window.length - 1) * history.step},${middle}`;
  return <section className="fear-greed" aria-label="CNN Fear &amp; Greed Index">
    <div className="fear-greed-reading">
      <strong data-zone={zone}>{latest.score}</strong>
      <div>
        <span data-zone={zone}>{FEAR_GREED_ZONE[zone].name}</span>
        <time dateTime={latest.date}>{dayLabel.format(calendarUTC(latest.date))}</time>
        {(feed.data || published.data) && <small>CNN via Feargreedflow{feed.data?.snapshot && !published.data ? ' · Last verified reading' : ''}</small>}
      </div>
    </div>
    <div className="fear-greed-band" role="img" aria-label={`${latest.score} out of 100, ${FEAR_GREED_ZONE[zone].name}`}>
      <div className="fear-greed-zones">
        {SEGMENTS.map(band => <span key={band.zone} data-zone={band.zone} style={{ width: band.width / SCALE * 100 + '%' }} />)}
      </div>
      <span className="fear-greed-marker" style={{ left: latest.score / SCALE * 100 + '%' }} />
    </div>
    <div className="fear-greed-scale" aria-hidden="true"><span>0 Extreme fear</span><span>Extreme greed 100</span></div>
    <div className="fear-greed-history">
      <div className="fear-greed-plot">
        <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} preserveAspectRatio="none"
          role="img" aria-label="Daily readings over the past year">
          <defs>
            <clipPath id={`${clip}-greed`}><rect x={0} y={0} width={plotWidth} height={plotY(FEAR_GREED_MIDDLE)} /></clipPath>
            <clipPath id={`${clip}-fear`}><rect x={0} y={plotY(FEAR_GREED_MIDDLE)} width={plotWidth}
              height={plotHeight - plotY(FEAR_GREED_MIDDLE)} /></clipPath>
          </defs>
          {/* A faixa neutra ao fundo: é dela que a linha se afasta para um lado ou para o outro. */}
          <rect className="fear-greed-band-plot" x={0} width={plotWidth}
            y={plotY(NEUTRAL.to)} height={plotY(NEUTRAL.from) - plotY(NEUTRAL.to)} />
          {TICKS.map(tick => <line key={tick} data-middle={tick === FEAR_GREED_MIDDLE || undefined}
            x1={0} x2={plotWidth} y1={plotY(tick)} y2={plotY(tick)} />)}
          {history.ticks.map(tick => <line key={tick.date} data-half={tick.half || undefined}
            x1={tick.index * history.step} x2={tick.index * history.step} y1={0} y2={plotHeight} />)}
          <polygon data-side="greed" points={area} clipPath={`url(#${clip}-greed)`} />
          <polygon data-side="fear" points={area} clipPath={`url(#${clip}-fear)`} />
          <polyline className="fear-greed-line" points={history.line} />
          <path className="fear-greed-average" d={history.average} />
        </svg>
        <span className="fear-greed-dot" data-zone={zone} aria-hidden="true"
          style={{ top: plotY(latest.score) / plotHeight * 100 + '%' }} />
      </div>
      <div className="fear-greed-axis-y" aria-hidden="true">
        {TICKS.map(tick => <span key={tick} style={{ top: plotY(tick) / plotHeight * 100 + '%' }}>{tick}</span>)}
      </div>
    </div>
    <div className="fear-greed-axis-x" aria-hidden="true">
      {history.ticks.map(tick => <span key={tick.date} data-half={tick.half || undefined}
        style={{ left: tick.index * history.step / plotWidth * 100 + '%' }}>
        {axisLabel.format(calendarUTC(tick.date))}
      </span>)}
    </div>
    <dl className="fear-greed-back">
      {FEAR_GREED_BACK.map(({ label, days: back }) => {
        const past = fearGreedBack(days, back);
        const pastZone = past && fearGreedZoneOf(past.score);
        return <div key={label}>
          <dt>{label}</dt>
          <dd>{past ? past.score : '—'}{pastZone && <small data-zone={pastZone}>{FEAR_GREED_ZONE[pastZone].name}</small>}</dd>
        </div>;
      })}
    </dl>
  </section>;
}
