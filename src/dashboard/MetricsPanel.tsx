import { useWatchDrag } from './watchDrag.ts';
import { MetricSeparator } from './MetricSeparator.tsx';
import { useId, useState } from 'react';
import { BulkActions, useMultiSelect } from '../MultiSelect.tsx';
import { ActionMenu, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { CSSProperties } from 'react';
import type { CompanyData, MarketData, UpdateMarket } from './marketData.ts';
import { previewFundamentals, previewQuarters, previewStock } from './marketPreview.ts';
import { filterMetricGroups, METRIC_GROUPS, MetricGroup } from './MetricGroups.tsx';
import { MetricsProfiles } from './MetricsProfiles.tsx';
import { activeMetricsTemplate, changeMetricsPreferences, METRIC_COLUMN_LIMIT, METRIC_COLUMN_ROW_LIMIT, METRICS_PROFILE_LIMIT, metricsPreferences } from './metricsProfilePreferences.ts';
import type { MetricsPreferences } from './metricsProfilePreferences.ts';
import { PickerHeader } from './PickerHeader.tsx';
import { normalizeSearch } from './SearchField.tsx';

const metrics = [
  ['Composite Rating', 'EPS Rating', 'RS Rating', '3 Month RS', '6 Month RS', 'Group RS Rating', 'Acc/Dis Rating', 'SMR Rating',
    'U/D Vol Ratio', 'Alpha', 'Beta', 'Dividend Yield', 'Ex-Div Date', 'Shares in Float', 'Short Interest Float'],
  ['EPS Growth Rate', 'Earnings Surprise', 'Earnings Stability', 'Sales Growth Rate', 'PreTax Margin', 'Return on Equity',
    'Cash Flow', 'Debt', 'R&D', 'P/E', 'Forward P/E', 'Price Sales', 'Mutual Fund %', 'Short Interest'],
];
const resultsLabel = 'Quarterly results';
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
const metricLabel = (label: string) => label === 'Resultados trimestrais' ? resultsLabel : label;
const groupFields = [[resultsLabel], metrics[0].slice(0, 8), metrics[0].slice(8), metrics[1].slice(0, 7), metrics[1].slice(7)];
const allMetricLabels = groupFields.flat();
const metricGroups = METRIC_GROUPS.map((name, index) => ({ name, fields: groupFields[index] }));
const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const growth = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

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
  const [templateEditor, setTemplateEditor] = useState<'create' | 'class'>();
  const drag = useWatchDrag();
  const { metricLayout, metricDividerStyles, hiddenFundamentals = [], closedMetricGroups = [], metricsAnnual: annual = false } = metricsPreferences(data, selected);
  const company = symbol ? data.companies?.[symbol] : undefined;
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
  const hiddenFields = hiddenFundamentals.map(metricLabel);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [metricMenu, setMetricMenu] = useState<(MenuAnchor<HTMLDivElement> & { id: string })>();
  const lastYear = new Date().getFullYear() - 1;
  const annually = Array.from({ length: 7 }, (_, index) => ({ period: String(lastYear - index), epsChange: 13 - index, salesChange: 9 - index }));
  const stock = previewStock(symbol);
  const values = stock ? previewFundamentals(stock) : undefined;
  const metricValues = new Map(metrics.flatMap((column, side) => column.map((label, index) => [label, values?.[side][index]] as const)));
  const layout = savedLayout({ metricLayout });
  const visibleLayout = layout.map(column => column.filter(id => !hiddenFields.includes(instanceLabel(id))));
  const canAddColumn = !!drag.source && layout.length < METRIC_COLUMN_LIMIT;
  const displayedColumns = canAddColumn ? [...visibleLayout, []] : visibleLayout;
  const showResults = !hiddenFields.includes(resultsLabel);
  const showMetrics = visibleLayout.some(column => column.length > 0);

  function addOrShow(labels: Iterable<string>, repeat = false) {
    void editPreferences(current => {
      const next = savedLayout(current);
      const hidden = new Set((current.hiddenFundamentals ?? []).map(metricLabel));
      const placed = new Set(next.flat().map(instanceLabel));
      for (const label of labels) {
        const wasHidden = hidden.delete(label);
        if (label !== resultsLabel && (!placed.has(label) || repeat && !wasHidden)) {
          addMetric(next, `metric:${label}:${crypto.randomUUID()}`);
        }
      }
      return { metricLayout: next, hiddenFundamentals: [...hidden] };
    });
  }

  function moveMetric(id: string, side: number, target?: string, after = false) {
    void editPreferences(current => {
      const saved = savedLayout(current);
      if (!saved.some(column => column.includes(id)) || side > saved.length || side >= METRIC_COLUMN_LIMIT) return {};
      const next = saved.map(column => column.filter(item => item !== id));
      const column = next[side] ?? (next[side] = []);
      if (column.length >= METRIC_COLUMN_ROW_LIMIT) return {};
      const index = target ? column.indexOf(target) : -1;
      column.splice(index < 0 ? column.length : index + Number(after), 0, id);
      return { metricLayout: compactLayout(next) };
    });
  }

  function removeMetric(id: string) {
    void editPreferences(current => {
      const metricDividerStyles = { ...current.metricDividerStyles };
      delete metricDividerStyles[id];
      return { metricLayout: compactLayout(savedLayout(current).map(column => column.filter(item => item !== id))), metricDividerStyles };
    });
  }
  const shownGroups = filterMetricGroups(metricGroups, (label, group) =>
    normalizeSearch(group).includes(search) ||
    normalizeSearch(label === resultsLabel ? 'Results table ' + label : label).includes(search));
  return <div className="market-fundamentals">
    <div className="fundamentals-tools">
      <button type="button" className="folder-link" aria-haspopup="menu" aria-expanded={Boolean(customize)}
        onClick={event => {
          const anchor = event.currentTarget;
          const panelHeight = anchor.closest('.grid-panel')?.getBoundingClientRect().height || 320;
          setQuery('');
          setTemplateEditor(undefined);
          setResultsOpen(false);
          selection.exit();
          setOptions(undefined);
          setCustomize(customize ? null : { anchor, maxHeight: Math.max(36, Math.round(panelHeight / 2)) });
        }}>Customize</button>
      <CompanyProfile key={symbol} symbol={symbol} company={company} />
    </div>
    {customize && <ActionMenu anchor={customize.anchor} maxHeight={customize.maxHeight} label="Customize Metrics" onClose={() => setCustomize(null)}
      pinnedHeader={<PickerHeader searchLabel="Search metrics" query={query} onSearch={setQuery}
        optionsLabel="Metrics selection options" options={options} openOptions={setOptions} favoriteLabel="Favorite Metrics templates"
        actions={search || selection.active ? [] : [
          { name: 'New template', expanded: templateEditor === 'create', disabled: (data.metricsProfiles?.length ?? 0) >= METRICS_PROFILE_LIMIT,
            open: () => setTemplateEditor(templateEditor === 'create' ? undefined : 'create') },
          { name: 'By asset class', expanded: templateEditor === 'class',
            open: () => setTemplateEditor(templateEditor === 'class' ? undefined : 'class') },
        ]}
        shortcuts={(search || selection.active ? [] : data.metricsProfiles ?? []).filter(profile => profile.pinned)
          .map(profile => ({ name: profile.name, selected: selected === profile.id, open: () => chooseTemplate(profile.id) }))} />}>
      {options && <ActionMenu anchor={options} alignEnd label="Metrics selection options" onClose={() => setOptions(undefined)}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => { selection.start(); setOptions(undefined); }}>Select</button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
          void editPreferences(current => {
            const next = savedLayout(current);
            addMetric(next, 'separator:' + crypto.randomUUID());
            return { metricLayout: next };
          });
          setOptions(undefined);
        }}>Add separator</button>
      </ActionMenu>}
      {selection.active && <BulkActions count={selection.ids.size} onExit={selection.exit} actions={(['Show', 'Hide'] as const).map(label => ({
        label, run: () => {
          if (label === 'Show') addOrShow(selection.ids);
          else void editPreferences(current => ({
            hiddenFundamentals: [...new Set([...(current.hiddenFundamentals ?? []).map(metricLabel), ...selection.ids])],
          }));
          selection.exit();
        },
      }))} />}
      {!search && !selection.active && <MetricsProfiles data={data} update={update} metricLabels={allMetricLabels} selected={selected} symbol={symbol}
        onChoose={chooseTemplate} editor={templateEditor} closeEditor={() => setTemplateEditor(undefined)} onClassChange={() => setManualTemplate(undefined)} />}
      {!shownGroups.length && <p className="empty-list">No metrics found.</p>}
      {shownGroups.map(({ name, fields }) => {
        const expanded = Boolean(search) || !closedMetricGroups.includes(name);
        return <MetricGroup key={name} name={name} expanded={expanded} toggle={() => {
          if (search) setQuery('');
          else void editPreferences(current => {
            const saved = current.closedMetricGroups ?? [];
            return { closedMetricGroups: saved.includes(name) ? saved.filter(group => group !== name) : [...saved, name] };
          });
        }}>
          {fields.map(label => selection.active ? <button key={label} type="button" role="menuitemcheckbox" aria-checked={selection.ids.has(label)}
            tabIndex={-1} onClick={() => selection.toggle(label)}>{label === resultsLabel ? 'Results table' : label}</button> : label === resultsLabel
            ? <button key={label} type="button" role="menuitem" tabIndex={-1} aria-expanded={resultsOpen}
                onClick={() => setResultsOpen(open => !open)}>Results table</button>
            : <button key={label} type="button" role="menuitem"
                tabIndex={-1} onClick={() => addOrShow([label], true)}>{label}</button>)}
          {!selection.active && resultsOpen && fields.includes(resultsLabel) && <div className="metric-result-options">
            {[false, true].map(yearly => <button key={String(yearly)} type="button" role="menuitemradio" tabIndex={-1}
              aria-checked={!hiddenFields.includes(resultsLabel) && annual === yearly} onClick={() => void editPreferences(current => ({
                metricsAnnual: yearly,
                hiddenFundamentals: current.hiddenFundamentals?.map(metricLabel).filter(label => label !== resultsLabel),
              }))}>{yearly ? 'Annual' : 'Quarter'}</button>)}
            {!hiddenFields.includes(resultsLabel) && <button type="button" role="menuitem" tabIndex={-1}
              onClick={() => void editPreferences(current => ({
                hiddenFundamentals: [...new Set([...(current.hiddenFundamentals ?? []).map(metricLabel), resultsLabel])],
              }))}>Hide results table</button>}
          </div>}
        </MetricGroup>;
      })}
    </ActionMenu>}
    {showResults && <table className="market-quarterly" aria-label={annual ? 'Annual results' : resultsLabel}>
      <thead><tr>{[annual ? 'Year' : 'Quarter', 'EPS', '% Chg', 'Sales (B)', '% Chg'].map((label, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
      <tbody>{(annual ? annually : previewQuarters).map(({ period, epsChange, salesChange, ...result }, index) => {
        const estimated = 'estimated' in result && result.estimated === true;
        const factor = annual ? 4 : 1;
        return <tr key={period} data-estimated={estimated || undefined}>
          <td>{stock || annual ? period : '—'}{estimated && <> <abbr title="Estimate">E</abbr></>}</td>
          <td>{stock ? number.format((stock.rating / 30 - index * 0.16) * factor) : '—'}</td>
          <GrowthCell change={stock ? epsChange : undefined} />
          <td>{stock ? number.format((4.5 - index * 0.18) * factor) : '—'}</td>
          <GrowthCell change={stock ? salesChange : undefined} />
        </tr>;
      })}</tbody>
    </table>}
    {showMetrics && <>
      {showResults && <hr className="metric-divider" />}
      <div className="market-metrics-scroll">
        <div className="market-metrics" style={{ '--metric-columns': displayedColumns.length } as CSSProperties}>
          {displayedColumns.map((column, side) => <dl key={side}
            {...drag.drop('metrics-column:' + side, source => source.kind === 'column', source => moveMetric(source.id, side))}>
            {column.map(id => {
              const divider = id.startsWith('separator:');
              const label = instanceLabel(id);
              return <div key={id} className={divider ? 'metric-divider-row' : undefined}
                {...(!divider && contextMenuHandlers<HTMLDivElement>(anchor => setMetricMenu({ ...anchor, id })))}
                {...drag.drag('column', id)}
                {...drag.drop(id, source => source.kind === 'column' && source.id !== id,
                  (source, position) => moveMetric(source.id, side, id, position === 'after'))}>
                {divider ? <MetricSeparator style={metricDividerStyles?.[id]} columnsAhead={layout.length - side}
                  save={style => editPreferences(current => ({
                    metricDividerStyles: { ...current.metricDividerStyles, [id]: style },
                  }))}
                  remove={() => removeMetric(id)} />
                  : <><dt title={label}>{label}</dt><dd>{metricValues.get(label) ?? '—'}</dd></>}
              </div>;
            })}
            {drag.source && !column.length && <span className="metric-drop-target">Drop metric here</span>}
          </dl>)}
        </div>
      </div>
    </>}
    {metricMenu && <ActionMenu {...metricMenu} label="Metric actions" onClose={() => setMetricMenu(undefined)}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        removeMetric(metricMenu.id);
        setMetricMenu(undefined);
      }}>Remove metric</button>
    </ActionMenu>}
  </div>;
}

const profileTabs = ['History', 'No. of Funds', 'Partnerships'] as const;
function CompanyProfile({ symbol, company }: { symbol: string | null; company?: CompanyData }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(0);
  const id = useId();
  const fundCounts = Object.entries(company?.fundCounts ?? {}).sort(([a], [b]) => b.localeCompare(a)).slice(0, 5);
  const unavailable = symbol ? 'Profile unavailable for this asset.' : 'Select an asset in the Watchlist.';
  const websites = company?.websites?.filter(site => {
    const url = URL.parse(site);
    return url?.protocol === 'https:' || url?.protocol === 'http:';
  }) ?? [];

  return <div className="fundamentals-profile" onMouseEnter={() => { setTab(0); setOpen(true); }}
    onMouseLeave={event => { if (!event.currentTarget.matches(':focus-within')) setOpen(false); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
    <button type="button" className="fundamentals-profile-icon" aria-label="Company profile" aria-expanded={open} aria-controls={id}
      onClick={() => { if (!open) setTab(0); setOpen(true); }}>👤</button>
    {open && <div id={id} className="fundamentals-profile-popover" aria-label="Company information">
      <div className="fundamentals-profile-tabs" role="group" aria-label="Profile sections">
        {profileTabs.map((label, index) => <button key={label} type="button" aria-pressed={tab === index}
          onClick={() => setTab(index)}>{label}</button>)}
      </div>
      {tab === 0 && (company?.history || company?.ceo || websites.length ? <>
        {company?.history && <p>{company.history}</p>}
        {company?.ceo && <p><strong>CEO</strong> {company.ceo}</p>}
        {websites.length > 0 && <ul className="fundamentals-profile-websites">{websites.map(site =>
          <li key={site}><a href={site} target="_blank" rel="noreferrer">{site}</a></li>)}</ul>}
      </> : <p>{unavailable}</p>)}
      {tab === 1 && (fundCounts.length ? <dl className="fundamentals-fund-counts">{fundCounts.map(([date, count]) =>
        <div key={date}><dt><time dateTime={date}>{date}</time></dt><dd>{count.toLocaleString('en-US')}</dd></div>)}</dl>
        : <p>{symbol ? 'No fund history available.' : unavailable}</p>)}
      {tab === 2 && <p>{company?.partnerships || unavailable}</p>}
      {previewStock(symbol) && <small>{symbol} · Sample data</small>}
    </div>}
  </div>;
}
