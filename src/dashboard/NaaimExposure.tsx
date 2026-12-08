import { useMemo, useState } from 'react';
import { calendarUTC, nearestReportIndex } from './calendarDates.ts';
import { naaimReading, naaimScale } from './naaimExposure.ts';
import type { NaaimReport } from './naaimExposure.ts';

const percent = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reportDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const axisDate = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const chartWidth = 1000;
const chartHeight = 240;
const exposureText = (value: number | undefined) => value === undefined ? '—' : percent.format(value) + '%';

function ExposureHistory({ reports, preview }: { reports: NaaimReport[]; preview: boolean }) {
  const [point, setPoint] = useState<number>();
  const series = useMemo(() => {
    const dates = reports.map(report => calendarUTC(report.date).getTime());
    const first = dates[0];
    const duration = dates[dates.length - 1] - first;
    const { min, max, ticks } = naaimScale(reports);
    const x = (date: number) => duration ? (date - first) / duration * chartWidth : chartWidth / 2;
    const y = (value: number) => 4 + (chartHeight - 8) * (max - value) / (max - min);
    return { dates, first, duration, ticks, x, y };
  }, [reports]);
  const last = reports.length - 1;
  const index = Math.min(point ?? last, last);
  const reading = naaimReading(reports, index);
  const change = reading.change;
  const axisCount = Math.min(5, reports.length);
  const axisIndices = Array.from({ length: axisCount }, (_, index) =>
    axisCount === 1 ? 0 : Math.round(last * index / (axisCount - 1)));
  const line = reports.map((report, index) => series.x(series.dates[index]) + ',' + series.y(report.exposure)).join(' ');
  const inspectionX = series.x(series.dates[index]);
  const inspectionY = series.y(reading.exposure);

  return <section className="naaim-exposure" aria-label="Weekly NAAIM Exposure Index">
    <div className="naaim-exposure-meta">
      <strong>Weekly survey</strong>
      {preview && <span>Demo data</span>}
      <time dateTime={reading.date}>As of {reportDate.format(calendarUTC(reading.date))}</time>
    </div>
    <dl className="naaim-exposure-summary">
      <div className="naaim-exposure-current"><dt>Average exposure</dt><dd>{exposureText(reading.exposure)}</dd></div>
      <div><dt>Weekly change</dt><dd data-tone={change === undefined || change === 0 ? undefined : change > 0 ? 'up' : 'down'}>
        {change === undefined ? '—' : signed.format(change) + ' pp'}
      </dd></div>
      <div><dt>Prior 6M low</dt><dd>{exposureText(reading.low)}</dd></div>
      <div><dt>Prior 6M high</dt><dd>{exposureText(reading.high)}</dd></div>
    </dl>
    <div className="naaim-exposure-history">
      <div className="naaim-exposure-axis-y" aria-hidden="true">
        {series.ticks.map(value => <span key={value} style={{ top: series.y(value) / chartHeight * 100 + '%' }}>{value}%</span>)}
      </div>
      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Weekly exposure. Use the left and right arrow keys to inspect report dates."
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (!bounds.width) return;
          const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
          setPoint(nearestReportIndex(series.dates, series.first + fraction * series.duration));
        }}
        onPointerLeave={() => setPoint(undefined)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : index + (event.key === 'ArrowLeft' ? -1 : 1);
          setPoint(Math.min(last, Math.max(0, next)));
        }}>
        {series.ticks.map(value => <line key={value} data-reference={value === 100} x1={0} x2={chartWidth}
          y1={series.y(value)} y2={series.y(value)} />)}
        {axisIndices.map(dateIndex => {
          const x = series.x(series.dates[dateIndex]);
          return <line key={dateIndex} x1={x} x2={x} y1={0} y2={chartHeight} />;
        })}
        {reports.length > 1 && <polyline points={line} />}
        {point !== undefined && <line className="naaim-exposure-crosshair" x1={inspectionX} x2={inspectionX} y1={0} y2={chartHeight} />}
        <circle cx={inspectionX} cy={inspectionY} r={3.5} />
      </svg>
      <div className="naaim-exposure-axis-x" aria-hidden="true">
        {axisIndices.map(dateIndex => <span key={dateIndex} data-edge={dateIndex === 0 || dateIndex === last}
          style={{ left: series.x(series.dates[dateIndex]) / chartWidth * 100 + '%' }}>
          {axisDate.format(series.dates[dateIndex])}
        </span>)}
      </div>
    </div>
  </section>;
}

export function NaaimExposure({ reports, preview }: { reports: NaaimReport[]; preview: boolean }) {
  if (!reports.length) return <p className="naaim-exposure-empty" role="status">No NAAIM exposure reports available.</p>;
  return <ExposureHistory reports={reports} preview={preview} />;
}
