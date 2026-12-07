import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { BubbleChartPicker } from './BubbleChartPicker.tsx';
import { bubbleSourceGroups, bubbleSources } from './bubbleChart.ts';
import { ChartTemplates } from './ChartTemplates.tsx';
import { watchSymbolsFor } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { PREVIEW_VISUALIZATION_METRICS } from './marketPreview.ts';
import { defaultPerformanceView, isPerformanceField, PERFORMANCE_FIELDS, performanceValue, rankPerformance } from './performanceChart.ts';
import type { PerformanceField, PerformanceSettings } from './performanceChart.ts';

type PerformanceProps = { data: MarketData; settings?: PerformanceSettings };
const fields = Object.keys(PERFORMANCE_FIELDS).filter(isPerformanceField);
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const signedDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', signDisplay: 'exceptZero' });

function label(field: PerformanceField, value?: number) {
  if (value === undefined) return '—';
  if (field.startsWith('PCT_')) return rate.format(value) + '%';
  if (field === 'DIVIDEND_YIELD') return number.format(value) + '%';
  if (field.startsWith('CHANGE_')) return signedDollars.format(value);
  return field === 'PRICE' ? dollars.format(value) : number.format(value);
}

function usePerformanceView(data: MarketData, settings?: PerformanceSettings) {
  const sources = useMemo(() => bubbleSources(data), [data]);
  const defaultView = useMemo(() => defaultPerformanceView(sources), [sources]);
  const source = sources.find(item => item.key === settings?.view.source) ?? sources.find(item => item.key === defaultView.source);
  const view = { ...(settings?.view ?? defaultView), source: source?.key ?? defaultView.source };
  const metrics = source?.kind === 'preset' ? PREVIEW_VISUALIZATION_METRICS : data.watchMetrics;
  const symbols = useMemo(() => {
    if (!source) return [];
    return source.kind === 'preset' ? Object.keys(PREVIEW_VISUALIZATION_METRICS) : watchSymbolsFor(data, source);
  }, [source, data]);
  return { sources, defaultView, view, metrics, symbols };
}

export function PerformanceChartToolbar({ data, settings, onSettings }: PerformanceProps & {
  onSettings: (settings: PerformanceSettings) => void;
}) {
  const { sources, defaultView, view, metrics, symbols } = usePerformanceView(data, settings);
  const options = useMemo(() => fields.filter(field => field === view.field ||
    symbols.some(symbol => performanceValue(metrics?.[symbol], field) !== undefined))
    .map(field => ({ key: field, name: PERFORMANCE_FIELDS[field] })), [metrics, symbols, view.field]);
  const ascending = view.direction === 'ascending';
  return <div className="market-tools performance-chart-toolbar">
    <BubbleChartPicker label="Universe" marker="◫" value={view.source} options={sources} groups={bubbleSourceGroups}
      onSelect={source => onSettings({ view: { ...view, source }, templates: settings?.templates })} />
    <BubbleChartPicker label="Data Point" marker="≡" value={view.field} options={options}
      onSelect={field => {
        if (isPerformanceField(field)) onSettings({ view: { ...view, field }, templates: settings?.templates });
      }} />
    <button type="button" className="market-compact-button performance-chart-sort"
      aria-label={ascending ? 'Sort descending' : 'Sort ascending'} title={ascending ? 'Sort descending' : 'Sort ascending'}
      onClick={() => onSettings({ view: { ...view, direction: ascending ? 'descending' : 'ascending' }, templates: settings?.templates })}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d={ascending ? 'M8 13V3m-4 4 4-4 4 4' : 'M8 3v10m-4-4 4 4 4-4'} /></svg>
    </button>
    <ChartTemplates label="Performance Chart" settings={settings} fallback={defaultView} onSettings={onSettings} />
  </div>;
}

export function PerformanceChart({ data, settings, selected, selectSymbol }: PerformanceProps & {
  selected: string | null;
  selectSymbol: (ticker: string) => void;
}) {
  const { view: { source, field, direction }, metrics, symbols } = usePerformanceView(data, settings);
  const rows = useMemo(() => rankPerformance(symbols, metrics, { source, field, direction }),
    [symbols, metrics, source, field, direction]);

  return <section className="performance-chart" aria-label="Performance Chart">
    <PerformanceRows rows={rows} field={field} selected={selected} selectSymbol={selectSymbol} />
    <footer>{number.format(rows.length)} {rows.length === 1 ? 'result' : 'results'}</footer>
  </section>;
}

export function PerformanceRows({ rows, field, selected, selectSymbol, actions }: {
  rows: ReturnType<typeof rankPerformance>;
  field: PerformanceField;
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  actions?: (ticker: string) => ReactNode;
}) {
  return <div className="performance-chart-rows" aria-label="Ranked assets">
    {!rows.length && <p className="empty-list">No assets in this universe.</p>}
    {rows.map(({ symbol, value, length }) => {
      const reading = label(field, value);
      const tone = (value ?? 0) > 0 ? 'up' : (value ?? 0) < 0 ? 'down' : undefined;
      const row = <button type="button" className="performance-chart-row" key={symbol} data-tone={tone}
        aria-pressed={selected === symbol} title={symbol + ' · ' + PERFORMANCE_FIELDS[field] + ': ' + reading}
        onClick={() => selectSymbol(symbol)}>
        <span className="performance-chart-symbol">{symbol}</span>
        <span className="performance-chart-scale">
          <span className="performance-chart-bar" style={{ width: (100 * length) + '%' }} aria-hidden="true" />
          <span className="performance-chart-number">{reading}</span>
        </span>
      </button>;
      return actions ? <div className="performance-chart-action-row" key={symbol}>{actions(symbol)}{row}</div> : row;
    })}
  </div>;
}
