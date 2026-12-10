import { useMemo } from 'react';
import { calendarUTC } from './calendarDates.ts';
import { FEAR_GREED_BACK, FEAR_GREED_ZONE, FEAR_GREED_ZONES, fearGreedBack, fearGreedZoneOf } from './fearGreed.ts';
import type { FearGreedDay } from './fearGreed.ts';
import { previewFearGreed } from './fearGreedPreview.ts';

const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const SPARK_DAYS = 252;
const plotWidth = 1000;
const plotHeight = 70;

/** A régua das cinco faixas, cada uma larga como a fatia que ocupa na nota. */
const SEGMENTS = FEAR_GREED_ZONES.reduce<{ zone: string; from: number; width: number }[]>((bands, zone) => {
  const from = bands.length ? bands[bands.length - 1].from + bands[bands.length - 1].width : 0;
  return [...bands, { zone, from, width: FEAR_GREED_ZONE[zone].upTo + 1 - from }];
}, []);
const SCALE = SEGMENTS[SEGMENTS.length - 1].from + SEGMENTS[SEGMENTS.length - 1].width;

export function FearGreed({ series }: {
  /** Sem fonte real ainda: a caixa cai na série de demonstração. */
  series?: FearGreedDay[];
}) {
  const days = useMemo(() => series ?? previewFearGreed(), [series]);
  const spark = useMemo(() => {
    const window = days.slice(-SPARK_DAYS);
    const step = window.length > 1 ? plotWidth / (window.length - 1) : 0;
    return window.map((day, index) =>
      `${(index * step).toFixed(1)},${(plotHeight - day.score / 100 * plotHeight).toFixed(1)}`).join(' ');
  }, [days]);
  if (!days.length) return <p className="fear-greed-empty" role="status">No Fear &amp; Greed readings available.</p>;

  const latest = days[days.length - 1];
  const zone = fearGreedZoneOf(latest.score);
  return <section className="fear-greed" aria-label="CNN Fear &amp; Greed Index">
    <div className="fear-greed-reading">
      <strong data-zone={zone}>{latest.score}</strong>
      <div>
        <span data-zone={zone}>{FEAR_GREED_ZONE[zone].name}</span>
        <time dateTime={latest.date}>{dayLabel.format(calendarUTC(latest.date))}</time>
      </div>
    </div>
    <div className="fear-greed-band" role="img" aria-label={`${latest.score} out of 100, ${FEAR_GREED_ZONE[zone].name}`}>
      {SEGMENTS.map(band => <span key={band.zone} data-zone={band.zone} style={{ width: band.width / SCALE * 100 + '%' }} />)}
      <span className="fear-greed-marker" style={{ left: latest.score / SCALE * 100 + '%' }} />
    </div>
    <div className="fear-greed-scale" aria-hidden="true"><span>0 Extreme fear</span><span>Extreme greed 100</span></div>
    <svg className="fear-greed-spark" viewBox={`0 0 ${plotWidth} ${plotHeight}`} preserveAspectRatio="none"
      role="img" aria-label="Daily readings over the past year">
      <rect x={0} y={plotHeight * (1 - 56 / 100)} width={plotWidth} height={plotHeight * 11 / 100} />
      <polyline points={spark} />
    </svg>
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
