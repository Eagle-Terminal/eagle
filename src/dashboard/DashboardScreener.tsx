import { useMemo, useState } from 'react';
import { ActionMenu, contextMenuHandlers, MoreActionsButton } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { AssetAlertForm } from './AssetAlertForm.tsx';
import { MAX_SAVED_SCREENS, MAX_SCREEN_FILTERS, matchesScreen, SCREEN_OPERATORS, validDashboardScreens } from './dashboardScreener.ts';
import type { DashboardScreen, ScreenOperator } from './dashboardScreener.ts';
import { sortWatchSymbols, WATCH_FORMULA_FIELDS, watchColumnValue, watchFormulaValue, watchSymbolsFor } from './marketData.ts';
import type { MarketData, UpdateMarket, WatchColumn, WatchSort } from './marketData.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

const DEFAULT_COLUMNS: WatchColumn[] = [{ id: 'Ticker' }, { id: 'Sector' }, { id: 'Industry' }, { id: '%D' }];
const NO_SCREENS: DashboardScreen[] = [];
const FIELD_LABELS: Record<string, string> = {
  PRICE: 'Price', MA200: '200-day moving average', ADR: 'ADR', ATR: 'ATR', EPS: 'EPS', RS: 'Relative Strength',
  MARKET_CAP: 'Market Cap', PCT_D: 'Change %', PCT_WTD: 'Week-to-date %', DIVIDEND_YIELD: 'Dividend Yield',
};
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const matchesSearch = (name: string, query: string) => normalizeSearch(name).includes(normalizeSearch(query));

type FilterDraft = { field: string; operator: ScreenOperator; value: string };

function ScreenEditor({ data, screen, onSave }: {
  data: MarketData; screen?: DashboardScreen; onSave: (screen: DashboardScreen) => Promise<boolean>;
}) {
  const [name, setName] = useState(screen?.name ?? '');
  const [listId, setListId] = useState(screen?.listId ?? '');
  const [columnSet, setColumnSet] = useState(screen?.columnSet ?? '');
  const [match, setMatch] = useState(screen?.match ?? 'all');
  const [filters, setFilters] = useState<FilterDraft[]>(() => screen?.filters.map(filter => ({
    ...filter, value: String(filter.value),
  })) ?? []);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const fields = [...new Set([...WATCH_FORMULA_FIELDS.split(', '), ...Object.keys(data.customWatchMetrics ?? {})])];
  const canSave = !!name.trim() && filters.every(filter => filter.value.trim() && Number.isFinite(Number(filter.value)));
  function editFilter(index: number, patch: Partial<FilterDraft>) {
    setFilters(current => current.map((filter, i) => i === index ? { ...filter, ...patch } : filter));
  }
  return <form className="market-popup-editor dashboard-screen-editor" onSubmit={async event => {
    event.preventDefault();
    if (!canSave || saving) return;
    setSaving(true);
    setFailed(false);
    const saved = await onSave({
      id: screen?.id ?? crypto.randomUUID(), name: name.trim(), listId: listId || undefined,
      columnSet: columnSet || undefined, match, filters: filters.map(filter => ({ ...filter, value: Number(filter.value) })),
    });
    if (!saved) { setFailed(true); setSaving(false); }
  }}>
    <label>Name <input value={name} onChange={event => setName(event.target.value)} maxLength={80} required /></label>
    <label>Universe <select value={listId} onChange={event => setListId(event.target.value)}>
      <option value="">All Symbols</option>
      {listId && !data.lists.some(list => list.id === listId) && <option value={listId}>Watchlist unavailable</option>}
      {data.lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
    </select></label>
    <label>Column Set <select value={columnSet} onChange={event => setColumnSet(event.target.value)}>
      <option value="">Default</option>
      {columnSet && !data.columnTemplates?.some(template => template.name === columnSet) &&
        <option value={columnSet}>Column set unavailable</option>}
      {data.columnTemplates?.map(template => <option key={template.name}>{template.name}</option>)}
    </select></label>
    <label>Match <select value={match} onChange={event => setMatch(event.target.value === 'any' ? 'any' : 'all')}>
      <option value="all">All filters</option><option value="any">Any filter</option>
    </select></label>
    {filters.map((filter, index) => <div className="dashboard-screen-condition" key={index}>
      <select aria-label={'Metric ' + (index + 1)} value={filter.field} onChange={event => editFilter(index, { field: event.target.value })}>
        {!fields.includes(filter.field) && <option>{filter.field}</option>}
        {fields.map(field => <option key={field} value={field}>{FIELD_LABELS[field] ?? field}</option>)}
      </select>
      <select aria-label={'Operator ' + (index + 1)} value={filter.operator}
        onChange={event => editFilter(index, { operator: event.target.value as ScreenOperator })}>
        {SCREEN_OPERATORS.map(operator => <option key={operator}>{operator}</option>)}
      </select>
      <input aria-label={'Value ' + (index + 1)} type="number" step="any" value={filter.value} required
        onChange={event => editFilter(index, { value: event.target.value })} />
      <button type="button" className="market-compact-button" aria-label={'Remove filter ' + (index + 1)}
        onClick={() => setFilters(current => current.filter((_, i) => i !== index))}>×</button>
    </div>)}
    <div className="market-popup-editor-actions">
      <button type="button" disabled={filters.length >= MAX_SCREEN_FILTERS}
        onClick={() => setFilters(current => [...current, { field: 'PRICE', operator: '>', value: '' }])}>Add Filter</button>
      <button type="submit" disabled={!canSave || saving}>Save Screen</button>
    </div>
    {failed && <small role="alert">Could not save this screen.</small>}
  </form>;
}

type ScreenMenu = MenuAnchor<HTMLElement> & {
  view: 'screens' | 'editor' | 'columns' | 'row' | 'watchlists' | 'alert';
  edit?: DashboardScreen;
  tickers?: string[];
};

export function DashboardScreener({ data, update, apply, selected, selectSymbol, screenId, onScreen }: {
  data: MarketData; update: UpdateMarket; apply: ApplyAction; selected: string | null;
  selectSymbol: (ticker: string) => void; screenId?: string; onScreen: (id?: string) => void;
}) {
  const [menu, setMenu] = useState<ScreenMenu>();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<WatchSort>();
  const [defaultColumns, setDefaultColumns] = useState<string>();
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState('');
  const saved = data.dashboardScreens ?? NO_SCREENS;
  const screen = saved.find(item => item.id === screenId);
  const columnSet = screen ? screen.columnSet : defaultColumns;
  const columns = useMemo<WatchColumn[]>(() => {
    const set = data.columnTemplates?.find(template => template.name === columnSet);
    return set ? [{ id: 'Ticker' }, ...set.columns.filter(column => column.id !== 'Ticker')] : DEFAULT_COLUMNS;
  }, [data.columnTemplates, columnSet]);
  const rows = useMemo(() => {
    const universe = screen?.listId
      ? watchSymbolsFor(data, { kind: 'list', id: screen.listId })
      : [...new Set([...data.lists.flatMap(list => list.symbols), ...Object.keys(data.watchMetrics ?? {}), ...Object.keys(data.companies ?? {})])];
    const candidates = screen ? universe.filter(ticker => matchesScreen(screen, field => {
      const metrics = data.watchMetrics?.[ticker];
      if (metrics && Object.hasOwn(metrics, field)) return metrics[field];
      return Object.hasOwn(data.customWatchMetrics ?? {}, field) ? watchFormulaValue(data, ticker, field) : undefined;
    })) : universe;
    const column = columns.find(item => item.id === sort?.id);
    return column ? sortWatchSymbols(candidates, sort, (_, ticker) => watchColumnValue(data, column, ticker)) : candidates;
  }, [data, screen, columns, sort]);
  const picked = rows.filter(ticker => checked.has(ticker));
  const allChecked = !!rows.length && picked.length === rows.length;

  function open(next: ScreenMenu) {
    setQuery('');
    setStatus('');
    setMenu(next);
  }
  function changeScreen(next?: string) {
    setChecked(new Set());
    setSort(undefined);
    onScreen(next);
    setMenu(undefined);
  }
  async function saveScreen(next: DashboardScreen) {
    const ok = await update(current => {
      const currentScreens = current.dashboardScreens ?? NO_SCREENS;
      const screens = currentScreens.some(item => item.id === next.id)
        ? currentScreens.map(item => item.id === next.id ? next : item) : [...currentScreens, next];
      return validDashboardScreens(screens) ? { ...current, dashboardScreens: screens } : current;
    });
    if (ok && next.id !== screen?.id) changeScreen(next.id);
    else if (ok) setMenu(undefined);
    return ok;
  }
  async function copy(tickers: string[], anchor: HTMLElement) {
    setMenu(undefined);
    try {
      await anchor.ownerDocument.defaultView?.navigator.clipboard.writeText(tickers.join(', '));
      setStatus(tickers.length === 1 ? 'Symbol copied.' : 'Symbols copied.');
    } catch { setStatus('Could not copy symbols.'); }
  }
  async function addTo(listId: string, tickers: string[]) {
    setMenu(undefined);
    const ok = await update(current => {
      const lists = current.lists.map(list => list.id === listId
        ? { ...list, symbols: [...new Set([...list.symbols, ...tickers])] } : list);
      return { ...current, lists };
    });
    setStatus(ok ? 'Added to watchlist.' : 'Could not update the watchlist.');
  }
  function toggle(ticker: string) {
    setChecked(current => {
      const next = new Set(current);
      if (next.has(ticker)) next.delete(ticker);
      else next.add(ticker);
      return next;
    });
  }

  return <section className="dashboard-screener" aria-label="Screener">
    <div className="dashboard-screener-toolbar">
      <button type="button" className="market-compact-button" title={screen?.name ?? 'All Symbols'}
        aria-haspopup="dialog" aria-expanded={menu?.view === 'screens'}
        onClick={event => open({ view: 'screens', anchor: event.currentTarget })}>{screen?.name ?? 'All Symbols'} <span aria-hidden="true">▾</span></button>
      <button type="button" className="market-compact-button" aria-label="Edit Filters" title="Edit Filters"
        disabled={!screen && saved.length >= MAX_SAVED_SCREENS} aria-haspopup="dialog"
        onClick={event => open({ view: 'editor', anchor: event.currentTarget, edit: screen })}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12L9.5 8v4L6.5 14V8z" /></svg>
        <span>{screen?.filters.length ?? 0}</span>
      </button>
      <button type="button" className="market-compact-button dashboard-screener-column-set" title="Column Set"
        aria-label={'Column Set: ' + (columnSet ?? 'Default')} aria-haspopup="dialog"
        onClick={event => open({ view: 'columns', anchor: event.currentTarget })}>{columnSet ?? 'Default'} ▾</button>
      {!!picked.length && <>
        <button type="button" className="market-compact-button"
          onClick={event => open({ view: 'watchlists', anchor: event.currentTarget, tickers: picked })}>Add To</button>
        <button type="button" className="market-compact-button" onClick={event => void copy(picked, event.currentTarget)}>Copy</button>
      </>}
    </div>
    <div className="dashboard-screener-results">
      <table>
        <thead><tr>
          <th scope="col"><input aria-label="Select all results" type="checkbox" checked={allChecked} disabled={!rows.length}
            onChange={() => setChecked(new Set(allChecked ? [] : rows))} /></th>
          {columns.map(column => <th scope="col" key={column.id} aria-sort={sort?.id === column.id && sort.direction !== 'alphabetical' ? sort.direction : 'none'}>
            <button type="button" onClick={() => setSort({
              id: column.id, direction: sort?.id === column.id && sort.direction === 'ascending' ? 'descending' : 'ascending',
            })}>{column.label ?? column.id}{sort?.id === column.id && <span aria-hidden="true">{sort.direction === 'ascending' ? ' ▴' : ' ▾'}</span>}</button>
          </th>)}
          <th scope="col" aria-label="Actions" />
        </tr></thead>
        <tbody>{rows.map(ticker => {
          const actions = (anchor: MenuAnchor<HTMLElement>) => open({ ...anchor, view: 'row', tickers: [ticker] });
          return <tr key={ticker} data-selected={selected === ticker} {...contextMenuHandlers<HTMLTableRowElement>(actions)}
            onClick={() => selectSymbol(ticker)}>
            <td onClick={event => event.stopPropagation()}>
              <input aria-label={'Select ' + ticker} type="checkbox" checked={checked.has(ticker)} onChange={() => toggle(ticker)} />
            </td>
            {columns.map(column => {
              const value = watchColumnValue(data, column, ticker);
              return <td key={column.id}>
                {column.id === 'Ticker'
                  ? <button type="button" onClick={event => { event.stopPropagation(); selectSymbol(ticker); }}>{ticker}</button>
                  : typeof value === 'number' ? format.format(value) + (column.id === '%D' || column.id === '%WTD' ? '%' : '') : value ?? '—'}
              </td>;
            })}
            <td onClick={event => event.stopPropagation()}>
              <MoreActionsButton label={'Actions for ' + ticker} expanded={menu?.view === 'row' && menu.tickers?.[0] === ticker}
                onClick={event => actions({ anchor: event.currentTarget })} />
            </td>
          </tr>;
        })}</tbody>
      </table>
      {!rows.length && <p className="empty-list">No results.</p>}
    </div>
    <footer><span>{rows.length} {rows.length === 1 ? 'result' : 'results'}</span><span role="status">{status}</span></footer>
    {menu && <ActionMenu key={menu.view} anchor={menu.anchor} point={menu.point} dialog={menu.view !== 'row'}
      label={{ screens: 'Saved Screens', editor: 'Edit Filters', columns: 'Column Sets', row: 'Symbol Actions', watchlists: 'Add to Watchlist', alert: 'Create Alert' }[menu.view]}
      onClose={() => setMenu(undefined)}>
      {menu.view === 'screens' && <div className="dashboard-screen-picker">
        <SearchField label="Search saved screens" placeholder="Search" value={query} onChange={setQuery} />
        {matchesSearch('All Symbols', query) && <button type="button" onClick={() => changeScreen()}>All Symbols</button>}
        {saved.filter(item => matchesSearch(item.name, query)).map(item =>
          <button type="button" key={item.id} aria-pressed={item === screen} onClick={() => changeScreen(item.id)}>{item.name}</button>)}
        <button type="button" disabled={saved.length >= MAX_SAVED_SCREENS} onClick={() => setMenu({ ...menu, view: 'editor' })}>Create New</button>
      </div>}
      {menu.view === 'editor' && <ScreenEditor data={data} screen={menu.edit} onSave={saveScreen} />}
      {menu.view === 'columns' && <div className="dashboard-screen-picker">
        {[undefined, ...(data.columnTemplates?.map(template => template.name) ?? [])].map(name =>
          <button type="button" key={name ?? ''} aria-pressed={name === columnSet} onClick={async () => {
            if (screen) {
              if (!await saveScreen({ ...screen, columnSet: name })) setStatus('Could not save the column set.');
            } else {
              setDefaultColumns(name);
              setMenu(undefined);
            }
          }}>{name ?? 'Default'}</button>)}
      </div>}
      {menu.view === 'row' && <>
        <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, view: 'watchlists' })}>Add To</button>
        <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, view: 'alert' })}>Add Alert</button>
        <button type="button" role="menuitem" onClick={() => void copy(menu.tickers ?? [], menu.anchor)}>Copy</button>
      </>}
      {menu.view === 'watchlists' && <div className="dashboard-screen-picker">
        <SearchField label="Search watchlists" placeholder="Search" value={query} onChange={setQuery} />
        {data.lists.filter(list => matchesSearch(list.name, query)).map(list =>
          <button type="button" key={list.id} onClick={() => void addTo(list.id, menu.tickers ?? [])}>{list.name}</button>)}
      </div>}
      {menu.view === 'alert' && <AssetAlertForm data={data} symbol={menu.tickers?.[0]} apply={apply} onClose={() => setMenu(undefined)} />}
    </ActionMenu>}
  </section>;
}
