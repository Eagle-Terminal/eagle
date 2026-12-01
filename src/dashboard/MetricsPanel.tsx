import { useId, useState } from 'react';
import { BulkActions, useMultiSelect } from '../MultiSelect.tsx';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import type { CompanyData, MarketData, UpdateMarket } from './marketData.ts';
import { previewFundamentals, previewQuarters, previewStock } from './marketPreview.ts';
import { filterMetricGroups, METRIC_GROUPS, MetricGroup } from './MetricGroups.tsx';
import { MetricsProfiles } from './MetricsProfiles.tsx';
import { activeMetricsTemplate, assetClasses, changeMetricsPreferences, metricsAssetClass, metricsPreferences } from './metricsProfilePreferences.ts';
import type { AssetClass, MetricsPreferences } from './metricsProfilePreferences.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

const metrics = [
  ['Composite Rating', 'EPS Rating', 'RS Rating', '3 Month RS', '6 Month RS', 'Group RS Rating', 'Acc/Dis Rating', 'SMR Rating',
    'U/D Vol Ratio', 'Alpha', 'Beta', 'Dividend Yield', 'Ex-Div Date', 'Shares in Float', 'Short Interest Float'],
  ['EPS Growth Rate', 'Earnings Surprise', 'Earnings Stability', 'Sales Growth Rate', 'PreTax Margin', 'Return on Equity',
    'Cash Flow', 'Debt', 'R&D', 'P/E', 'Forward P/E', 'Price Sales', 'Mutual Fund %', 'Short Interest'],
];
const resultsLabel = 'Quarterly results';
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
  const category = metricsAssetClass(data, symbol);
  const [manualTemplate, setManualTemplate] = useState<{ symbol: string | null; id?: string }>();
  const selected = manualTemplate?.symbol === symbol && (manualTemplate.id === undefined || data.metricsProfiles?.some(item => item.id === manualTemplate.id))
    ? manualTemplate.id : activeMetricsTemplate(data, symbol);
  const selection = useMultiSelect();
  const [options, setOptions] = useState<{ anchor: HTMLButtonElement; templates?: boolean }>();
  const [templateClass, setTemplateClass] = useState<AssetClass>('Stocks');
  const { hiddenFundamentals = [], closedMetricGroups = [], metricsAnnual: annual = false } = metricsPreferences(data, selected);
  const company = symbol ? data.companies?.[symbol] : undefined;
  function editPreferences(change: (preferences: MetricsPreferences) => MetricsPreferences) {
    return update(current => changeMetricsPreferences(current, selected, change));
  }
  const [customize, setCustomize] = useState<{ anchor: HTMLButtonElement; maxHeight: number } | null>(null);
  const [query, setQuery] = useState('');
  const search = normalizeSearch(query);
  const hiddenFields = hiddenFundamentals.map(metricLabel);
  const [resultsOpen, setResultsOpen] = useState(false);
  const lastYear = new Date().getFullYear() - 1;
  const annually = Array.from({ length: 7 }, (_, index) => ({ period: String(lastYear - index), epsChange: 13 - index, salesChange: 9 - index }));
  const stock = previewStock(symbol);
  const values = stock ? previewFundamentals(stock) : undefined;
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
          setResultsOpen(false);
          selection.exit();
          setCustomize(customize ? null : { anchor, maxHeight: Math.max(36, Math.round(panelHeight / 2)) });
        }}>Customize</button>
      <CompanyProfile key={symbol} symbol={symbol} company={company} />
    </div>
    {customize && <ActionMenu anchor={customize.anchor} maxHeight={customize.maxHeight} label="Customize Metrics" onClose={() => setCustomize(null)}
      pinnedHeader={<SearchField label="Search metrics" placeholder="Search" value={query} onChange={setQuery}>
        <MoreActionsButton label="Metrics selection options" expanded={Boolean(options)} onClick={event =>
          setOptions(options ? undefined : { anchor: event.currentTarget })} />
      </SearchField>}>
      {options && <ActionMenu anchor={options.anchor} alignEnd dialog={options.templates} label={options.templates ? 'Templates by asset class' : 'Metrics selection options'} onClose={() => setOptions(undefined)}>
        {!options.templates ? <>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { selection.start(); setOptions(undefined); }}>Select</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setTemplateClass(category ?? 'Stocks'); setOptions({ ...options, templates: true }); }}>Templates by asset class</button>
        </> : <div className="market-popup-editor">
          {symbol && <label>Asset class · {symbol}<select aria-label="Current asset class" value={category ?? ''} onChange={event => {
            const value = event.target.value as AssetClass | '';
            setManualTemplate(undefined);
            if (value) setTemplateClass(value);
            void update(current => {
              const assetClasses = { ...current.assetClasses };
              if (value) assetClasses[symbol] = value;
              else delete assetClasses[symbol];
              return { ...current, assetClasses };
            });
          }}><option value="">Unclassified</option>{assetClasses.map(item => <option key={item}>{item}</option>)}</select></label>}
          <label>Market<select aria-label="Template asset class" value={templateClass} onChange={event => setTemplateClass(event.target.value as AssetClass)}>
            {assetClasses.map(item => <option key={item}>{item}</option>)}
          </select></label>
          <label>Template<select aria-label="Default template for asset class"
            value={data.metricsClassTemplates?.[templateClass] === null ? 'default' : data.metricsClassTemplates?.[templateClass] ?? ''}
            onChange={event => {
              const value = event.target.value;
              setManualTemplate(undefined);
              void update(current => {
                const metricsClassTemplates = { ...current.metricsClassTemplates };
                if (value) metricsClassTemplates[templateClass] = value === 'default' ? null : value;
                else delete metricsClassTemplates[templateClass];
                return { ...current, metricsClassTemplates };
              });
            }}><option value="">Use active template</option><option value="default">Default</option>
            {data.metricsProfiles?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
        </div>}
      </ActionMenu>}
      {selection.active && <BulkActions count={selection.ids.size} onExit={selection.exit} actions={(['Show', 'Hide'] as const).map(label => ({
        label, run: () => {
          void editPreferences(current => {
            const hidden = new Set((current.hiddenFundamentals ?? []).map(metricLabel));
            for (const id of selection.ids) if (label === 'Show') hidden.delete(id); else hidden.add(id);
            return { hiddenFundamentals: [...hidden] };
          });
          selection.exit();
        },
      }))} />}
      {!search && !selection.active && <MetricsProfiles data={data} update={update} metricLabels={allMetricLabels} selected={selected}
        onChoose={id => setManualTemplate({ symbol, id })} />}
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
            : <button key={label} type="button" role="menuitemcheckbox" aria-checked={!hiddenFields.includes(label)}
                tabIndex={-1} onClick={() => void editPreferences(current => {
                  const saved = (current.hiddenFundamentals ?? []).map(metricLabel);
                  return { hiddenFundamentals: saved.includes(label) ? saved.filter(item => item !== label) : [...saved, label] };
                })}>{label}</button>)}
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
    {!hiddenFields.includes(resultsLabel) && <table className="market-quarterly" aria-label={annual ? 'Annual results' : resultsLabel}>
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
    {metrics.some(column => column.some(label => !hiddenFields.includes(label))) && <div className="market-metrics">{metrics.map((column, side) => <dl key={side}>
      {column.map((label, index) => !hiddenFields.includes(label) && <div key={label}><dt title={label}>{label}</dt><dd>{values?.[side][index] ?? '—'}</dd></div>)}
    </dl>)}</div>}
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
