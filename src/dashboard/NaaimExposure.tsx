import { MARKET_NEGATIVE, MARKET_POSITIVE } from '../appearance.ts';
import { useEffect, useMemo, useState } from 'react';
import { ChartView } from '../chart/engine/react/ChartView.tsx';
import type { Chart } from '../chart/engine/index.ts';
import { calendarUTC } from './calendarDates.ts';
import { naaimBacktest, naaimBenchmarkPoints, naaimBenchmarks, naaimContext, naaimHorizons, naaimScale } from './naaimExposure.ts';
import type { NaaimPrices, NaaimReport } from './naaimExposure.ts';

const decimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const reportDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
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
  const [chart, setChart] = useState<Chart | null>(null);
  const benchmarks = useMemo(() => naaimBenchmarks.flatMap(symbol => {
    const closes = naaimBenchmarkPoints(reports, prices[symbol] ?? {});
    const base = closes.find(value => value !== undefined);
    return base === undefined ? [] : [{ symbol, closes, performance: closes.map(close => close === undefined ? undefined : close / base * 100) }];
  }), [reports, prices]);

  useEffect(() => {
    if (!chart) return;
    const view = chart.el.ownerDocument.defaultView;
    if (!view) return;
    chart.setTimes(reports.map(report => calendarUTC(report.date).getTime() / 1000));
    chart.setGrid('grid');
    const pane = chart.addPane({ precision: 1 });
    const exposure = pane.addSeries('area', { lineWidth: 1.5, lastValueBadge: true });
    exposure.setData(reports.map(({ exposure }) => ({ value: exposure })));

    // Keep the benchmarks on their original relative scale without adding a left axis.
    const { min, max } = naaimScale(reports);
    const levels = benchmarks.flatMap(({ performance }) => performance.filter(value => value !== undefined));
    const first = Math.min(99, ...levels);
    const span = Math.max(101, ...levels) - first;
    const comparisons = benchmarks.map(({ symbol, performance }) => {
      const series = pane.addSeries('line', { lineWidth: 1.1, autoscale: false });
      series.setData(performance.map(value => ({ value: value === undefined ? NaN : min + (value - first) / span * (max - min) })));
      return { symbol, series };
    });

    const root = chart.el.ownerDocument.documentElement;
    const theme = () => {
      const css = view.getComputedStyle(chart.el);
      const color = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
      const surface = color('--surface-panel', '#080808');
      const axis = color('--panel-header', surface);
      const line = color('--row-line', '#242424');
      const text = color('--muted', '#9d9ea4');
      const gold = color('--gold', '#d6ad56');
      chart.setTheme({ background: surface, grid: line, separator: line, separatorAxis: line,
        priceAxisText: text, timeAxisBackground: axis, timeAxisBorder: line, timeAxisText: text });
      const top = /^#[0-9a-f]{6}$/i.test(gold) ? gold + '20' : 'rgba(214, 173, 86, .12)';
      exposure.applyOptions({ color: gold, topColor: top, bottomColor: 'transparent' });
      exposure.setMarkers(context.flatMap(({ extreme }, index) => extreme ? [{
        index, position: 'value', shape: 'circle', size: 4, color: extreme === 'low' ?
          color('--market-positive', MARKET_POSITIVE) : color('--market-negative', MARKET_NEGATIVE),
      }] : []));
      pane.setPriceLines([{ price: 100, color: text, style: 'dashed', autoscale: true }]);
      comparisons.forEach(({ symbol, series }) => series.applyOptions({
        color: symbol === 'SPY' ? color('--naaim-spy', '#648fc8') : color('--naaim-qqq', '#8d78ba'),
      }));
    };
    theme();
    const observer = new view.MutationObserver(theme);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });

    const fit = () => chart.showRange(0, reports.length - 1);
    const stopLayout = chart.timeScale.width > 0 ? undefined : chart.on('layout', () => {
      stopLayout?.();
      fit();
    });
    if (chart.timeScale.width > 0) fit();
    const stopCrosshair = chart.on('crosshair', ({ index }) => onPoint(index ?? undefined));

    return () => {
      observer.disconnect();
      stopLayout?.();
      stopCrosshair();
      chart.removePane(pane);
    };
  }, [chart, reports, context, benchmarks, onPoint]);

  const report = point === undefined ? undefined : reports[point];
  return <>
    <div className="naaim-exposure-legend">
      <span data-series="naaim">NAAIM</span>
      {benchmarks.map(({ symbol }) => <span key={symbol} data-series={symbol}>{symbol}</span>)}
      {!!benchmarks.length && <small>Benchmarks indexed to 100</small>}
    </div>
    <div className="naaim-exposure-history">
      <ChartView className="naaim-exposure-canvas" onChart={setChart} aria-label="Weekly NAAIM exposure chart" />
      {report && point !== undefined && <div className="naaim-exposure-tooltip" role="status">
        <time dateTime={report.date}>{reportDate.format(calendarUTC(report.date))}</time>
        <span>NAAIM <b>{exposureText(report.exposure)}</b></span>
        <span>Weekly change <b>{changeText(context[point].weeklyChange, ' pp')}</b></span>
        {benchmarks.map(({ symbol, closes }) => <span key={symbol}>{symbol} <b>{exposureText(closes[point])}</b></span>)}
      </div>}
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

export default function NaaimExposure({ reports, prices = emptyPrices, preview }: { reports: NaaimReport[]; prices?: NaaimPrices; preview: boolean }) {
  const [view, setView] = useState('overview');
  const [range, setRange] = useState(260);
  const [point, setPoint] = useState<number>();
  const history = useMemo(() => reports.map((_, index) => naaimContext(reports, index)), [reports]);
  const count = Math.min(reports.length, range);
  const visible = useMemo(() => reports.slice(-count), [reports, count]);
  const visibleHistory = useMemo(() => history.slice(-count), [history, count]);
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
          onChange={event => { setRange(Number(event.target.value)); setPoint(undefined); }}>
          {ranges.map(({ label, weeks }) => <option key={label} value={weeks}>{label}</option>)}
        </select>}
      </div>
    </div>
    {view === 'backtest' ? <ExposureBacktest reports={reports} prices={prices} /> : <>
      <ExposureChart reports={visible} context={visibleHistory} prices={prices} point={point} onPoint={setPoint} />
      <dl className="naaim-exposure-summary">
        <div><dt title="Percentile relative to the preceding six months">6M percentile</dt><dd>{stats.percentile === undefined ? '—' : Math.round(stats.percentile) + '%'}</dd></div>
        <div><dt title="Standard deviations from the preceding six-month average">6M z-score</dt><dd>{exposureText(stats.zScore)}</dd></div>
        <div><dt>4W change</dt><dd>{changeText(stats.fourWeekChange, ' pp')}</dd></div>
        <div><dt>Prior 6M range</dt><dd>{rangeValue}</dd></div>
      </dl>
    </>}
  </section>;
}
