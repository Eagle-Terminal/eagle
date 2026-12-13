import { useMemo, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { calendarUTC } from './calendarDates.ts';
import { cotGroups, cotGroupLabels, cotNet, cotReportRows, cotScale, nearestCotWeek } from './cotPositioning.ts';
import type { CotMarket, CotReport } from './cotPositioning.ts';

const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', maximumFractionDigits: 0 });
const contracts = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const axisDate = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const chartWidth = 1000;
const chartHeight = 240;

export function CotMarketPicker({ markets, market, onSelect }: {
  markets: CotMarket[];
  market: CotMarket;
  onSelect: (id: string) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [query, setQuery] = useState('');
  const filter = normalizeSearch(query);
  const options = markets.filter(item => normalizeSearch(item.name + ' ' + item.id).includes(filter));
  return <>
    <button type="button" className="market-compact-button cot-market-picker" aria-haspopup="menu" aria-expanded={!!anchor}
      aria-label={'Contract: ' + market.name} title={market.name}
      onClick={event => { setQuery(''); setAnchor(anchor ? undefined : event.currentTarget); }}>
      <span>{market.name}</span><span aria-hidden="true">▾</span>
    </button>
    {anchor && <ActionMenu anchor={anchor} alignEnd label="Futures contracts" maxHeight={280} onClose={() => setAnchor(undefined)}
      pinnedHeader={<SearchField label="Search futures contracts" value={query} onChange={setQuery} />}>
      {options.map(item => <button key={item.id} type="button" role="menuitemradio" tabIndex={-1}
        aria-checked={item.id === market.id} onClick={() => {
          onSelect(item.id);
          setAnchor(undefined);
          anchor.focus();
        }}>{item.name}</button>)}
      {!options.length && <p className="empty-list">No matching contracts.</p>}
    </ActionMenu>}
  </>;
}

function CotHistory({ reports }: { reports: CotReport[] }) {
  const [point, setPoint] = useState<number>();
  const series = useMemo(() => {
    const dates = reports.map(report => calendarUTC(report.date).getTime());
    const first = dates[0];
    const duration = dates[dates.length - 1] - first;
    const x = (date: number) => duration ? (date - first) / duration * chartWidth : chartWidth / 2;
    const scale = cotScale(reports);
    const y = (position: number) => chartHeight * (.5 - position / (2 * scale));
    const lines = cotGroups.map(group => reports.map((report, index) => {
      const px = x(dates[index]);
      const py = y(cotNet(report.positions[group]));
      return px + ',' + py;
    }).join(' '));
    return { dates, first, duration, scale, x, y, lines };
  }, [reports]);
  const index = Math.min(point ?? reports.length - 1, reports.length - 1);
  const report = reports[index];
  const rows = cotReportRows(report, reports[index - 1]);
  const ticks = [1, .5, 0, -.5, -1].map(fraction => fraction * series.scale);
  const last = reports.length - 1;
  const axisIndices = Array.from({ length: Math.min(5, reports.length) }, (_, index) =>
    reports.length === 1 ? 0 : Math.round(last * index / (Math.min(5, reports.length) - 1)));
  const inspectionX = series.x(series.dates[index]);

  return <section className="cot-positioning" aria-label="Weekly futures positioning">
    <div className="cot-positioning-meta">
      <div><strong>Net positions</strong><span>Contracts · Legacy Futures Only</span></div>
      <div>
        <time dateTime={report.date}>As of {dateLabel.format(calendarUTC(report.date))}</time>
      </div>
    </div>
    <div className="cot-positioning-legend" aria-label="Net positions by trader group">
      {rows.map(row => <span key={row.group} data-group={row.group}>
        <i aria-hidden="true" /><span>{cotGroupLabels[row.group]}</span><b>{signed.format(row.net)}</b>
      </span>)}
    </div>
    <div className="cot-positioning-history">
      <div className="cot-positioning-axis-y" aria-hidden="true">
        {ticks.map(tick => <span key={tick} style={{ top: series.y(tick) / chartHeight * 100 + '%' }}>{compact.format(tick)}</span>)}
      </div>
      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Weekly net positions. Use the left and right arrow keys to inspect report dates."
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (!bounds.width) return;
          const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
          setPoint(nearestCotWeek(series.dates, series.first + fraction * series.duration));
        }}
        onPointerLeave={() => setPoint(undefined)}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
          event.preventDefault();
          event.stopPropagation();
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? reports.length - 1 : index + (event.key === 'ArrowLeft' ? -1 : 1);
          setPoint(Math.min(reports.length - 1, Math.max(0, next)));
        }}>
        {ticks.map(tick => <line key={tick} data-zero={tick === 0} x1={0} x2={chartWidth} y1={series.y(tick)} y2={series.y(tick)} />)}
        {axisIndices.map(dateIndex => <line key={dateIndex} x1={series.x(series.dates[dateIndex])}
          x2={series.x(series.dates[dateIndex])} y1={0} y2={chartHeight} />)}
        {cotGroups.map((group, groupIndex) => reports.length === 1
          ? <circle key={group} data-group={group} cx={inspectionX} cy={series.y(rows[groupIndex].net)} r={3.5} />
          : <polyline key={group} data-group={group} points={series.lines[groupIndex]} />)}
        {point !== undefined && <>
          <line className="cot-positioning-crosshair" x1={inspectionX} x2={inspectionX} y1={0} y2={chartHeight} />
          {rows.map(row => <circle className="cot-positioning-point" data-group={row.group} key={row.group}
            cx={inspectionX} cy={series.y(row.net)} r={3.5} />)}
        </>}
      </svg>
      <div className="cot-positioning-axis-x" aria-hidden="true">
        {axisIndices.map(dateIndex => <span key={dateIndex} data-edge={dateIndex === 0 || dateIndex === last}
          style={{ left: series.x(series.dates[dateIndex]) / chartWidth * 100 + '%' }}>
          {axisDate.format(series.dates[dateIndex])}
        </span>)}
      </div>
    </div>
    <div className="cot-positioning-report">
      <table aria-label={'Position details for ' + dateLabel.format(calendarUTC(report.date))}>
        <thead><tr><th scope="col">Trader group</th><th scope="col">Long</th><th scope="col">Short</th>
          <th scope="col">Net</th><th scope="col" title="Change since the previous published report">Net change</th></tr></thead>
        <tbody>
          {rows.map(row => <tr key={row.group}>
            <th scope="row">{cotGroupLabels[row.group]}</th>
            <td>{contracts.format(row.long)}</td><td>{contracts.format(row.short)}</td>
            <td data-tone={row.net > 0 ? 'up' : row.net < 0 ? 'down' : undefined}>{signed.format(row.net)}</td>
            <td data-tone={row.change !== undefined && row.change > 0 ? 'up' : row.change !== undefined && row.change < 0 ? 'down' : undefined}>
              {row.change === undefined ? '—' : signed.format(row.change)}
            </td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}

export function CotPositioning({ market, loading, retry }: { market?: CotMarket; loading?: boolean; retry?: () => void }) {
  if (!market?.reports.length) return <p className="cot-positioning-empty" role="status">
    {loading ? 'Loading CFTC reports…' : 'No COT reports available.'}
    {retry && <button type="button" onClick={retry}>Retry</button>}
  </p>;
  return <CotHistory key={market.id} reports={market.reports} />;
}
