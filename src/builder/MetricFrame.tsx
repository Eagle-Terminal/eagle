import { useContext, useMemo, useState } from 'react';
import { DEFAULT_MARKET, watchFormulaValue, type WatchList } from '../dashboard/marketData.ts';
import { WatchlistTable } from '../dashboard/WatchlistTable.tsx';
import { catalogDemand, useMetricSnapshots } from '../metrics/useMetrics.ts';
import { useWatchPrices } from '../dashboard/usePanelMarketData.ts';
import { historyPilot } from '../chart/historyPilot.ts';
import { SymbolOptions } from './SymbolOptions.tsx';
import { PreviewMarket } from './previewMarket.ts';
import type { FrameProps } from './ProgramFrame.tsx';
import type { Project } from './scripts.ts';

const pinned = new Set<string>();
export default function MetricFrame({ code, header, name, projects }: FrameProps & { name: string; projects: Project[] }) {
  const [query, search] = useState('');
  const [sort, order] = useState('Ticker');
  const [min, filter] = useState('');
  const [selected, select] = useState<string | null>(null);
  const dashboard = useContext(PreviewMarket) ?? DEFAULT_MARKET;
  const [picked, pick] = useState('');
  const watch = dashboard.lists.find(item => item.id === dashboard.listId);
  const symbols = useMemo(() => {
    if (picked) return [picked];
    const current = dashboard.symbol ? [dashboard.symbol] : [];
    return [...new Set([...current, ...watch?.symbols ?? []])];
  }, [dashboard.symbol, watch, picked]);
  const customWatchMetrics = useMemo(() => {
    const formulas = { ...dashboard.customWatchMetrics };
    for (const project of projects) if (project.type === 'Metric') formulas[project.name.toUpperCase()] = project.source.trim();
    delete formulas[name.toUpperCase()];
    return formulas;
  }, [dashboard, projects, name]);
  const demand = catalogDemand([code], customWatchMetrics);
  const quotes = useMetricSnapshots(demand ? symbols : [], demand);
  const market = useMemo(() => {
    const resolvedMetrics = { ...dashboard.resolvedMetrics };
    for (const [ticker, entry] of Object.entries(quotes)) {
      resolvedMetrics[ticker] = { ...resolvedMetrics[ticker], ...entry.values };
    }
    return { ...dashboard, customWatchMetrics, resolvedMetrics };
  }, [dashboard, customWatchMetrics, quotes]);
  // Use the same price demand as the Screener, including the two fixed preview columns.
  const columns = useMemo(() => ['PRICE', 'MA200', code], [code]);
  const { watchMarket: data, history } = useWatchPrices(market, code && historyPilot ? symbols : [], [], columns);
  const rows = symbols.map(symbol => ({symbol, value: code ? watchFormulaValue(data, symbol, code) : undefined}));
  const boolean = rows.some(row => typeof row.value === 'boolean');
  const visible = rows.filter(row => row.symbol.includes(query.trim().toUpperCase()) &&
    (!min || row.value !== undefined && +row.value >= Number(min)));
  if (sort !== 'Ticker') visible.sort((a,b) => a.value === undefined ? 1 : b.value === undefined ? -1 :
    (+a.value - +b.value) * (sort === 'Highest first' ? -1 : 1));
  const list: WatchList = { id: 'preview', name: 'Screener', folderId: null, symbols, columns: [
    { id: 'Ticker' }, { id: 'custom:Formula:last', label: 'Price', formula: 'PRICE' },
    { id: 'custom:Formula:average', label: 'MA200', formula: 'MA200' },
    { id: 'custom:Formula:result', label: name, width: 145, formula: code || undefined,
      showBoolean: boolean, booleanFormula: boolean ? code : undefined },
  ] };
  return <>{header}
    <div className="eb-controls">
      <select aria-label="Preview symbol" value={picked} onChange={event => pick(event.target.value)}>
        <option value="">Dashboard</option>
        <SymbolOptions/>
      </select>
      <input type="search" aria-label="Filter symbols" placeholder="Symbol" value={query} onChange={e => search(e.target.value)}/>
      <select aria-label="Sort results" value={sort} onChange={e => order(e.target.value)}>
        <option>Ticker</option><option>Highest first</option><option>Lowest first</option>
      </select>
      {boolean ? <label><input type="checkbox" checked={!!min} onChange={e => filter(e.target.checked ? '1' : '')}/>Passed only</label> :
        <input type="number" step="any" placeholder="Min" value={min} aria-label="Minimum result" onChange={e => filter(e.target.value)}/>}
      <small>{visible.length} of {symbols.length}</small>
    </div>
    <WatchlistTable readOnly data={data} list={list} symbols={visible.map(r => r.symbol)} flags={data.flags} pinned={pinned}
      selected={selected} selectSymbol={select} historical={false} update={async () => false} apply={async () => false}
      rowDragEnabled={false} showCompare={false} onCompare={() => {}} emptyMessage={symbols.length ? "No matching stocks." : "Choose a symbol or open a dashboard watchlist."}/>
    {code && !history.loading && !!rows.length && rows.every(row => row.value === undefined) && <p className="eb-warning">No values available for this formula.</p>}
  </>;
}
