import { usePositionBars } from './useJournalPrices.ts';
import { priceBarDate } from './marketHistory.ts';
import { useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { openPositionReading, positionColumns, POSITION_COLUMNS, sortOpenPositions, totalOpenPositions, validOpenPositionDraft } from './openPositions.ts';
import type { OpenPosition, OpenPositionDraft, OpenPositionReading, OpenPositionsSettings, PositionColumn, PositionSort } from './openPositions.ts';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const signedCurrency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', signDisplay: 'exceptZero' });
const numeric = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const percent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const direction = (value?: number) => value !== undefined && value !== 0 ? value > 0 ? 'up' : 'down' : undefined;
const asPercent = (value?: number) => value === undefined ? '—' : percent.format(value) + '%';
const asProfit = (value?: number) => value === undefined ? '—' : signedCurrency.format(value);
const optionalNumber = (value: string) => value.trim() ? Number(value) : undefined;

const explanations: Partial<Record<PositionColumn, string>> = {
  currentPrice: 'Manual price or most recent daily close',
  profit: 'Unrealized profit or loss in dollars',
  percent: 'Unrealized profit or loss as a percentage of entry cost',
  stop: 'Active stop price',
  distance: 'Distance to the stop as a percentage of the current price, signed by position direction',
};

function PositionEditor({ position, initialTicker, apply, onClose }: {
  position?: OpenPosition; initialTicker?: string; apply: ApplyAction; onClose: () => void;
}) {
  const [ticker, setTicker] = useState(position?.ticker ?? initialTicker ?? '');
  const [side, setSide] = useState<OpenPositionDraft['side']>(position?.side ?? 'long');
  const [shares, setShares] = useState(position ? String(position.shares) : '');
  const [averagePrice, setAveragePrice] = useState(position ? String(position.averagePrice) : '');
  const [price, setPrice] = useState(position?.currentPrice === undefined ? '' : String(position.currentPrice));
  const [stop, setStop] = useState(position?.stop === undefined ? '' : String(position.stop));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const draft: OpenPositionDraft = {
    ticker: ticker.trim().toUpperCase(), side, shares: Number(shares), averagePrice: Number(averagePrice),
    currentPrice: optionalNumber(price), stop: optionalNumber(stop),
  };

  return <form className="asset-alert-form open-position-editor" onSubmit={async event => {
    event.preventDefault();
    if (saving || !validOpenPositionDraft(draft)) return;
    setSaving(true);
    setFailed(false);
    const saved = await apply(position
      ? { type: 'edit-open-position', id: position.id, changes: draft }
      : { type: 'add-open-position', position: { ...draft, id: crypto.randomUUID() } });
    if (saved) onClose();
    else { setSaving(false); setFailed(true); }
  }}>
    <strong>{position ? 'Edit Position' : 'Add Position'}</strong>
    <div className="open-position-fields">
      <label>Symbol <input value={ticker} maxLength={12} required onChange={event => setTicker(event.currentTarget.value.toUpperCase())} /></label>
      <label>Direction <select value={side} onChange={event => setSide(event.currentTarget.value === 'short' ? 'short' : 'long')}>
        <option value="long">Long</option><option value="short">Short</option>
      </select></label>
      <label>Shares <input type="number" step="any" min="0" required value={shares} onChange={event => setShares(event.currentTarget.value)} /></label>
      <label>Avg Price <input type="number" step="any" min="0" required value={averagePrice}
        onChange={event => setAveragePrice(event.currentTarget.value)} /></label>
      <label>Current Price <input type="number" step="any" min="0" placeholder="Optional" value={price} onChange={event => setPrice(event.currentTarget.value)} /></label>
      <label>Active Stop <input type="number" step="any" min="0" placeholder="Optional" value={stop} onChange={event => setStop(event.currentTarget.value)} /></label>
    </div>
    {failed && <small role="alert">Could not save this position.</small>}
    <div className="market-popup-editor-actions">
      <button type="submit" className="asset-alert-submit" disabled={saving || !validOpenPositionDraft(draft)}>Save</button>
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}

export function AddOpenPosition({ initialTicker, apply }: { initialTicker?: string; apply: ApplyAction }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  return <>
    <button type="button" className="market-compact-button market-plus open-position-add" aria-label="Add Position" title="Add Position"
      aria-haspopup="dialog" aria-expanded={!!anchor} onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>+</button>
    {anchor && <ActionMenu anchor={anchor} alignEnd dialog label="Add Position" onClose={() => setAnchor(undefined)}>
      <PositionEditor initialTicker={initialTicker} apply={apply} onClose={() => setAnchor(undefined)} />
    </ActionMenu>}
  </>;
}

export function OpenPositionColumns({ settings, onSettings }: { settings: OpenPositionsSettings; onSettings: (s: OpenPositionsSettings) => void }) {
  const values = settings.columns;
  const amount = values.includes('profit');
  const rate = values.includes('percent');
  const profitView = amount && rate ? 'both' : amount ? 'dollars' : rate ? 'percent' : '';
  function change(columns: PositionColumn[]) {
    const { sort } = settings;
    onSettings({ columns, sort: sort && (sort.column === 'ticker' || columns.includes(sort.column)) ? sort : undefined });
  }
  return <div className="open-position-settings">
    <fieldset className="open-position-column-settings">
      <legend>Columns</legend>
      {positionColumns.filter(column => column !== 'profit' && column !== 'percent').map(column => <label key={column}>
        <input type="checkbox" checked={values.includes(column)} onChange={event => {
          change(event.target.checked ? [...values, column] : values.filter(value => value !== column));
        }} />{POSITION_COLUMNS[column]}
      </label>)}
    </fieldset>
    <label className="open-position-profit-setting">P/L
      <select value={profitView} onChange={event => {
        const mode = event.currentTarget.value;
        const columns: PositionColumn[] = values.filter(column => column !== 'profit' && column !== 'percent');
        if (mode === 'dollars' || mode === 'both') columns.push('profit');
        if (mode === 'percent' || mode === 'both') columns.push('percent');
        change(columns);
      }}>
        <option value="dollars">Dollars</option>
        <option value="percent">Percent</option>
        <option value="both">Both</option>
        <option value="">Hidden</option>
      </select>
    </label>
  </div>;
}

type PositionMenu = { anchor: HTMLButtonElement; id: string; mode: 'actions' | 'edit' | 'remove' };

function InlineStopEditor({ position, apply, onClose }: { position: OpenPosition; apply: ApplyAction; onClose: () => void }) {
  const [value, setValue] = useState(position.stop === undefined ? '' : String(position.stop));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const stop = optionalNumber(value);
  const valid = stop === undefined || Number.isFinite(stop) && stop > 0;
  return <form className="open-position-stop-editor" onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
  }} onSubmit={async event => {
    event.preventDefault();
    if (!valid || saving) return;
    if (stop === position.stop) { onClose(); return; }
    setSaving(true);
    if (await apply({ type: 'edit-open-position', id: position.id, changes: { stop } })) onClose();
    else { setSaving(false); setFailed(true); }
  }}>
    <input autoFocus aria-label={'Stop price for ' + position.ticker} aria-invalid={failed || !valid}
      type="number" min="0" step="any" value={value}
      onChange={event => { setValue(event.currentTarget.value); setFailed(false); }} />
    <button type="submit" className="market-compact-button" aria-label="Save stop" title="Save stop" disabled={!valid || saving}>✓</button>
    <button type="button" className="market-compact-button" aria-label="Cancel stop edit" title="Cancel" onClick={onClose}>×</button>
  </form>;
}

export function OpenPositions({ positions, selected, selectSymbol, apply, settings, onSettings }: {
  positions?: OpenPosition[]; selected: string | null; selectSymbol: (ticker: string) => void; apply: ApplyAction;
  settings: OpenPositionsSettings; onSettings: (s: OpenPositionsSettings) => void;
}) {
  const [menu, setMenu] = useState<PositionMenu>();
  const [editingStop, setEditingStop] = useState<string>();
  const holdings = positions ?? [];
  const quotes = usePositionBars(holdings.filter(p => p.currentPrice === undefined).map(p => p.ticker));
  const rows = sortOpenPositions(holdings.map(position => openPositionReading(position.currentPrice !== undefined ? position
    : { ...position, currentPrice: quotes[position.ticker]?.daily.at(-1)?.close })), settings.sort);
  const total = totalOpenPositions(rows);
  const columns = positionColumns.filter(column => settings.columns.includes(column));
  const active = positions?.find(position => position.id === menu?.id);
  const close = () => setMenu(undefined);

  function sortHeader(column: PositionSort['column'], label: string) {
    const current = settings.sort?.column === column ? settings.sort.direction : undefined;
    return <th key={column} scope="col" data-column={column} aria-sort={current ?? 'none'}>
      <button type="button" title={column === 'ticker' ? label : explanations[column] ?? label} onClick={() =>
        onSettings({ ...settings, sort: { column, direction: current === 'ascending' ? 'descending' : 'ascending' } })}>
        {label}{current && <span aria-hidden="true">{current === 'ascending' ? ' ▴' : ' ▾'}</span>}
      </button>
    </th>;
  }

  function cell(row: OpenPositionReading, column: PositionColumn) {
    switch (column) {
      case 'side': return row.side === 'long' ? 'Long' : 'Short';
      case 'shares': return numeric.format(row.shares);
      case 'currentPrice': {
        const manual = holdings.find(position => position.id === row.id)?.currentPrice;
        const bar = quotes[row.ticker]?.daily.at(-1);
        if (manual !== undefined) return currency.format(manual);
        return bar ? <span title={'Alpaca · Daily close · ' + priceBarDate(bar)}>{currency.format(bar.close)} *</span> : '—';
      }
      case 'profit': return <span data-tone={direction(row.profit)}>{asProfit(row.profit)}</span>;
      case 'percent': return <span data-tone={direction(row.percent)}>{asPercent(row.percent)}</span>;
      case 'distance': return <span data-tone={direction(row.distance)}>{asPercent(row.distance)}</span>;
      case 'stop': {
        if (editingStop === row.id) return <InlineStopEditor position={holdings.find(position => position.id === row.id)!} apply={apply} onClose={() => setEditingStop(undefined)} />;
        return <button type="button" className="open-position-stop" aria-label={'Edit stop for ' + row.ticker}
          onClick={() => setEditingStop(row.id)}>
          {row.stop === undefined ? 'Add Stop' : currency.format(row.stop)}
        </button>;
      }
      default: {
        const value = row[column];
        return value === undefined ? '—' : currency.format(value);
      }
    }
  }

  return <section className="open-positions" aria-label="Open Positions">
    <div className="open-positions-scroll">
      <table>
        <thead><tr>
          {sortHeader('ticker', 'Symbol')}
          {columns.map(column => sortHeader(column, POSITION_COLUMNS[column]))}
          <th scope="col" aria-label="Actions" className="open-position-actions" />
        </tr></thead>
        <tbody>
          {rows.map(row => <tr key={row.id} data-selected={selected === row.ticker}>
            <td data-column="ticker"><button type="button" className="open-position-symbol" onClick={() => selectSymbol(row.ticker)}>{row.ticker}</button></td>
            {columns.map(column => <td key={column} data-column={column}>{cell(row, column)}</td>)}
            <td className="open-position-actions">
              <MoreActionsButton label={'Actions for ' + row.ticker} expanded={menu?.id === row.id}
                onClick={event => menu?.id === row.id ? close() : setMenu({ id: row.id, mode: 'actions', anchor: event.currentTarget })} />
            </td>
          </tr>)}
          {!rows.length && <tr><td className="open-position-empty" colSpan={columns.length + 2}>No open positions.</td></tr>}
        </tbody>
        {!!rows.length && (columns.includes('profit') || columns.includes('percent')) && <tfoot><tr>
          <th scope="row" data-column="ticker">Total P/L</th>
          {columns.map(column => <td key={column} data-column={column}>
            {column === 'profit' ? <span data-tone={direction(total.profit)}>{asProfit(total.profit)}</span> :
              column === 'percent' ? <span data-tone={direction(total.percent)}>{asPercent(total.percent)}</span> : ''}
          </td>)}
          <td className="open-position-actions" />
        </tr></tfoot>}
      </table>
    </div>
    {menu && active && <ActionMenu key={menu.mode} anchor={menu.anchor} alignEnd dialog={menu.mode !== 'actions'}
      label={{ actions: 'Position actions', edit: 'Edit Position', remove: 'Remove Position' }[menu.mode]} onClose={close}>
      {menu.mode === 'actions' && <>
        <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, mode: 'edit' })}>Edit Position</button>
        <button type="button" role="menuitem" className="menu-delete" onClick={() => setMenu({ ...menu, mode: 'remove' })}>Remove Position</button>
      </>}
      {menu.mode === 'edit' && <PositionEditor position={active} apply={apply} onClose={close} />}
      {menu.mode === 'remove' && <DeleteForm label="Remove Position" confirmLabel="Remove" onCancel={close} onConfirm={async () => {
        await apply({ type: 'remove-open-position', id: active.id });
        close();
      }}><p>Remove the position for {active.ticker}?</p></DeleteForm>}
    </ActionMenu>}
  </section>;
}
