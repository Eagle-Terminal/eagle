import { useMemo, useState } from 'react';
import { calendarUTC, nearestReportIndex } from './calendarDates.ts';
import { naaimBacktest, naaimBenchmarkPoints, naaimBenchmarks, naaimContext, naaimHorizons, naaimScale } from './naaimExposure.ts';
import type { NaaimPrices, NaaimReport } from './naaimExposure.ts';

const decimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const reportDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const axisDate = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const plotWidth = 1000;
const plotHeight = 240;
const ranges = [{ label: '1Y', weeks: 52 }, { label: '3Y', weeks: 156 }, { label: '5Y', weeks: 260 }];
const emptyPrices: NaaimPrices = {};
const exposureText = (value: number | undefined) => value === undefined ? '—' : decimal.format(value);
const changeText = (value: number | undefined, unit: string) => value === undefined ? '—' : signed.format(value) + unit;
const extremeLabels = { low: 'Low exposure', high: 'High exposure' } as const;

function ExposureChart({ reports, context, prices, point, onPoint }: {
  reports: NaaimReport[];
  context: ReturnType<typeof naaimContext>[];
  prices: NaaimPrices;
  point?: number;
  onPoint: (index?: number) => void;
}) {
  const scale = useMemo(() => {
    const dates = reports.map(report => calendarUTC(report.date).getTime());
    const first = dates[0];
    const duration = dates[dates.length - 1] - first;
    const { min, max, ticks } = naaimScale(reports);
    const x = (date: number) => duration ? 4 + (date - first) / duration * (plotWidth - 8) : plotWidth / 2;
    const y = (value: number) => 8 + (plotHeight - 16) * (max - value) / (max - min);
    const benchmarks = naaimBenchmarks.flatMap(symbol => {
      const closes = naaimBenchmarkPoints(reports, prices[symbol] ?? {});
      const base = closes.find(value => value !== undefined);
      return base === undefined ? [] : [{ symbol, closes, performance: closes.map(close => close === undefined ? undefined : close / base * 100) }];
    });
    let benchmarkMin = 99;
    let benchmarkMax = 101;
    for (const { performance } of benchmarks) {
      for (const value of performance) {
        if (value === undefined) continue;
        benchmarkMin = Math.min(benchmarkMin, value);
        benchmarkMax = Math.max(benchmarkMax, value);
      }
    }
    const benchmarkY = (value: number) => 8 + (plotHeight - 16) * (benchmarkMax - value) / (benchmarkMax - benchmarkMin);
    const exposureLine = reports.map((report, index) => x(dates[index]) + ',' + y(report.exposure)).join(' ');
    return { dates, first, duration, ticks, x, y, benchmarks, benchmarkY, exposureLine };
  }, [reports, prices]);
  const last = reports.length - 1;
  const index = Math.min(point ?? last, last);
  const x = scale.x(scale.dates[index]);
  const y = scale.y(reports[index].exposure);
  const axisCount = Math.min(5, reports.length);
  const axisIndices = Array.from({ length: axisCount }, (_, index) =>
    axisCount === 1 ? 0 : Math.round(last * index / (axisCount - 1)));

  return <>
    <div className="naaim-exposure-legend">
      <span data-series="naaim">NAAIM</span>
      {scale.benchmarks.map(({ symbol }) => <span key={symbol} data-series={symbol}>{symbol}</span>)}
      {!!scale.benchmarks.length && <small>Benchmarks indexed to 100</small>}
    </div>
    <div className="naaim-exposure-history">
      <div className="naaim-exposure-axis-y" aria-hidden="true">
        {scale.ticks.map(value => <span key={value} style={{ top: scale.y(value) / plotHeight * 100 + '%' }}>{value}</span>)}
      </div>
      <div className="naaim-exposure-plot">
        <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} preserveAspectRatio="none" tabIndex={0} role="img"
          aria-label="Weekly exposure. Use the left and right arrow keys to inspect reports."
          onPointerMove={event => {
            const bounds = event.currentTarget.getBoundingClientRect();
            if (!bounds.width) return;
            const fraction = Math.max(0, Math.min(1, ((event.clientX - bounds.left) / bounds.width * plotWidth - 4) / (plotWidth - 8)));
            onPoint(nearestReportIndex(scale.dates, scale.first + fraction * scale.duration));
          }}
          onPointerLeave={() => onPoint(undefined)}
          onBlur={() => onPoint(undefined)}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : index + (event.key === 'ArrowLeft' ? -1 : 1);
            onPoint(Math.min(last, Math.max(0, next)));
          }}>
          {scale.ticks.map(value => <line key={value} data-reference={value === 100} x1={0} x2={plotWidth}
            y1={scale.y(value)} y2={scale.y(value)} />)}
          {axisIndices.map(dateIndex => {
            const x = scale.x(scale.dates[dateIndex]);
            return <line key={dateIndex} x1={x} x2={x} y1={0} y2={plotHeight} />;
          })}
          {!!last && <polygon points={`4,${plotHeight} ${scale.exposureLine} ${plotWidth - 4},${plotHeight}`} />}
          {scale.benchmarks.map(({ symbol, performance }) => {
            const path = performance.map((value, i) => value === undefined ? '' :
              (performance[i - 1] === undefined ? 'M' : 'L') + scale.x(scale.dates[i]) + ',' + scale.benchmarkY(value)).join(' ');
            return <path key={symbol} data-series={symbol} d={path} />;
          })}
          {!!last && <polyline data-series="naaim" points={scale.exposureLine} />}
          {context.map(({ extreme }, i) => extreme && <line className="naaim-exposure-extreme" key={reports[i].date} data-extreme={extreme}
            x1={scale.x(scale.dates[i])} x2={scale.x(scale.dates[i])} y1={scale.y(reports[i].exposure)} y2={scale.y(reports[i].exposure) + .1} />)}
          {point !== undefined && <line className="naaim-exposure-crosshair" x1={x} x2={x} y1={0} y2={plotHeight} />}
        </svg>
        <span className="naaim-exposure-dot" aria-hidden="true" style={{ left: x / plotWidth * 100 + '%', top: y / plotHeight * 100 + '%' }} />
        {point !== undefined && <div className="naaim-exposure-tooltip" role="status" data-side={x > plotWidth / 2 ? 'left' : 'right'}
          style={{ left: x / plotWidth * 100 + '%' }}>
          <time dateTime={reports[index].date}>{reportDate.format(scale.dates[index])}</time>
          <span>NAAIM <b>{exposureText(reports[index].exposure)}</b></span>
          <span>Weekly change <b>{changeText(context[index].weeklyChange, ' pp')}</b></span>
          {scale.benchmarks.map(({ symbol, closes }) => <span key={symbol}>{symbol} <b>{exposureText(closes[index])}</b></span>)}
        </div>}
      </div>
      <div className="naaim-exposure-axis-x" aria-hidden="true">
        {axisIndices.map(dateIndex => <span key={dateIndex} data-edge={dateIndex === 0 || dateIndex === last}
          style={{ left: scale.x(scale.dates[dateIndex]) / plotWidth * 100 + '%' }}>
          {axisDate.format(scale.dates[dateIndex])}
        </span>)}
      </div>
    </div>
  </>;
}

function ExposureBacktest({ reports, prices }: { reports: NaaimReport[]; prices: NaaimPrices }) {
  const rows = useMemo(() => naaimBacktest(reports, prices), [reports, prices]);
  return <div className="naaim-exposure-backtest">
    <table aria-label="Benchmark returns after NAAIM exposure extremes">
      <thead><tr><th scope="col">Benchmark / Exposure</th>{naaimHorizons.map(days => <th key={days} scope="col">{days}D</th>)}</tr></thead>
      <tbody>{rows.map(({ symbol, extreme, stats }) => <tr key={symbol + extreme}>
        <th scope="row">{symbol}<small>{extremeLabels[extreme]}</small></th>
        {stats.map((result, index) => <td key={naaimHorizons[index]} title={result ? result.samples + ' completed observations' : 'No completed observations'}>
          {result ? <><b data-tone={result.average > 0 ? 'up' : result.average < 0 ? 'down' : undefined}>
            {changeText(result.average, '%')}</b><small>{Math.round(result.hitRate)}% hit</small></> : '—'}
        </td>)}
      </tr>)}</tbody>
    </table>
    <p>New six-month extremes · next session close to forward close · hit = rise after a low or fall after a high</p>
  </div>;
}

export function NaaimExposure({ reports, prices = emptyPrices, preview }: { reports: NaaimReport[]; prices?: NaaimPrices; preview: boolean }) {
  const [view, setView] = useState('overview');
  const [range, setRange] = useState(260);
  const [limit, setLimit] = useState<number>();
  const [point, setPoint] = useState<number>();
  const history = useMemo(() => reports.map((_, index) => naaimContext(reports, index)), [reports]);
  const max = Math.min(reports.length, range);
  const count = Math.min(limit ?? max, max);
  const visible = useMemo(() => reports.slice(-count), [reports, count]);
  if (!reports.length) return <p className="naaim-exposure-empty" role="status">No NAAIM exposure reports available.</p>;

  const latest = reports[reports.length - 1];
  const latestExtreme = history[reports.length - 1].extreme;
  const stats = history[reports.length - count + Math.min(point ?? count - 1, count - 1)];
  const rangeValue = stats.low === undefined ? '—' : exposureText(stats.low) + ' to ' + exposureText(stats.high);
  return <section className="naaim-exposure" aria-label="Weekly NAAIM Exposure Index">
    <div className="naaim-exposure-meta">
      <div className="naaim-exposure-reading">
        <span className="naaim-exposure-status" data-extreme={latestExtreme}>{latestExtreme ? extremeLabels[latestExtreme] : 'NAAIM'}</span>
        <strong>{exposureText(latest.exposure)}</strong><span>Exposure index</span>
      </div>
      <div className="naaim-exposure-controls">
        {preview && <span className="naaim-exposure-demo">Demo data</span>}
        <time dateTime={latest.date} title="Last report">{reportDate.format(calendarUTC(latest.date))}</time>
        <select className="market-compact-button" aria-label="NAAIM view" value={view} onChange={event => {
          setView(event.target.value);
          setPoint(undefined);
        }}><option value="overview">Overview</option><option value="backtest">Backtest</option></select>
        {view === 'overview' && <select className="market-compact-button" aria-label="NAAIM history period" value={range}
          onChange={event => { setRange(Number(event.target.value)); setLimit(undefined); setPoint(undefined); }}>
          {ranges.map(({ label, weeks }) => <option key={label} value={weeks}>{label}</option>)}
        </select>}
      </div>
    </div>
    {view === 'backtest' ? <ExposureBacktest reports={reports} prices={prices} /> : <>
      <ExposureChart reports={visible} context={history.slice(-count)} prices={prices} point={point} onPoint={setPoint} />
      <dl className="naaim-exposure-summary">
        <div><dt title="Percentile relative to the preceding six months">6M percentile</dt><dd>{stats.percentile === undefined ? '—' : Math.round(stats.percentile) + '%'}</dd></div>
        <div><dt title="Standard deviations from the preceding six-month average">6M z-score</dt><dd>{exposureText(stats.zScore)}</dd></div>
        <div><dt>4W change</dt><dd>{changeText(stats.fourWeekChange, ' pp')}</dd></div>
        <div><dt>Prior 6M range</dt><dd>{rangeValue}</dd></div>
      </dl>
      {max > 1 && <div className="naaim-exposure-range">
        <input type="range" min={Math.min(13, max)} max={max} value={count} aria-label="Number of reports shown"
          onChange={event => { setLimit(Number(event.target.value)); setPoint(undefined); }} />
        <span>{count} reports</span>
      </div>}
    </>}
  </section>;
}
