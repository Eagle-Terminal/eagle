import { useId, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { UpdateMarket } from './marketData.ts';
import { marketStock } from './marketData.ts';
import { METRIC_GROUPS, MetricGroup } from './MetricGroups.tsx';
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
const metricGroups = METRIC_GROUPS.map((name, index) => ({ name, fields: groupFields[index] }));
const quarterly = [
  { period: 'Q4 2024', epsChange: 24, salesChange: 17.6 },
  { period: 'Q1 2025', epsChange: 16.8, salesChange: 15.4 },
  { period: 'Q2 2025', epsChange: 18.9, salesChange: 10.4 },
  { period: 'Q3 2025', epsChange: 11.5, salesChange: 10 },
  { period: 'Q4 2025', epsChange: 2.6, salesChange: 5 },
  { period: 'Q1 2026', epsChange: -7, salesChange: -2.2 },
  { period: 'Q2 2026', epsChange: -20.2, salesChange: -4 },
  { period: 'Q3 2026', epsChange: -27.7, salesChange: -7.3 },
  { period: 'Q4 2026', epsChange: -35.3, salesChange: -11.7, estimated: true },
  { period: 'Q1 2027', epsChange: -14.1, salesChange: 4.7, estimated: true },
];

const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const growth = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

function GrowthCell({ change }: { change?: number }) {
  const trend = change === undefined || change === 0 ? undefined : change > 0 ? 'up' : 'down';
  return <td data-trend={trend}>{change === undefined ? '—' : growth.format(change / 100)}</td>;
}

export function MetricsPanel({ symbol, hidden, annual, closedGroups, update }: { symbol: string | null; hidden: string[]; annual: boolean; closedGroups: readonly string[]; update: UpdateMarket }) {
  const [customize, setCustomize] = useState<{ anchor: HTMLButtonElement; maxHeight: number } | null>(null);
  const [query, setQuery] = useState('');
  const search = normalizeSearch(query);
  const hiddenFields = hidden.map(metricLabel);
  const [resultsOpen, setResultsOpen] = useState(false);
  const lastYear = new Date().getFullYear() - 1;
  const annually = Array.from({ length: 8 }, (_, index) => ({ period: String(lastYear - index), epsChange: 13 - index, salesChange: 9 - index }));
  const shownGroups = metricGroups.map(group => ({ ...group, fields: normalizeSearch(group.name).includes(search)
    ? group.fields : group.fields.filter(label => normalizeSearch(label === resultsLabel ? 'Results table ' + label : label).includes(search)) })).filter(group => group.fields.length);
  const stock = symbol ? marketStock(symbol) : undefined;
  const values = stock ? [
    [stock.rating, stock.rating - 4, stock.rating + 3, stock.rating - 6, stock.rating - 8, stock.rating + 1, 'B', 'A',
      '1,14', '0,8', '1,2', '1,5%', '—', '52 M', '3,2%'],
    ['12,4%', '4,6%', 'B', '8,2%', '16,8%', '14,2%', '0,42 B', '1,7 B', '0,12 B', '24,6', '22,4', '3,2', '18,1%', '2,1 M'],
  ] : undefined;

  return <div className="market-fundamentals">
    <div className="fundamentals-tools">
      <button type="button" className="folder-link" aria-haspopup="menu" aria-expanded={Boolean(customize)}
        onClick={event => {
          const anchor = event.currentTarget;
          const panelHeight = anchor.closest('.grid-panel')?.getBoundingClientRect().height || 320;
          setQuery('');
          setResultsOpen(false);
          setCustomize(customize ? null : { anchor, maxHeight: Math.max(36, Math.round(panelHeight / 2)) });
        }}>Customize</button>
      <CompanyProfile key={symbol} symbol={symbol} />
    </div>
    {customize && <ActionMenu anchor={customize.anchor} maxHeight={customize.maxHeight} label="Customize Metrics" onClose={() => setCustomize(null)}
      pinnedHeader={<SearchField label="Search metrics" value={query} onChange={setQuery} />}>
      {!shownGroups.length && <p className="empty-list">No metrics found.</p>}
      {shownGroups.map(({ name, fields }) => {
        const expanded = Boolean(search) || !closedGroups.includes(name);
        return <MetricGroup key={name} name={name} expanded={expanded} toggle={() => {
          if (search) setQuery('');
          else void update(current => {
            const saved = current.closedMetricGroups ?? [];
            return { ...current, closedMetricGroups: saved.includes(name) ? saved.filter(group => group !== name) : [...saved, name] };
          });
        }}>
          {fields.map(label => label === resultsLabel
            ? <button key={label} type="button" role="menuitem" tabIndex={-1} aria-expanded={resultsOpen}
                onClick={() => setResultsOpen(open => !open)}>Results table</button>
            : <button key={label} type="button" role="menuitemcheckbox" aria-checked={!hiddenFields.includes(label)}
                tabIndex={-1} onClick={() => void update(current => {
                  const saved = (current.hiddenFundamentals ?? []).map(metricLabel);
                  return { ...current, hiddenFundamentals: saved.includes(label) ? saved.filter(item => item !== label) : [...saved, label] };
                })}>{label}</button>)}
          {resultsOpen && fields.includes(resultsLabel) && <div className="metric-result-options">
            {[false, true].map(yearly => <button key={String(yearly)} type="button" role="menuitemradio" tabIndex={-1}
              aria-checked={!hiddenFields.includes(resultsLabel) && annual === yearly} onClick={() => void update(current => ({
                ...current, metricsAnnual: yearly,
                hiddenFundamentals: current.hiddenFundamentals?.map(metricLabel).filter(label => label !== resultsLabel),
              }))}>{yearly ? 'Annual' : 'Quarter'}</button>)}
            {!hiddenFields.includes(resultsLabel) && <button type="button" role="menuitem" tabIndex={-1}
              onClick={() => void update(current => ({
                ...current, hiddenFundamentals: [...new Set([...(current.hiddenFundamentals ?? []).map(metricLabel), resultsLabel])],
              }))}>Hide results table</button>}
          </div>}
        </MetricGroup>;
      })}
    </ActionMenu>}
    {!hiddenFields.includes(resultsLabel) && <table className="market-quarterly" aria-label={annual ? 'Annual results' : resultsLabel}>
      <thead><tr>{[annual ? 'Year' : 'Quarter', 'EPS', '% Chg', 'Sales (B)', '% Chg'].map((label, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
      <tbody>{(annual ? annually : quarterly).map(({ period, epsChange, salesChange, ...result }, index) => {
        const estimated = 'estimated' in result && result.estimated === true;
        const factor = annual ? 4 : 1;
        return <tr key={period} data-estimated={estimated || undefined}>
          <td>{stock || annual ? <>{period}{estimated && <> <abbr title="Estimate">E</abbr></>}</> : '—'}</td>
          <td>{stock ? number.format((stock.rating / 30 - index * 0.16) * factor) : '—'}</td>
          <GrowthCell change={stock ? epsChange : undefined} />
          <td>{stock ? number.format((4.5 - index * 0.18) * factor) : '—'}</td>
          <GrowthCell change={stock ? salesChange : undefined} />
        </tr>;
      })}</tbody>
    </table>}
    <div className="market-metrics">{metrics.map((column, side) => <dl key={side}>
      {column.map((label, index) => !hiddenFields.includes(label) && <div key={label}><dt title={label}>{label}</dt><dd>{values?.[side][index] ?? '—'}</dd></div>)}
    </dl>)}</div>
  </div>;
}

const profileTabs = ['History', 'CEO', 'Partnerships'] as const;
const profiles: Record<string, [string, string, string]> = {
  ORBX: ['The company started by developing satellite components and now supplies systems for orbital missions.', 'Clara Mendes leads the aerospace expansion strategy.', 'Atlas Orbital and Vega Systems work together on satellite integration projects.'],
  NRTX: ['The company began as a circuit lab and now designs chips for industrial equipment.', 'Rafael Monteiro leads product development and industrial expansion.', 'Silica Labs and Delta Foundry develop circuits together.'],
  LUMA: ['The company began with commercial solar projects and expanded into energy storage systems.', 'Luiza Vieira leads its clean energy expansion projects.', 'Sol Norte and Atlas Grid develop storage systems together.'],
  VYRA: ['The company began by building local networks and now maintains regional infrastructure corridors.', 'Miguel Dias leads deployment and operations projects.', 'Rota Nova and Atlas Grid participate in expansion projects.'],
  QORA: ['The company built tools for operations teams and expanded into enterprise software.', 'Isabela Reis leads platform development.', 'Delta Cloud and Nexo Data collaborate on integrations.'],
  VELX: ['The company started by automating assembly lines and now develops robots for factories and logistics centers.', 'Pedro Lopes leads industrial robotics.', 'Nexo Automation and Rota Nova collaborate on logistics projects.'],
};

function CompanyProfile({ symbol }: { symbol: string | null }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(0);
  const id = useId();
  const profile = symbol ? profiles[symbol] : undefined;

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
      <p>{profile?.[tab] ?? (symbol ? 'Profile unavailable for this asset.' : 'Select an asset in the Watchlist.')}</p>
      {profile && <small>{symbol} · Sample data</small>}
    </div>}
  </div>;
}
