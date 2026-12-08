import { useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { easternCalendarDate } from './calendarDates.ts';
import { SearchField, normalizeSearch } from './SearchField.tsx';
import { tradeResult, validJournalTrade } from './journalTrades.ts';
import type { JournalTrade } from './journalTrades.ts';

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const signed = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const emptyTrades: JournalTrade[] = [];
const filters = ['All', 'Open', 'Closed'] as const;

function TradeEditor({ trade: originalTrade, closing, apply, onClose }: {
  trade?: JournalTrade; closing?: boolean; apply: ApplyAction; onClose: () => void;
}) {
  const [trade] = useState(originalTrade);
  const title = closing ? 'Close Trade' : trade ? 'Edit Trade' : 'Add Trade';
  const today = easternCalendarDate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  return <form className="asset-alert-form open-position-editor journal-trade-editor" onSubmit={async event => {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? '').trim();
    const exitDate = value('exitDate');
    const exitPrice = value('exitPrice');
    const next: JournalTrade = {
      id: trade?.id ?? crypto.randomUUID(),
      ticker: value('symbol').toUpperCase(),
      side: value('side') === 'short' ? 'short' : 'long',
      shares: Number(value('shares')),
      entryDate: value('entryDate'),
      entryPrice: Number(value('entryPrice')),
      stop: value('stop') ? Number(value('stop')) : undefined,
      exit: exitDate || exitPrice ? { date: exitDate, price: Number(exitPrice) } : undefined,
      fees: Number(value('fees')),
    };
    if (!validJournalTrade(next)) {
      setError('Check the trade details. An exit needs both a date and a price, and cannot precede the entry.');
      return;
    }
    setSaving(true);
    setError('');
    const saved = await apply(trade
      ? { type: 'edit-journal-trade', previous: trade, trade: next }
      : { type: 'add-journal-trade', trade: next });
    if (saved) onClose();
    else {
      setSaving(false);
      setError('Could not save this trade. Reopen the form to load any changes from another tab.');
    }
  }}>
    <strong>{title}</strong>
    <div className="open-position-fields">
      <label>Symbol<input name="symbol" defaultValue={trade?.ticker} maxLength={12} required /></label>
      <label>Direction<select name="side" defaultValue={trade?.side ?? 'long'}>
        <option value="long">Long</option><option value="short">Short</option>
      </select></label>
      <label>Shares<input name="shares" type="number" step="any" min="0" defaultValue={trade?.shares} required /></label>
      <label>Initial Stop<input name="stop" type="number" step="any" min="0" defaultValue={trade?.stop} /></label>
      <label>Entry Date<input name="entryDate" type="date" defaultValue={trade?.entryDate ?? today} required /></label>
      <label>Entry Price<input name="entryPrice" type="number" step="any" min="0" defaultValue={trade?.entryPrice} required /></label>
      <label>Exit Date<input name="exitDate" type="date" defaultValue={trade?.exit?.date ?? (closing ? today : '')} required={closing} /></label>
      <label>Exit Price<input name="exitPrice" type="number" step="any" min="0" defaultValue={trade?.exit?.price} required={closing} /></label>
      <label>Total Fees<input name="fees" type="number" step="any" min="0" defaultValue={trade?.fees ?? 0} /></label>
    </div>
    {error && <small role="alert">{error}</small>}
    <div className="market-popup-editor-actions">
      <button type="submit" className="asset-alert-submit" disabled={saving}>Save</button>
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}

export function AddJournalTrade({ apply }: { apply: ApplyAction }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  return <>
    <button type="button" className="market-compact-button market-plus open-position-add" aria-label="Add Trade" title="Add Trade"
      aria-haspopup="dialog" aria-expanded={!!anchor} onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>+</button>
    {anchor && <ActionMenu anchor={anchor} alignEnd dialog label="Add Trade" onClose={() => setAnchor(undefined)}>
      <TradeEditor apply={apply} onClose={() => setAnchor(undefined)} />
    </ActionMenu>}
  </>;
}

type TradeMenu = { anchor: HTMLButtonElement; id: string; mode: 'actions' | 'edit' | 'close' | 'delete' };

export function JournalTrades({ trades = emptyTrades, apply }: { trades?: JournalTrade[]; apply: ApplyAction }) {
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<TradeMenu>();
  const normalized = normalizeSearch(query);
  const shown = trades.filter(trade => normalizeSearch(trade.ticker).includes(normalized) &&
    (filter === 'All' || (filter === 'Closed') === Boolean(trade.exit))).sort((a, b) => b.entryDate.localeCompare(a.entryDate));
  const selectedTrade = menu && trades.find(trade => trade.id === menu.id);

  function closeMenu() {
    menu?.anchor.focus();
    setMenu(undefined);
  }

  return <section className="journal-trades" aria-label="Trade history">
    <div className="journal-trades-toolbar">
      <SearchField label="Search trades" placeholder="Search" value={query} onChange={setQuery} />
      <div className="journal-trades-filters" role="group" aria-label="Trade status">
        {filters.map(status => <button key={status} type="button" className="market-compact-button"
          aria-pressed={status === filter} onClick={() => setFilter(status)}>{status}</button>)}
      </div>
      <span>{shown.length} {shown.length === 1 ? 'trade' : 'trades'}</span>
    </div>
    <div className="open-positions-scroll">
      <table aria-label="Trades">
        <thead><tr>
          <th scope="col" data-column="ticker">Symbol</th>
          {['Direction', 'Status', 'Opened', 'Closed', 'Shares', 'Entry Price', 'Exit Price', 'Initial Stop', 'Fees', 'Net P/L', 'P/L %', 'R']
            .map(label => <th key={label} scope="col">{label}</th>)}
          <th scope="col" className="open-position-actions" aria-label="Trade actions" />
        </tr></thead>
        <tbody>
          {shown.map(trade => {
            const result = tradeResult(trade);
            const tone = result && result.pnl !== 0 ? result.pnl > 0 ? 'up' : 'down' : undefined;
            return <tr key={trade.id}>
              <th scope="row" data-column="ticker">{trade.ticker}</th>
              <td data-column="side">{trade.side === 'long' ? 'Long' : 'Short'}</td>
              <td>{trade.exit ? 'Closed' : 'Open'}</td>
              <td>{trade.entryDate}</td><td>{trade.exit?.date ?? '—'}</td>
              <td>{quantity.format(trade.shares)}</td><td>{price.format(trade.entryPrice)}</td>
              <td>{trade.exit ? price.format(trade.exit.price) : '—'}</td>
              <td>{trade.stop === undefined ? '—' : price.format(trade.stop)}</td><td>{price.format(trade.fees)}</td>
              <td data-tone={tone}>{result ? price.format(result.pnl) : '—'}</td>
              <td data-tone={tone}>{result ? signed.format(result.percent) + '%' : '—'}</td>
              <td data-tone={tone}>{result?.multiple === undefined ? '—' : signed.format(result.multiple) + 'R'}</td>
              <td className="open-position-actions">
                <MoreActionsButton label={'Actions for ' + trade.ticker} expanded={menu?.id === trade.id}
                  onClick={event => setMenu(menu?.id === trade.id ? undefined : {
                    id: trade.id, anchor: event.currentTarget, mode: 'actions',
                  })} />
              </td>
            </tr>;
          })}
          {!shown.length && <tr><td colSpan={14} className="open-position-empty">
            {trades.length ? 'No matching trades.' : 'No trades yet. Use + to add a trade.'}
          </td></tr>}
        </tbody>
      </table>
    </div>
    {menu && selectedTrade && <ActionMenu key={menu.mode} anchor={menu.anchor} alignEnd dialog={menu.mode !== 'actions'}
      label={menu.mode === 'actions' ? 'Trade actions' : 'Manage trade'} onClose={closeMenu}>
      {menu.mode === 'actions' ? <>
        {!selectedTrade.exit && <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, mode: 'close' })}>Close</button>}
        <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, mode: 'edit' })}>Edit</button>
        <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, mode: 'delete' })}>Delete</button>
      </> : menu.mode === 'delete' ? <DeleteForm label="Delete Trade" confirmLabel="Delete" onCancel={closeMenu}
        onConfirm={async () => { await apply({ type: 'remove-journal-trade', id: selectedTrade.id }); closeMenu(); }}>
        <strong>Delete {selectedTrade.ticker} trade?</strong>
      </DeleteForm> : <TradeEditor trade={selectedTrade} closing={menu.mode === 'close'} apply={apply} onClose={closeMenu} />}
    </ActionMenu>}
  </section>;
}
