import type { JournalPoint } from './journalLibrary.ts';
import { journalDateLabel } from './journalLibrary.ts';

type ChartMark = JournalPoint & { label: string; tone?: 'up' | 'down' };
const width = 720;
const height = 220;

export function JournalChart({ points, marks = [], label, zero = false, empty = 'No price history available.' }: {
  points: readonly JournalPoint[]; marks?: readonly ChartMark[]; label: string; zero?: boolean; empty?: string;
}) {
  if (!points.length && !marks.length) return <p className="journal-empty">{empty}</p>;
  const items = [...points, ...marks].sort((a, b) => a.date.localeCompare(b.date));
  const days = items.map(point => Date.parse(point.date));
  const from = days[0], span = days[days.length - 1] - from;
  const values = items.map(point => point.value);
  if (zero) values.push(0);
  const low = Math.min(...values), high = Math.max(...values);
  const padding = (high - low) * .06 || Math.abs(high) * .02 || 1;
  const x = (date: string) => span ? 12 + (Date.parse(date) - from) / span * (width - 72) : width / 2;
  const y = (value: number) => 12 + (high + padding - value) / (high - low + padding * 2) * (height - 44);
  const coordinates = points.map(point => `${x(point.date)},${y(point.value)}`);
  if (zero && points.length) coordinates.unshift(`12,${y(0)}`, `${x(points[0].date)},${y(0)}`);
  const line = coordinates.join(' ');
  const ticks = Array.from({ length: 4 }, (_, index) => low + (high - low) / 3 * index).filter((value, index, list) => index === 0 || value !== list[index - 1]);
  const markerStyle = (date: string, value: number) => ({
    left: x(date) / width * 100 + '%', top: y(value) / height * 100 + '%',
  });
  return <div className="journal-chart">
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {ticks.map(value => <line key={value} x1={12} y1={y(value)} x2={width - 60} y2={y(value)} />)}
      {zero && <line className="journal-chart-zero" x1={12} x2={width - 60} y1={y(0)} y2={y(0)} />}
      {coordinates.length > 1 && <polyline points={line} />}
      {points.length === 1 && <line className="journal-chart-mark" x1={x(points[0].date)} x2={x(points[0].date)} y1={y(points[0].value)} y2={y(points[0].value) + .1} />}
      {marks.map((mark, index) => <line key={index} className="journal-chart-mark" data-tone={mark.tone}
        x1={x(mark.date)} x2={x(mark.date)} y1={y(mark.value)} y2={y(mark.value) + .2} />)}
    </svg>
    {ticks.map(value => <span className="journal-chart-axis" key={value} aria-hidden="true"
      style={{ top: y(value) / height * 100 + '%' }}>{axisValue.format(value)}</span>)}
    {marks.map((mark, index) => <span key={index} className="journal-chart-label" data-lower={index % 2 !== 0}
      data-tone={mark.tone} style={markerStyle(mark.date, mark.value)}>{mark.label}</span>)}
    <span className="journal-chart-start">{journalDateLabel(items[0].date)}</span>
    {span > 0 && <span className="journal-chart-end">{journalDateLabel(items[items.length - 1].date)}</span>}
  </div>;
}

const axisValue = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
