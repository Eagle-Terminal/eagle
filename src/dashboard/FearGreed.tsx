import { useMemo } from 'react';
import { calendarUTC } from './calendarDates.ts';
import { FEAR_GREED_BACK, FEAR_GREED_ZONE, FEAR_GREED_ZONES, fearGreedBack, fearGreedZoneOf } from './fearGreed.ts';
import type { FearGreedDay } from './fearGreed.ts';
import { previewFearGreed } from './fearGreedPreview.ts';

const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const axisLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const SPARK_DAYS = 252;
const TICKS = [100, 75, 50, 25, 0];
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

export function FearGreed({ series }: {
  /** Sem fonte real ainda: a caixa cai na série de demonstração. */
  series?: FearGreedDay[];
}) {
  const days = useMemo(() => series ?? previewFearGreed(), [series]);
  const history = useMemo(() => {
    const window = days.slice(-SPARK_DAYS);
    const step = window.length > 1 ? plotWidth / (window.length - 1) : plotWidth;
    const line = window.map((day, index) => `${(index * step).toFixed(1)},${plotY(day.score).toFixed(1)}`).join(' ');
    /* As marcas embaixo caem na virada de trimestre; as de semestre, janeiro e julho,
       vêm mais fortes. */
    const ticks = window.flatMap((day, index) => {
      if (!index) return [];
      const month = calendarUTC(day.date).getUTCMonth();
      if (month === calendarUTC(window[index - 1].date).getUTCMonth() || month % 3) return [];
      return [{ index, date: day.date, half: month % 6 === 0 }];
    });
    return { window, step, line, ticks };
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
          {/* As mesmas faixas da régua, ao fundo: a linha se lê contra o medo e a ganância. */}
          {SEGMENTS.map(band => <rect key={band.zone} data-zone={band.zone} x={0} width={plotWidth}
            y={plotY(band.from + band.width - 1)} height={plotHeight * band.width / SCALE} />)}
          {TICKS.map(tick => <line key={tick} x1={0} x2={plotWidth} y1={plotY(tick)} y2={plotY(tick)} />)}
          {history.ticks.map(tick => <line key={tick.date} data-half={tick.half || undefined}
            x1={tick.index * history.step} x2={tick.index * history.step} y1={0} y2={plotHeight} />)}
          <polyline points={history.line} />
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
