import { useWatchDrag } from './watchDrag.ts';
import { MetricSeparator } from './MetricSeparator.tsx';
import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { findSeparatorPlacement } from './metricSeparatorPlacement.ts';
import type { SeparatorPlacement } from './metricSeparatorPlacement.ts';
import type { ComponentProps } from 'react';
import { BulkActions, useMultiSelect } from '../MultiSelect.tsx';
import { ActionMenu, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { CSSProperties } from 'react';
import type { CompanyData, MarketData, UpdateMarket } from './marketData.ts';
import { comparedSymbols, fundamentalColumns as metrics } from './marketHistory.ts';
import type { FinancialResult } from './marketHistory.ts';
import { MetricGroup } from './MetricGroups.tsx';
import { MetricsProfiles } from './MetricsProfiles.tsx';
import { activeMetricResultTables, activeMetricsTemplate, changeMetricsPreferences, DEFAULT_METRICS_PANEL_LAYOUT, isMetricResultTable, moveResultTable,
  COMPANY_PROFILE_TABS, DEFAULT_COMPANY_PROFILE, METRIC_COLUMN_LIMIT, METRIC_COLUMN_ROW_LIMIT, METRIC_RESULT_TABLES, METRICS_PROFILE_LIMIT, METRICS_SPLIT_SIDES, metricsBoundaryId, metricsPreferences } from './metricsProfilePreferences.ts';
import type { CompanyProfileTab, MetricResultTable, MetricsCompanyProfile, MetricsPanelItem, MetricsPanelPlacement, MetricsPreferences, MetricsSplitSide, MetricDividerStyle } from './metricsProfilePreferences.ts';
import { PickerHeader } from './PickerHeader.tsx';
import { normalizeSearch } from './SearchField.tsx';
import { MetricCatalogPicker } from '../metrics/MetricCatalogPicker.tsx';
import { eagleLabels, eagleMetricIds, formatPanelValue, metricSections, panelFields, panelFieldValue } from '../metrics/metricSections.ts';
import { metricIdFromFormula } from '../metrics/formulaKey.ts';
import { useFinancialResults, useMetricSnapshots } from '../metrics/useMetrics.ts';
import { number as financialNumber } from '../metrics/inputs.ts';
import { historyPilot } from '../chart/historyPilot.ts';

const resultTableNames = { 'Quarterly results': 'Quarter', 'Annual results': 'Annual' } as const;
const instanceLabel = (id: string) => id.startsWith('metric:') ? id.slice(7, id.lastIndexOf(':')) : id;

function savedLayout({ metricLayout }: MetricsPreferences) {
  return (metricLayout ?? metrics).map(column => [...column]);
}

function compactLayout(layout: string[][]) {
  while (layout.length > 2 && !layout.at(-1)?.length) layout.pop();
  return layout;
}

function addMetric(layout: string[][], id: string) {
  let column = layout.find(items => items.length < METRIC_COLUMN_ROW_LIMIT);
  if (!column && layout.length < METRIC_COLUMN_LIMIT) layout.push(column = []);
  column?.push(id);
}
const allMetricLabels = metrics.flat();
const groupNames = new Set<string>(['Default', 'Results', ...metricSections]);
const fieldKey = (label: string) => eagleMetricIds.get(label)?.replace('-', '_') ?? label;

function closedGroups({ closedMetricGroups }: MetricsPreferences) {
  if (!closedMetricGroups || closedMetricGroups.some(group => !groupNames.has(group))) {
    return [...metricSections, ...(closedMetricGroups?.includes('Results') ? ['Results'] : [])];
  }
  return closedMetricGroups;
}
const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const growth = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

const growthFields = [
  ['EPS Growth Rate', 'MS-022', 'Annual EPS growth vs. prior fiscal year'],
  ['Sales Growth Rate', 'MS-053', 'Annual sales growth vs. prior fiscal year'],
  ['Earnings Surprise', 'LAB-20121', 'Latest reported quarter vs. EPS consensus'],
];
const annualFields = [
  ['Cash Flow', 'operatingCashFlow', 'Annual operating cash flow'],
  ['Debt', 'totalDebt', 'Total debt at fiscal year-end'],
  ['R&D', 'researchAndDevelopment', 'Annual research and development expense'],
];
const fieldDescriptions = new Map([...growthFields, ...annualFields].map(([label, , description]) => [label, description]));

function panelValues(snapshot: ReturnType<typeof useMetricSnapshots>[string]) {
  const result: Record<string, string> = {};
  for (const [label, id] of growthFields) {
    const change = snapshot.values[id];
    if (typeof change === 'number') result[label] = growth.format(change / 100);
  }
  for (const [label, key] of annualFields) {
    const amount = financialNumber(snapshot.latestAnnual, key);
    if (amount !== undefined) result[label] = number.format(amount / 1e9) + ' B';
  }
  return result;
}

function GrowthCell({ change }: { change?: number }) {
  const trend = change === undefined || change === 0 ? undefined : change > 0 ? 'up' : 'down';
  return <td data-trend={trend}>{change === undefined ? '—' : growth.format(change / 100)}</td>;
}

export function MetricsPanel({ symbol, data, update }: { symbol: string | null; data: MarketData; update: UpdateMarket }) {
  const [manualTemplate, setManualTemplate] = useState<{ symbol: string | null; id?: string }>();
  const selected = manualTemplate?.symbol === symbol && (manualTemplate.id === undefined || data.metricsProfiles?.some(item => item.id === manualTemplate.id))
    ? manualTemplate.id : activeMetricsTemplate(data, symbol);
  const selection = useMultiSelect();
  const [options, setOptions] = useState<HTMLButtonElement>();
  const [widgetOptions, setWidgetOptions] = useState(false);
  const [templateEditor, setTemplateEditor] = useState<'create' | 'class'>();
  const drag = useWatchDrag();
  const panel = useRef<HTMLDivElement>(null);
  const addedSeparator = useRef<string>(undefined);
  const [separatorTarget, setSeparatorTarget] = useState<SeparatorPlacement>();
  const [separatorPreview, setSeparatorPreview] = useState<{ id: string; offset: number }>();
  const [splitPreview, setSplitPreview] = useState<{ side: MetricsSplitSide; height: number }>();
  const preferences = metricsPreferences(data, selected);
  const { metricLayout, metricDividerStyles, metricResultSeparators = [], hiddenFundamentals = [] } = preferences;
  const closed = closedGroups(preferences);
  useLayoutEffect(() => {
    if (!addedSeparator.current) return;
    const row = Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-metric-item]') ?? [])
      .find(item => item.dataset.metricItem === addedSeparator.current);
    if (!row) return;
    addedSeparator.current = undefined;
    row.scrollIntoView?.({ block: 'nearest' });
    row.querySelector<HTMLElement>('.metric-separator')?.focus({ preventScroll: true });
  }, [metricLayout, symbol]);
  const resultTables = activeMetricResultTables(preferences);
  const profileWidget = data.metricsCompanyProfile ?? DEFAULT_COMPANY_PROFILE;
  const profileTabs = COMPANY_PROFILE_TABS.filter(tab => profileWidget.tabs.includes(tab));

  function changeProfileWidget(change: (profile: MetricsCompanyProfile) => MetricsCompanyProfile) {
    void update(current => ({
      ...current, metricsCompanyProfile: change(current.metricsCompanyProfile ?? DEFAULT_COMPANY_PROFILE),
    }));
  }
  function chooseTemplate(id?: string) {
    setManualTemplate({ symbol, id });
    void update(current => {
      if (id === current.activeMetricsProfile || (id && !current.metricsProfiles?.some(profile => profile.id === id))) return current;
      return { ...current, activeMetricsProfile: id };
    });
  }
  function editPreferences(change: (preferences: MetricsPreferences) => MetricsPreferences) {
    return update(current => changeMetricsPreferences(current, selected, change));
  }
  const [customize, setCustomize] = useState<{ anchor: HTMLButtonElement; maxHeight: number } | null>(null);
  const [query, setQuery] = useState('');
  const search = normalizeSearch(query);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [metricMenu, setMetricMenu] = useState<(MenuAnchor<HTMLDivElement> & { id: string })>();
  const comparisons = symbol ? comparedSymbols(symbol, data) : [];
  const savedResults = symbol ? data.financialResults?.[symbol] : undefined;
  const needsReports = resultTables.some(table => !(table === 'Annual results' ? savedResults?.annual : savedResults?.quarter)?.length);
  const fetchedResults = useFinancialResults(historyPilot && (needsReports || profileWidget.visible) ? symbol : null);
  const results = {
    quarter: savedResults?.quarter?.length ? savedResults.quarter : fetchedResults?.quarter,
    annual: savedResults?.annual?.length ? savedResults.annual : fetchedResults?.annual,
  };
  const layout = savedLayout({ metricLayout });
  const visibleLayout = layout.map(column => column.filter(id => !hiddenFundamentals.includes(instanceLabel(id))));
  const comparisonLabels = [...new Set(visibleLayout.flat().filter(id => !id.startsWith('separator:')).map(instanceLabel))];
  const hasCatalogMetrics = comparisonLabels.some(metricIdFromFormula);
  const needsValues = hasCatalogMetrics || (historyPilot && comparisonLabels.some(label => panelFields.has(fieldKey(label)))) ||
    (metricLayout && comparisonLabels.some(label => eagleMetricIds.has(label)));
  const catalogSnapshots = useMetricSnapshots(needsValues ? comparisons : [], true, false, 'fundamentals');
  const extraValues = useMemo(() => Object.fromEntries(Object.entries(catalogSnapshots)
    .map(([ticker, snapshot]) => [ticker, panelValues(snapshot)])), [catalogSnapshots]);
  const company = symbol ? { ...fetchedResults?.company, ...data.companies?.[symbol] } : undefined;

  function displayMetricName(label: string) {
    return panelFields.get(label)?.label ?? label;
  }

  function displayMetricValue(ticker: string | null, label: string) {
    if (!ticker) return '-';
    const saved = data.fundamentals?.[ticker]?.[label];
    const snapshot = catalogSnapshots[ticker];
    return saved ?? extraValues[ticker]?.[label] ??
      formatPanelValue(panelFieldValue(fieldKey(label), ticker, snapshot?.values, data.fundamentals?.[ticker]));
  }
  const draggingMetric = drag.source?.kind === 'column';
  const canAddColumn = draggingMetric && layout.length < METRIC_COLUMN_LIMIT;
  const displayedColumns = canAddColumn ? [...visibleLayout, []] : visibleLayout;
  const showMetrics = Boolean(symbol) && (draggingMetric || visibleLayout.some(column => column.length > 0));
  const panelRows = (preferences.metricsPanelLayout ?? DEFAULT_METRICS_PANEL_LAYOUT)
    .map(row => row.filter(item => item === 'metrics' ? showMetrics : Boolean(symbol) && resultTables.includes(item)))
    .filter(row => row.length > 0);

  function toggleResultTable(table: MetricResultTable) {
    void editPreferences(current => {
      const saved = activeMetricResultTables(current);
      return { metricsResultTables: saved.includes(table) ? saved.filter(item => item !== table) : [...saved, table] };
    });
  }

  function updateVisibility(labels: Iterable<string>, show: boolean, repeat = false) {
    void editPreferences(current => {
      const next = savedLayout(current);
      const tables = new Set(activeMetricResultTables(current));
      const hidden = new Set(current.hiddenFundamentals);
      const placed = new Set(next.flat().map(instanceLabel));
      const removed = new Set<string>();
      for (const key of labels) {
        const alias = eagleLabels.get(metricIdFromFormula(key) ?? '');
        const label = alias && placed.has(alias) ? alias : key;
        if (isMetricResultTable(label)) {
          if (show) tables.add(label);
          else tables.delete(label);
        } else if (show) {
          const wasHidden = hidden.delete(label);
          const alreadyPlaced = placed.has(label) || placed.has(key);
          if (!alreadyPlaced || (repeat && !wasHidden)) addMetric(next, `metric:${key}:${crypto.randomUUID()}`);
        } else {
          if (metricIdFromFormula(key)) removed.add(key);
          if (placed.has(label) && !metricIdFromFormula(label)) hidden.add(label);
        }
      }
      return {
        metricLayout: removed.size ? compactLayout(next.map(column => column.filter(id => !removed.has(instanceLabel(id))))) : next,
        hiddenFundamentals: [...hidden], metricsResultTables: [...tables],
      };
    });
  }

  function detachBoundary(current: MetricsPreferences, id: string): MetricsPreferences {
    const side = METRICS_SPLIT_SIDES.find(side => metricsBoundaryId(current, side) === id);
    if (!side) return {};
    const heights = { ...current.metricsResultHeights };
    delete heights[side];
    return { metricBoundarySeparators: { ...current.metricBoundarySeparators, [side]: null }, metricsResultHeights: heights };
  }

  function moveMetric(id: string, side: number, target?: string, after = false, orientation?: MetricDividerStyle['orientation']) {
    void editPreferences(current => {
      const saved = savedLayout(current);
      const fromResults = current.metricResultSeparators?.includes(id);
      const detached = detachBoundary(current, id);
      if ((!fromResults && !detached.metricBoundarySeparators && !saved.some(column => column.includes(id))) || side > saved.length || side >= METRIC_COLUMN_LIMIT) return {};
      const next = saved.map(column => column.filter(item => item !== id));
      const column = next[side] ?? (next[side] = []);
      if (column.length >= METRIC_COLUMN_ROW_LIMIT) return {};
      const index = target ? column.indexOf(target) : -1;
      const position = index >= 0 ? index + Number(after) : orientation === 'vertical' ? 0 : column.length;
      column.splice(position, 0, id);
      const style = current.metricDividerStyles?.[id];
      return { ...detached, metricLayout: compactLayout(next), metricResultSeparators: current.metricResultSeparators?.filter(item => item !== id),
        ...(id.startsWith('separator:') && { metricDividerStyles: { ...current.metricDividerStyles,
          [id]: { length: 65, ...style, orientation: orientation ?? 'horizontal', offset: 0 },
        } }),
      };
    });
  }

  function moveBetweenResults(id: string, betweenColumns: boolean) {
    void editPreferences(current => {
      const layout = savedLayout(current);
      const separators = current.metricResultSeparators ?? [];
      const detached = detachBoundary(current, id);
      if (activeMetricResultTables(current).length < 2 || separators.length >= METRIC_COLUMN_ROW_LIMIT ||
        (!detached.metricBoundarySeparators && !layout.some(column => column.includes(id)))) return {};
      return {
        ...detached,
        metricLayout: compactLayout(layout.map(column => column.filter(item => item !== id))),
        metricResultSeparators: [...separators, id],
        metricDividerStyles: { ...current.metricDividerStyles,
          [id]: { length: 65, ...current.metricDividerStyles?.[id], orientation: betweenColumns ? 'vertical' : 'horizontal', offset: 0 },
        },
      };
    });
  }

  function moveToBoundary(id: string, side: MetricsSplitSide) {
    void editPreferences(current => {
      if (metricsBoundaryId(current, side)) return {};
      const detached = detachBoundary(current, id);
      return {
        ...detached,
        metricBoundarySeparators: { ...current.metricBoundarySeparators, ...detached.metricBoundarySeparators, [side]: id },
        metricLayout: compactLayout(savedLayout(current).map(column => column.filter(item => item !== id))),
        metricResultSeparators: current.metricResultSeparators?.filter(item => item !== id),
        metricDividerStyles: { ...current.metricDividerStyles,
          [id]: { length: 100, ...current.metricDividerStyles?.[id], orientation: 'horizontal', offset: 0 },
        },
      };
    });
  }

  function removeMetric(id: string) {

    void editPreferences(current => {
      const metricDividerStyles = { ...current.metricDividerStyles };
      delete metricDividerStyles[id];
      return {
        ...detachBoundary(current, id),
        metricLayout: compactLayout(savedLayout(current).map(column => column.filter(item => item !== id))),
        metricResultSeparators: current.metricResultSeparators?.filter(item => item !== id),
        metricDividerStyles,
      };
    });
  }
  function renderResultTargets(target: MetricsPanelItem) {
    if (drag.source?.kind !== 'result' || drag.source.id === target) return null;
    const placements: MetricsPanelPlacement[] = target === 'metrics' ? ['above', 'below'] : ['above', 'below', 'left', 'right'];
    return <div className="metric-result-targets" data-allow-sides={target !== 'metrics' || undefined}>
      {placements.map(placement => <div key={placement} className="metric-result-target" data-placement={placement}
        aria-label={`Drop ${placement} ${target}`}
        {...drag.drop(`result:${target}:${placement}`, source => source.kind === 'result' && source.id !== target,
          source => {
            if (!isMetricResultTable(source.id)) return;
            const table = source.id;
            void editPreferences(current => ({
              metricsPanelLayout: moveResultTable(current.metricsPanelLayout ?? DEFAULT_METRICS_PANEL_LAYOUT, table, target, placement),
            }));
          })} />)}
    </div>;
  }

  function separatorOffset(id: string) {
    return separatorPreview?.id === id ? separatorPreview.offset : metricDividerStyles?.[id]?.offset ?? 0;
  }

  const metricGapOffsets = Array<number>(displayedColumns.length - 1).fill(0);
  for (const [side, column] of visibleLayout.entries()) {
    const gap = Math.min(side, visibleLayout.length - 2);
    for (const id of column) {
      if (metricDividerStyles?.[id]?.orientation === 'vertical') metricGapOffsets[gap] += separatorOffset(id);
    }
  }
  const resultOffset = metricResultSeparators.reduce((total, id) => total + separatorOffset(id), 0);

  function placeSeparator(id: string, point?: { x: number; y: number; commit?: boolean }) {
    const target = point && panel.current && findSeparatorPlacement(panel.current, id, point) || undefined;
    setSeparatorTarget(point?.commit ? undefined : target);
    if (!point?.commit || !target) return;
    if (target.kind === 'results') moveBetweenResults(id, target.orientation === 'vertical');
    else if (target.kind === 'boundary') moveToBoundary(id, target.side);
    else moveMetric(id, target.column, target.item, target.after, target.orientation);
  }

  function renderSeparator(id: string, side: number, lastColumn: boolean, betweenColumns = false) {
    const vertical = betweenColumns || metricDividerStyles?.[id]?.orientation === 'vertical';
    const splitsColumns = vertical && (betweenColumns || displayedColumns.length > 1 && layout.some(column => column.includes(id)));
    return <MetricSeparator style={metricDividerStyles?.[id]} column={side} lastColumn={lastColumn} betweenColumns={betweenColumns}
      place={point => placeSeparator(id, point)}
      split={splitsColumns ? {
        offset: betweenColumns ? resultOffset : metricGapOffsets[Math.min(side, visibleLayout.length - 2)],
        preview: offset => setSeparatorPreview(offset === undefined ? undefined : { id, offset }),
      } : undefined}
      save={style => editPreferences(current => ({
        metricDividerStyles: { ...current.metricDividerStyles, [id]: style },
      }))}
      remove={() => removeMetric(id)} />;
  }


  const showResultsSeparator = metricResultSeparators.length > 0;
  function renderResultsSeparator(betweenColumns = false) {
    return <div className="metric-result-divider" data-between-columns={betweenColumns || undefined}
      role="group" aria-label="Between results tables">
      {metricResultSeparators.map(id => <div key={id} className="metric-divider-row">
        {renderSeparator(id, 0, false, betweenColumns)}
      </div>)}
    </div>;
  }

  const metricsIndex = panelRows.findIndex(row => row.includes('metrics'));
  const above = metricsIndex < 0 ? panelRows : panelRows.slice(0, metricsIndex);
  const below = metricsIndex < 0 ? [] : panelRows.slice(metricsIndex + 1);
  function resultHeight(side: MetricsSplitSide) {
    if (!metricsBoundaryId(preferences, side)) return undefined;
    return splitPreview?.side === side ? splitPreview.height : preferences.metricsResultHeights?.[side];
  }
  const resized = metricsIndex >= 0 && (
    above.length > 0 && resultHeight('above') !== undefined || below.length > 0 && resultHeight('below') !== undefined
  );

  function resultGroup(rows: MetricsPanelItem[][], side: MetricsSplitSide) {
    if (!rows.length) return null;
    const id = metricsIndex < 0 ? null : metricsBoundaryId(preferences, side);
    const height = id ? resultHeight(side) : undefined;
    const group = <div className="metric-result-group" data-resized={height !== undefined || undefined}
      data-metric-results-side={side} data-boundary-id={id ?? undefined}
      style={height === undefined ? undefined : { '--metrics-result-height': height + 'px' } as CSSProperties}>{renderRows(rows)}</div>;
    if (!id) return group;
    const splitter = <MetricSeparator style={metricDividerStyles?.[id] ?? { orientation: 'horizontal', length: 100 }}
      column={0} lastColumn={false} place={point => placeSeparator(id, point)} rotate={() => moveMetric(id, 0, undefined, false, 'vertical')}
      boundary={{ side, preview: height => setSplitPreview(height === undefined ? undefined : { side, height }),
        save: height => editPreferences(current => ({ metricsResultHeights: { ...current.metricsResultHeights, [side]: height } })),
      }}
      save={style => editPreferences(current => ({ metricDividerStyles: { ...current.metricDividerStyles, [id]: style } }))}
      remove={() => removeMetric(id)} />;
    return side === 'above' ? <>{group}{splitter}</> : <>{splitter}{group}</>;
  }

  function metricTrackStyles(): CSSProperties {
    const styles = { '--metric-columns': displayedColumns.length } as CSSProperties;
    if (!metricGapOffsets.some(Boolean)) return styles;
    const boundaries: Record<string, string> = {};
    let previous = '0px';
    const tracks = metricGapOffsets.map((offset, index) => {
      const name = '--metric-boundary-' + index;
      boundaries[name] = 'clamp(' + previous + ', calc(' + (index + 1) + ' * var(--metric-track-size) + ' + offset + 'px), var(--metric-track-total))';
      const next = 'var(' + name + ')';
      const track = 'calc(' + next + ' - ' + previous + ')';
      previous = next;
      return track;
    });
    tracks.push('calc(var(--metric-track-total) - ' + previous + ')');
    return { ...styles, ...boundaries, gridTemplateColumns: tracks.join(' ') };
  }

  function renderRows(rows: MetricsPanelItem[][]) {
    return rows.map((row, index) => {
      const previous = rows[index - 1];
      const isMetrics = row[0] === 'metrics';
      const resultsGap = previous && !previous.includes('metrics') && !isMetrics && row.length === 1 && previous.length === 1;
      return <Fragment key={row[0]}>
        {resultsGap && showResultsSeparator && renderResultsSeparator()}
        {isMetrics ? <div className="metric-panel-block" aria-label="Metrics columns">
          <div className="market-metrics-scroll">
            <div className="market-metrics" style={metricTrackStyles()}>
              {displayedColumns.map((column, side) => <dl key={side}
                {...drag.drop('metrics-column:' + side, source => source.kind === 'column', source => moveMetric(source.id, side))}>
                {column.map(id => {
                  const divider = id.startsWith('separator:');
                  const label = instanceLabel(id);
                  const name = displayMetricName(label);
                  const vertical = divider && metricDividerStyles?.[id]?.orientation === 'vertical';
                  return <div key={id} className={divider ? 'metric-divider-row' : undefined}
                    data-vertical-separator={vertical || undefined}
                    {...(!divider && contextMenuHandlers<HTMLDivElement>(anchor => setMetricMenu({ ...anchor, id })))}
                    data-metric-item={id}
                    {...(!divider && drag.drag('column', id))}
                    {...drag.drop(id, source => source.kind === 'column' && source.id !== id,
                      (source, position) => moveMetric(source.id, side, id, position === 'after'))}>
                    {divider ? renderSeparator(id, side, side === layout.length - 1)
                      : <><dt title={fieldDescriptions.get(label) ?? name}>{name}</dt><dd>{displayMetricValue(symbol, label)}</dd></>}
                  </div>;
                })}
                {draggingMetric && !column.length && <span className="metric-drop-target">Drop metric here</span>}
              </dl>)}
            </div>
          </div>
          {renderResultTargets('metrics')}
        </div> : <div className="metric-result-row" data-side-by-side={row.length === 2 || undefined}
          style={row.length === 2 && metricResultSeparators.length ? {
            '--metric-results-offset': resultOffset + 'px',
          } as CSSProperties : undefined}>
          {row.filter(isMetricResultTable).map((table, position) => <Fragment key={table}>
            {position === 1 && showResultsSeparator && renderResultsSeparator(true)}
            <div className="metric-panel-block">
              <ResultsTable table={table} results={table === 'Annual results' ? results?.annual : results?.quarter}
                dragHandle={drag.drag('result', table)} />
              {renderResultTargets(table)}
            </div>
          </Fragment>)}
        </div>}
      </Fragment>;
    });
  }

  function toggleGroup(name: string) {
    if (search) {
      setQuery('');
      return;
    }
    void editPreferences(current => {
      const saved = closedGroups(current);
      return { closedMetricGroups: saved.includes(name) ? saved.filter(group => group !== name) : [...saved, name] };
    });
  }
  const shownTables = METRIC_RESULT_TABLES.filter(table =>
    normalizeSearch(`Results table ${table} ${resultTableNames[table]}`).includes(search));
  return <div ref={panel} className="market-fundamentals">
    {separatorTarget && panel.current && createPortal(<div aria-hidden="true" className="metric-placement-preview"
      data-orientation={separatorTarget.orientation} style={{ left: separatorTarget.x, top: separatorTarget.y,
        '--placement-length': separatorTarget.length + 'px' } as CSSProperties} />, panel.current.ownerDocument.body)}
    <div className="fundamentals-tools">
      <button type="button" className="market-compact-button market-plus" aria-label="Customize" title="Customize"
        aria-haspopup="menu" aria-expanded={Boolean(customize)}
        onClick={event => {
          const anchor = event.currentTarget;
          const panelHeight = anchor.closest('.grid-panel')?.getBoundingClientRect().height || 320;
          setQuery('');
          setTemplateEditor(undefined);
          setResultsOpen(false);
          selection.exit();
          setOptions(undefined);
          setCustomize(customize ? null : { anchor, maxHeight: Math.max(36, Math.round(panelHeight / 2)) });
        }}>+</button>
      {symbol && profileWidget.visible && <CompanyProfile key={symbol} symbol={symbol} company={company} tabs={profileTabs} />}
    </div>
    {customize && <ActionMenu anchor={customize.anchor} maxHeight={customize.maxHeight} label="Customize Metrics" onClose={() => setCustomize(null)}
      pinnedHeader={<PickerHeader searchLabel="Search metrics" query={query} onSearch={setQuery}
        optionsLabel="Metrics selection options" options={options} openOptions={anchor => {
          setWidgetOptions(false);
          setOptions(anchor);
        }} favoriteLabel="Favorite Metrics templates"
        actions={search || selection.active ? [] : [
          { name: 'New template', expanded: templateEditor === 'create', disabled: (data.metricsProfiles?.length ?? 0) >= METRICS_PROFILE_LIMIT,
            open: () => setTemplateEditor(templateEditor === 'create' ? undefined : 'create') },
          { name: 'By asset class', expanded: templateEditor === 'class',
            open: () => setTemplateEditor(templateEditor === 'class' ? undefined : 'class') },
        ]}
        shortcuts={(search || selection.active ? [] : data.metricsProfiles ?? []).filter(profile => profile.pinned)
          .map(profile => ({ name: profile.name, selected: selected === profile.id, open: () => chooseTemplate(profile.id) }))} />}>
      {options && <ActionMenu key={widgetOptions ? 'widgets' : 'options'} anchor={options} alignEnd
        label={widgetOptions ? 'Metrics widgets' : 'Metrics selection options'} onClose={() => setOptions(undefined)}>
        {widgetOptions ? <>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => setWidgetOptions(false)}>Back</button>
          <hr />
          <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={profileWidget.visible}
            onClick={() => changeProfileWidget(current => ({ ...current, visible: !current.visible }))}>Company profile</button>
          <hr />
          <div role="group" aria-label="Profile tabs">
            {COMPANY_PROFILE_TABS.map(tab => <button key={tab} type="button" role="menuitemcheckbox" tabIndex={-1}
              aria-checked={profileWidget.tabs.includes(tab)} onClick={() => changeProfileWidget(current => ({
                ...current, tabs: current.tabs.includes(tab) ? current.tabs.filter(item => item !== tab) : [...current.tabs, tab],
              }))}>{tab}</button>)}
          </div>
        </> : <>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { selection.start(); setOptions(undefined); }}>Select</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
            const id = 'separator:' + crypto.randomUUID();
            addedSeparator.current = id;
            void editPreferences(current => {
              const next = savedLayout(current);
              const column = next.find(items => items.length < METRIC_COLUMN_ROW_LIMIT);
              if (column) column.unshift(id);
              else addMetric(next, id);
              return { metricLayout: next };
            });
            setOptions(undefined);
            setCustomize(null);
          }}>Add separator</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => setWidgetOptions(true)}>Widgets</button>
        </>}
      </ActionMenu>}
      {selection.active && <BulkActions count={selection.ids.size} onExit={selection.exit} actions={(['Show', 'Hide'] as const).map(label => ({
        label, run: () => {
          updateVisibility(selection.ids, label === 'Show');
          selection.exit();
        },
      }))} />}
      {!search && !selection.active && <MetricsProfiles data={data} update={update} metricLabels={allMetricLabels} selected={selected} symbol={symbol}
        onChoose={chooseTemplate} editor={templateEditor} closeEditor={() => setTemplateEditor(undefined)} onClassChange={() => setManualTemplate(undefined)} />}
      {(!search || shownTables.length > 0) && <MetricGroup name="Default" expanded={Boolean(search) || !closed.includes('Default')}
        toggle={() => toggleGroup('Default')}>
        <MetricGroup name="Results" expanded={Boolean(search) || !closed.includes('Results')} toggle={() => toggleGroup('Results')}>
          {selection.active ? shownTables.map(table => <button key={table} type="button" role="menuitemcheckbox"
            aria-checked={selection.ids.has(table)} tabIndex={-1} onClick={() => selection.toggle(table)}>{table}</button>)
            : <>
              {!search && <button type="button" role="menuitem" tabIndex={-1} aria-expanded={resultsOpen}
                onClick={() => setResultsOpen(open => !open)}>Results table</button>}
              {(search || resultsOpen) && <div className="metric-result-options">
                {shownTables.map(table => <button key={table} type="button" role="menuitemcheckbox" tabIndex={-1}
                  aria-checked={resultTables.includes(table)} onClick={() => toggleResultTable(table)}>{resultTableNames[table]}</button>)}
              </div>}
            </>}
        </MetricGroup>
        {!search && allMetricLabels.map(label => {
          const key = fieldKey(label);
          return <button key={key} type="button" tabIndex={-1}
            role={selection.active ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={selection.active ? selection.ids.has(key) : undefined}
            onClick={() => selection.active ? selection.toggle(key) : updateVisibility([key], true, true)}>{label}</button>;
        })}
      </MetricGroup>}
      <MetricCatalogPicker symbol={symbol} search={search}
        closed={closed} toggle={toggleGroup} hasResults={Boolean(shownTables.length)}
        visible={new Set(comparisonLabels.map(fieldKey))}
        fundamentals={symbol ? { ...extraValues[symbol], ...data.fundamentals?.[symbol] } : undefined}
        selected={selection.active ? selection.ids : undefined}
        onChoose={key => selection.active ? selection.toggle(key) : updateVisibility([key], true, true)} />
    </ActionMenu>}

    <div className="metrics-panel-sections" data-resized={resized || undefined}>
      {resultGroup(above, 'above')}
      {metricsIndex >= 0 && renderRows([panelRows[metricsIndex]])}
      {resultGroup(below, 'below')}
    </div>
    {comparisons.length > 1 && <div className="market-metrics-scroll">
      <table className="metrics-comparison" aria-label="Metrics comparison">
        <thead><tr><th scope="col">Metric</th>{comparisons.map(ticker => <th scope="col" key={ticker}>{ticker}</th>)}</tr></thead>
        <tbody>{comparisonLabels.map(label =>
          <tr key={label}><th scope="row">{displayMetricName(label)}</th>{comparisons.map(ticker =>
            <td key={ticker}>{displayMetricValue(ticker, label)}</td>)}</tr>)}</tbody>
      </table>
    </div>}
    {metricMenu && <ActionMenu {...metricMenu} label="Metric actions" onClose={() => setMetricMenu(undefined)}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        removeMetric(metricMenu.id);
        setMetricMenu(undefined);
      }}>Remove metric</button>
    </ActionMenu>}
  </div>;
}

function ResultsTable({ table, results, dragHandle }: {
  table: MetricResultTable; results?: FinancialResult[]; dragHandle: ComponentProps<'thead'>;
}) {
  const annual = table === 'Annual results';
  const lastYear = new Date().getFullYear() - 1;
  const limit = annual ? 7 : 9;
  return <table className="market-quarterly" aria-label={table}>
    <thead {...dragHandle}><tr>{[annual ? 'Year' : 'Quarter', 'EPS', '% Chg', 'Sales (B)', '% Chg'].map((label, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
    <tbody>{Array.from({ length: limit }, (_, index) => {
      const row = results?.[index];
      const estimate = row?.estimated ?? (!annual && index >= 7);
      return <tr key={index} data-estimated={estimate || undefined}>
        <td>{row?.period ?? (annual ? String(lastYear - index) : '—')}{estimate && <> <abbr title="Estimate">E</abbr></>}</td>
        <td>{row?.eps === undefined ? '—' : number.format(row.eps)}</td>
        <GrowthCell change={row?.epsChange} />
        <td>{row?.sales === undefined ? '—' : number.format(row.sales)}</td>
        <GrowthCell change={row?.salesChange} />
      </tr>;
    })}</tbody>
  </table>;
}

function CompanyProfile({ symbol, company, tabs }: { symbol: string | null; company?: CompanyData; tabs: readonly CompanyProfileTab[] }) {
  const [open, setOpen] = useState(false);
  const [selectedTab, setSelectedTab] = useState<CompanyProfileTab>();
  const tab = selectedTab && tabs.includes(selectedTab) ? selectedTab : tabs[0];
  const id = useId();
  const fundCounts = Object.entries(company?.fundCounts ?? {}).sort(([a], [b]) => b.localeCompare(a)).slice(0, 5);
  const unavailable = symbol ? 'Profile unavailable for this asset.' : 'Select an asset in the Watchlist.';
  const websites = company?.websites?.filter(site => {
    const url = URL.parse(site);
    return url?.protocol === 'https:' || url?.protocol === 'http:';
  }) ?? [];

  return <div className="fundamentals-profile" onMouseEnter={() => { setSelectedTab(undefined); setOpen(true); }}
    onMouseLeave={event => { if (!event.currentTarget.matches(':focus-within')) setOpen(false); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
    <button type="button" className="fundamentals-profile-icon" aria-label="Company profile" aria-expanded={open} aria-controls={id}
      onClick={() => { if (!open) setSelectedTab(undefined); setOpen(true); }}>👤</button>
    {open && <div id={id} className="fundamentals-profile-popover" aria-label="Company information">
      {tabs.length ? <div className="fundamentals-profile-tabs" role="group" aria-label="Profile sections">
        {tabs.map(label => <button key={label} type="button" aria-pressed={tab === label}
          onClick={() => setSelectedTab(label)}>{label}</button>)}
      </div> : <p>No profile tabs enabled.</p>}
      {tab === 'History' && (company?.history || company?.ceo || websites.length ? <>
        {company?.history && <p>{company.history}</p>}
        {company?.ceo && <p><strong>CEO</strong> {company.ceo}</p>}
        {websites.length > 0 && <ul className="fundamentals-profile-websites">{websites.map(site =>
          <li key={site}><a href={site} target="_blank" rel="noreferrer">{site}</a></li>)}</ul>}
      </> : <p>{unavailable}</p>)}
      {tab === 'No. of Funds' && (fundCounts.length ? <dl className="fundamentals-fund-counts">{fundCounts.map(([date, count]) =>
        <div key={date}><dt><time dateTime={date}>{date}</time></dt><dd>{count.toLocaleString('en-US')}</dd></div>)}</dl>
        : <p>{symbol ? 'No fund history available.' : unavailable}</p>)}
      {tab === 'Partnerships' && <p>{company?.partnerships || unavailable}</p>}
    </div>}
  </div>;
}
