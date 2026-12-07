import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ActionMenu, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { industryLevels, INDUSTRY_LEVELS, industryMembers, industryPeriods, INDUSTRY_PERIODS, industryRows } from './industryRanks.ts';
import type { IndustryPeriod, IndustryRanksSettings, IndustryRow } from './industryRanks.ts';
import { previewIndustryHistory, previewIndustryMoves } from './industryRanksPreview.ts';
import { FlagIcon, FlagPalette } from './MarketFlags.tsx';
import { setWatchFlag } from './marketData.ts';
import type { MarketData, UpdateMarket, WatchFlag } from './marketData.ts';
import { PREVIEW_STAGE_COMPANIES } from './marketPreview.ts';
import { rankPerformance } from './performanceChart.ts';
import { PerformanceRows } from './PerformanceChart.tsx';
import { normalizeSearch, SearchField } from './SearchField.tsx';

type RankProps = { data: MarketData; settings: IndustryRanksSettings; onSettings: (settings: IndustryRanksSettings) => void };

function industrySource(data: MarketData) {
  return data.industryRankHistory
    ? { history: data.industryRankHistory, quotes: data.watchMetrics, companies: data.companies ?? {}, preview: false }
    : { history: previewIndustryHistory, quotes: previewIndustryMoves, companies: PREVIEW_STAGE_COMPANIES, preview: true };
}

const modes = { rank: 'Rank', change: 'Rank Change' } as const;
const modeChoices = Object.keys(modes) as (keyof typeof modes)[];
const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero' });

export function IndustryRanksToolbar({ data, settings, onSettings }: RankProps) {
  const [menu, setMenu] = useState<{ anchor: HTMLButtonElement; kind: 'level' | 'mode' | 'columns' }>();
  const { companies, history } = industrySource(data);
  const count = new Set([
    ...industryMembers(companies, settings.level).keys(), ...Object.keys(history.current[settings.level] ?? {}),
  ]).size;
  const close = () => setMenu(undefined);
  const controls = [
    { kind: 'level', text: INDUSTRY_LEVELS[settings.level], label: 'Classification level' },
    { kind: 'columns', text: 'Columns', label: 'Time frame columns' },
    { kind: 'mode', text: modes[settings.mode], label: 'Sort by' },
  ] as const;
  return <div className="industry-ranks-toolbar">
    {controls.map(({ kind, text, label }) => <button key={kind} type="button" className="market-compact-button" data-control={kind}
      aria-label={label + ': ' + text + (kind === 'level' ? ' (' + count + ')' : '')} title={label}
      aria-haspopup="menu" aria-expanded={menu?.kind === kind}
      onClick={event => menu?.kind === kind ? close() : setMenu({ kind, anchor: event.currentTarget })}>
      {kind === 'columns' && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11v9h-11zM6 3.5v9m4-9v9" /></svg>}
      <span className="industry-control-label">{text}</span>
      {kind === 'level' && <span className="industry-level-count">({count})</span>}
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
    </button>)}
    {menu && <ActionMenu key={menu.kind} anchor={menu.anchor} alignEnd={menu.kind !== 'level'}
      label={controls.find(control => control.kind === menu.kind)?.label ?? 'Industry Ranks options'}
      dialog={menu.kind === 'columns'} onClose={close}>
      {menu.kind === 'level' && industryLevels.map(level =>
        <button type="button" key={level} role="menuitemradio" aria-checked={settings.level === level} onClick={() => {
          onSettings({ ...settings, level }); close();
        }}>{INDUSTRY_LEVELS[level]}</button>)}
      {menu.kind === 'mode' && modeChoices.map(mode =>
        <button type="button" key={mode} role="menuitemradio" aria-checked={settings.mode === mode} onClick={() => {
          onSettings({ ...settings, mode }); close();
        }}>{modes[mode]}</button>)}
      {menu.kind === 'columns' && <div className="industry-columns-picker">
        {industryPeriods.map(period => <label key={period}>
          <input type="checkbox" checked={settings.columns.includes(period)} onChange={event => {
            const columns = event.target.checked ? [...settings.columns, period] : settings.columns.filter(value => value !== period);
            const sort = columns.includes(settings.sort) ? settings.sort : industryPeriods.find(value => columns.includes(value)) ?? settings.sort;
            onSettings({ ...settings, columns, sort });
          }} />
          {INDUSTRY_PERIODS[period]}
        </label>)}
      </div>}
    </ActionMenu>}
  </div>;
}

function RankValue({ cell }: { cell?: IndustryRow['cells'][IndustryPeriod] }) {
  if (!cell) return <span className="industry-rank-missing">—</span>;
  const fraction = cell.total > 1 ? (cell.rank - 1) / (cell.total - 1) : .5;
  return <span className="industry-rank-value" data-tone={fraction <= 1 / 3 ? 'up' : fraction >= 2 / 3 ? 'down' : undefined}>
    {cell.rank}
    {!!cell.change && <sup data-tone={cell.change > 0 ? 'up' : 'down'} title={signed.format(cell.change) + ' places'}>
      {signed.format(cell.change)}
    </sup>}
  </span>;
}

export function IndustryRanks({ data, settings, onSettings, selected, selectSymbol, update }: RankProps & {
  selected: string | null;
  selectSymbol: (ticker: string) => void;
  update: UpdateMarket;
}) {
  const [group, setGroup] = useState<string>();
  const table = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(0);
  useLayoutEffect(() => {
    if (!group && table.current) table.current.scrollTop = scrollTop.current;
  }, [group]);
  const { companies, history, quotes, preview } = industrySource(data);
  const rows = useMemo(() => industryRows(companies, history, settings), [companies, history, settings]);
  const columns = industryPeriods.filter(period => settings.columns.includes(period));
  const open = rows.find(row => row.name === group);
  if (open) return <IndustryMembers row={open} quotes={quotes} data={data} selected={selected} preview={preview}
    selectSymbol={selectSymbol} update={update} onBack={() => setGroup(undefined)} />;

  return <section className="industry-ranks" aria-label="Industry Ranks">
    <div className="industry-ranks-table" ref={table} style={{ '--industry-period-count': columns.length } as CSSProperties}>
      <table>
        <colgroup><col />{columns.map(period => <col key={period} className="industry-period-column" />)}
          <col className="industry-stocks-column" /></colgroup>
        <thead><tr>
          <th scope="col">Name</th>
          {columns.map(period => <th key={period} scope="col"
            aria-sort={settings.sort === period ? settings.mode === 'rank' ? 'ascending' : 'descending' : 'none'}>
            <button type="button" aria-label={INDUSTRY_PERIODS[period]} title={INDUSTRY_PERIODS[period]}
              onClick={() => onSettings({ ...settings, sort: period })}>
              {period}{settings.sort === period && <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="m3 4.5 3 3 3-3" /></svg>}
            </button>
          </th>)}
          <th scope="col">Stocks</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.name} onClick={() => {
          scrollTop.current = table.current?.scrollTop ?? 0;
          setGroup(row.name);
        }}>
          <td><button type="button" title={row.name}>{row.name}</button></td>
          {columns.map(period => <td key={period}><RankValue cell={row.cells[period]} /></td>)}
          <td>{row.symbols.length}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="empty-list">No classifications available.</p>}
    </div>
    {preview && <footer>Demo · Average return</footer>}
  </section>;
}

type AssetMenu = MenuAnchor<HTMLElement> & { ticker: string; add?: boolean };
function IndustryMembers({ row, quotes, data, selected, preview, selectSymbol, update, onBack }: {
  row: IndustryRow; quotes: MarketData['watchMetrics']; data: MarketData; selected: string | null; preview: boolean;
  selectSymbol: (ticker: string) => void; update: UpdateMarket; onBack: () => void;
}) {
  const rows = useMemo(() => rankPerformance(row.symbols, quotes, { source: row.name, field: 'PCT_D', direction: 'descending' }),
    [row.symbols, row.name, quotes]);
  const [menu, setMenu] = useState<AssetMenu>();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const open = (ticker: string, anchor: MenuAnchor<HTMLElement>) => {
    setQuery(''); setStatus(''); setMenu({ ...anchor, ticker });
  };
  const names = data.lists.filter(list => !list.flag && !list.screen && normalizeSearch(list.name).includes(normalizeSearch(query)));

  function setFlag(ticker: string, color?: WatchFlag) {
    void update(current => setWatchFlag(current, ticker, color));
    setMenu(undefined);
  }

  async function add(ticker: string, listId?: string) {
    const name = query.trim();
    const id = listId ?? crypto.randomUUID();
    const saved = await update(current => {
      if (!listId) {
        if (!name || current.lists.some(list => normalizeSearch(list.name) === normalizeSearch(name))) return current;
        const folderId = current.folders.some(folder => folder.id === 'my-watchlists') ? 'my-watchlists' : null;
        return { ...current, lists: [...current.lists, { id, name, folderId, symbols: [ticker] }] };
      }
      const list = current.lists.find(item => item.id === id);
      if (!list || list.flag || list.screen) return current;
      if (list.symbols.includes(ticker)) return current;
      return { ...current, lists: current.lists.map(item => item === list ? { ...list, symbols: [...list.symbols, ticker] } : item) };
    });
    setStatus(saved ? 'Added to watchlist.' : 'Watchlist was not updated.');
    setMenu(undefined);
  }

  return <section className="performance-chart industry-rank-detail" aria-label={row.name}>
    <div className="industry-rank-detail-heading">
      <button type="button" className="market-compact-button" onClick={onBack} aria-label="Back to ranks">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m7 4-4 4 4 4M3 8h10" /></svg>
      </button>
      <strong title={row.name}>{row.name}</strong>
      <span>{row.symbols.length} {row.symbols.length === 1 ? 'stock' : 'stocks'}</span>
    </div>
    <div className="industry-rank-member-labels" aria-hidden="true"><span>Symbol</span><span>Price % Change Today</span></div>
    <PerformanceRows rows={rows} field="PCT_D" selected={selected} selectSymbol={selectSymbol}
      actions={ticker => <button type="button" className="market-compact-button market-plus industry-member-actions"
        aria-label={'Actions for ' + ticker} aria-haspopup="menu" aria-expanded={menu?.ticker === ticker} data-flag={data.flags?.[ticker]}
        onClick={event => open(ticker, { anchor: event.currentTarget })}
        {...contextMenuHandlers(anchor => open(ticker, anchor))}>{data.flags?.[ticker] ? <FlagIcon /> : '+'}</button>} />
    <footer><span>{rows.length} {rows.length === 1 ? 'result' : 'results'}</span>{preview && <span>Demo data</span>}<span role="status">{status}</span></footer>
    {menu && <ActionMenu key={menu.add ? 'watchlist' : 'actions'} anchor={menu.anchor} point={menu.point} alignEnd dialog={menu.add}
      label={menu.add ? 'Add to watchlist' : 'Actions for ' + menu.ticker} onClose={() => setMenu(undefined)} maxHeight={300}
      pinnedHeader={menu.add && <div className="picker-header industry-watch-search">
        <SearchField label="Search watchlists" placeholder="Search" value={query} onChange={value => setQuery(value.slice(0, 80))} />
      </div>}>
      {menu.add ? <>
        {names.map(list => <button type="button" key={list.id} onClick={() => void add(menu.ticker, list.id)}>{list.name}</button>)}
        <button type="button" disabled={!query.trim() || data.lists.some(list => normalizeSearch(list.name) === normalizeSearch(query))}
          onClick={() => void add(menu.ticker)}>Create Watchlist</button>
      </> : <>
        <FlagPalette value={data.flags?.[menu.ticker]} onSelect={color => setFlag(menu.ticker, color)} />
        {data.flags?.[menu.ticker] && <button type="button" role="menuitem" onClick={() => setFlag(menu.ticker)}>Clear Color</button>}
        <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, add: true })}>Add To</button>
        <button type="button" role="menuitem" onClick={async () => {
          try {
            await menu.anchor.ownerDocument.defaultView?.navigator.clipboard.writeText(menu.ticker);
            setStatus('Symbol copied.');
          } catch { setStatus('Could not copy the symbol.'); }
          setMenu(undefined);
        }}>Copy</button>
      </>}
    </ActionMenu>}
  </section>;
}
