import { useId, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MarketData } from './marketData.ts';
import { marketStock } from './marketData.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

export type UpdateMarket = (update: (current: MarketData) => MarketData) => Promise<boolean>;

const metrics = [
  ['Composite Rating', 'EPS Rating', 'RS Rating', '3 Month RS', '6 Month RS', 'Group RS Rating', 'Acc/Dis Rating', 'SMR Rating',
    'U/D Vol Ratio', 'Alpha', 'Beta', 'Dividend Yield', 'Ex-Div Date', 'Shares in Float', 'Short Interest Float'],
  ['EPS Growth Rate', 'Earnings Surprise', 'Earnings Stability', 'Sales Growth Rate', 'PreTax Margin', 'Return on Equity',
    'Cash Flow', 'Debt', 'R&D', 'P/E', 'Forward P/E', 'Price Sales', 'Mutual Fund %', 'Short Interest'],
];
const legacyResults = 'Resultados trimestrais';
const resultsLabel = 'Quarterly results';
const metricGroups = [
  { name: 'Results', fields: [resultsLabel] },
  { name: 'Ratings and relative strength', fields: metrics[0].slice(0, 8) },
  { name: 'Shares and dividends', fields: metrics[0].slice(8) },
  { name: 'Growth and profitability', fields: metrics[1].slice(0, 7) },
  { name: 'Balance sheet and valuation', fields: metrics[1].slice(7) },
];
const quarterly = ['Q3 2026', 'Q2 2026', 'Q1 2026', 'Q4 2025', 'Q3 2025', 'Q2 2025', 'Q1 2025', 'Q4 2024'];
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

export function FundamentalsPanel({ symbol, hidden, annual, update }: { symbol: string | null; hidden: string[]; annual: boolean; update: UpdateMarket }) {
  const [customize, setCustomize] = useState<{ anchor: HTMLButtonElement; maxHeight: number } | null>(null);
  const [query, setQuery] = useState('');
  const search = normalizeSearch(query);
  const hiddenFields = hidden.map(label => label === legacyResults ? resultsLabel : label);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const shownGroups = metricGroups.map(group => ({ ...group, fields: normalizeSearch(group.name).includes(search)
    ? group.fields : group.fields.filter(label => normalizeSearch(label).includes(search)) })).filter(group => group.fields.length);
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
          setOpenGroups([]);
          setCustomize(customize ? null : { anchor, maxHeight: Math.max(36, Math.round(panelHeight / 2)) });
        }}>Customize</button>
      <CompanyProfile key={symbol} symbol={symbol} />
    </div>
    {customize && <ActionMenu anchor={customize.anchor} maxHeight={customize.maxHeight} label="Customize Metrics" onClose={() => setCustomize(null)}
      pinnedHeader={<SearchField label="Search metrics" value={query} onChange={setQuery} />}>
      {!shownGroups.length && <p className="empty-list">No metrics found.</p>}
      {shownGroups.map(({ name, fields }) => {
        const expanded = Boolean(search) || openGroups.includes(name);
        return <div key={name} role="group" aria-label={name}>
          <div className="section-heading apps-section-heading"><button type="button" role="menuitem" tabIndex={-1} aria-expanded={expanded}
            onClick={() => {
              if (search) { setQuery(''); setOpenGroups([name]); }
              else setOpenGroups(current => expanded ? current.filter(id => id !== name) : [...current, name]);
            }}>{name}<span aria-hidden="true">{expanded ? '▾' : '▸'}</span></button></div>
          {expanded && fields.map(label => <button key={label} type="button" role="menuitemcheckbox"
            aria-checked={!hiddenFields.includes(label)} tabIndex={-1} onClick={() => void update(current => {
              const saved = (current.hiddenFundamentals ?? []).map(item => item === legacyResults ? resultsLabel : item);
              const hiddenFundamentals = saved.includes(label) ? saved.filter(item => item !== label) : [...saved, label];
              return { ...current, hiddenFundamentals };
            })}>{label === resultsLabel ? 'Results table' : label}</button>)}
          {expanded && name === 'Results' && [false, true].map(yearly => <button key={String(yearly)} type="button" role="menuitemradio"
            aria-checked={annual === yearly} tabIndex={-1} onClick={() => void update(current => ({ ...current, metricsAnnual: yearly }))}>
            {yearly ? 'Annual' : 'Quarter'}
          </button>)}
        </div>;
      })}
    </ActionMenu>}
    {!hiddenFields.includes(resultsLabel) && <table className="market-quarterly" aria-label={annual ? 'Annual results' : resultsLabel}>
      <thead><tr>{[annual ? 'Year' : 'Quarter', 'EPS', '% Chg', 'Sales (B)', '% Chg'].map((label, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
      <tbody>{(annual ? ['2025', '2024', '2023'] : quarterly).map((quarter, index) => {
        const factor = annual ? 4 : 1;
        const cells = [quarter, number.format(((stock?.rating ?? 0) / 30 - index * 0.16) * factor), `${13 - index}%`, number.format((4.5 - index * 0.18) * factor), `${9 - index}%`];
        return <tr key={quarter}>{cells.map((value, cell) => <td key={cell}>{stock ? value : '—'}</td>)}</tr>;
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
