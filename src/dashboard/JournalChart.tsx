import { useState } from 'react';
import type { JournalPoint } from './journalLibrary.ts';
import { journalDateLabel } from './journalLibrary.ts';

export type ChartMark = JournalPoint & { label: string; tone?: 'up' | 'down' };
const width = 720;
const height = 220;

export function JournalChart({ points, marks = [], label, zero = false, empty = 'No price history available.' }: {
  points: readonly JournalPoint[]; marks?: readonly ChartMark[]; label: string; zero?: boolean; empty?: string;
}) {
  const [pointIndex, setPointIndex] = useState<number>();
  if (!points.length && !marks.length) return <p className="journal-empty">{empty}</p>;
  const items = [...points, ...marks].sort((a, b) => a.date.localeCompare(b.date));
  const days = items.map(point => Date.parse(point.date));
  const from = days[0], span = days[days.length - 1] - from;
  const values = items.flatMap(point => 'candle' in point && point.candle
    ? [point.candle.high, point.candle.low, point.value] : [point.value]);
  if (zero) values.push(0);
  const low = Math.min(...values), high = Math.max(...values);
  const padding = (high - low) * .06 || Math.abs(high) * .02 || 1;
  const x = (date: string) => span ? 12 + (Date.parse(date) - from) / span * (width - 72) : width / 2;
  const y = (value: number) => 12 + (high + padding - value) / (high - low + padding * 2) * (height - 44);
  const coordinates = points.map(point => `${x(point.date)},${y(point.value)}`);
  if (zero && points.length) coordinates.unshift(`12,${y(0)}`, `${x(points[0].date)},${y(0)}`);
  const line = coordinates.join(' ');
  const candles = !zero && points.length > 1 && points.every(point => point.candle);
  const candleWidth = Math.max(1.1, Math.min(7, 400 / Math.max(points.length, 1)));
  const ticks = Array.from({ length: 4 }, (_, index) => low + (high - low) / 3 * index).filter((value, index, list) => index === 0 || value !== list[index - 1]);
  const markerStyle = (date: string, value: number) => ({
    left: x(date) / width * 100 + '%', top: y(value) / height * 100 + '%',
  });
  const focused = pointIndex === undefined ? undefined : points[pointIndex];
  return <div className="journal-chart" tabIndex={points.length ? 0 : undefined} aria-label={label}
    onPointerMove={event => {
      if (!points.length) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (!bounds.width) return;
      const cursor = (event.clientX - bounds.left) * width / bounds.width;
      const nearest = points.reduce((best, point, index) =>
        Math.abs(x(point.date) - cursor) < Math.abs(x(points[best].date) - cursor) ? index : best, 0);
      setPointIndex(nearest);
    }}
    onPointerLeave={() => setPointIndex(undefined)} onBlur={() => setPointIndex(undefined)}
    onKeyDown={event => {
      if (!points.length || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      setPointIndex(index => Math.max(0, Math.min(points.length - 1, (index ?? (direction > 0 ? -1 : points.length)) + direction)));
    }}>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {ticks.map(value => <line key={value} x1={12} y1={y(value)} x2={width - 60} y2={y(value)} />)}
      {zero && <line className="journal-chart-zero" x1={12} x2={width - 60} y1={y(0)} y2={y(0)} />}
      {candles ? points.map(point => {
        const candle = point.candle!;
        const center = x(point.date);
        const tone = point.value >= candle.open ? 'up' : 'down';
        return <g className="journal-candle" data-tone={tone} key={point.date}>
          <line x1={center} x2={center} y1={y(candle.high)} y2={y(candle.low)} />
          <rect x={center - candleWidth / 2} width={candleWidth} y={Math.min(y(candle.open), y(point.value))}
            height={Math.max(1.2, Math.abs(y(candle.open) - y(point.value)))} />
        </g>;
      }) : coordinates.length > 1 && <polyline points={line} />}
      {points.length === 1 && <line className="journal-chart-mark" x1={x(points[0].date)} x2={x(points[0].date)} y1={y(points[0].value)} y2={y(points[0].value) + .1} />}
      {focused && <line className="journal-chart-crosshair" x1={x(focused.date)} x2={x(focused.date)} y1={12} y2={height - 24} />}
      {marks.map((mark, index) => <line key={index} className="journal-chart-mark" data-tone={mark.tone}
        x1={x(mark.date)} x2={x(mark.date)} y1={y(mark.value)} y2={y(mark.value) + .2} />)}
    </svg>
    {focused && <span className="journal-chart-readout">
      <time dateTime={focused.date}>{journalDateLabel(focused.date)}</time>
      {focused.candle && <> · O {axisValue.format(focused.candle.open)} · H {axisValue.format(focused.candle.high)} · L {axisValue.format(focused.candle.low)} · C</>} {axisValue.format(focused.value)}
    </span>}
    {ticks.map(value => <span className="journal-chart-axis" key={value} aria-hidden="true"
      style={{ top: y(value) / height * 100 + '%' }}>{axisValue.format(value)}</span>)}
    {marks.map((mark, index) => <span key={index} className="journal-chart-label" data-lower={index % 2 !== 0}
      data-tone={mark.tone} style={markerStyle(mark.date, mark.value)}>{mark.label}</span>)}
    <span className="journal-chart-start">{journalDateLabel(items[0].date)}</span>
    {span > 0 && <span className="journal-chart-end">{journalDateLabel(items[items.length - 1].date)}</span>}
  </div>;
}

const axisValue = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
