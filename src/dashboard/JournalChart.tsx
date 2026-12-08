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
  const line = points.map(point => `${x(point.date)},${y(point.value)}`).join(' ');
  const ticks = Array.from({ length: 4 }, (_, index) => low + (high - low) / 3 * index).filter((value, index, list) => index === 0 || value !== list[index - 1]);
  return <div className="journal-chart">
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {ticks.map(value => <g key={value}>
        <line x1={12} y1={y(value)} x2={width - 60} y2={y(value)} />
        <text x={width - 53} y={y(value) + 3}>{axisValue.format(value)}</text>
      </g>)}
      {zero && <line className="journal-chart-zero" x1={12} x2={width - 60} y1={y(0)} y2={y(0)} />}
      {points.length > 1 && <polyline points={line} />}
      {points.length === 1 && <line className="journal-chart-mark" x1={x(points[0].date)} x2={x(points[0].date)} y1={y(points[0].value)} y2={y(points[0].value) + .1} />}
      {marks.map((mark, index) => <g key={index}>
        <line className="journal-chart-mark" data-tone={mark.tone} x1={x(mark.date)} x2={x(mark.date)} y1={y(mark.value)} y2={y(mark.value) + .2} />
        <text x={x(mark.date) + 5} y={y(mark.value) + (index % 2 ? 14 : -6)}>{mark.label}</text>
      </g>)}
      <text x={12} y={height - 5}>{journalDateLabel(items[0].date)}</text>
      {span > 0 && <text x={width - 60} y={height - 5} textAnchor="end">{journalDateLabel(items[items.length - 1].date)}</text>}
    </svg>
  </div>;
}

const axisValue = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
