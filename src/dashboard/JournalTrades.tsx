import { Fragment, useEffect, useRef, useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { journalDaysHeld, journalInitialRisk } from './journalView.ts';
import { easternCalendarDate } from './calendarDates.ts';
import { SearchField, normalizeSearch } from './SearchField.tsx';
import { JournalChart } from './JournalChart.tsx';
import { journalPrices, journalTags } from './journalLibrary.ts';
import { pnlTone, tradeMoney } from './JournalOverview.tsx';
import type { MarketHistory } from './marketHistory.ts';
import { tradeResult, validJournalTrade } from './journalTrades.ts';
import type { JournalTrade, JournalTradeReview } from './journalTrades.ts';

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const signed = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const emptyTrades: JournalTrade[] = [];
const filters = ['All', 'Open', 'Closed', 'Untagged', 'Needs Stop', 'To Review', 'Reviewed'] as const;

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
      review: trade?.review,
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

function executions(trade: JournalTrade) {
  const openingBuy = trade.side === 'long';
  const first = { date: trade.entryDate, value: trade.entryPrice, label: openingBuy ? 'Buy' : 'Sell', tone: openingBuy ? 'up' as const : 'down' as const };
  if (!trade.exit) return [first];
  return [first, { date: trade.exit.date, value: trade.exit.price, label: openingBuy ? 'Sell' : 'Buy', tone: openingBuy ? 'down' as const : 'up' as const }];
}

function ExecutionTable({ trades }: { trades: JournalTrade[] }) {
  const rows = trades.flatMap(trade => executions(trade).map((fill, index) => ({ trade, fill, index })))
    .sort((a, b) => b.fill.date.localeCompare(a.fill.date));
  return <div className="journal-table-scroll"><table className="journal-table" aria-label="Recorded executions">
    <thead><tr>{['Date', 'Symbol', 'Action', 'Shares', 'Price', 'Amount'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map(({ trade, fill, index }) => <tr key={trade.id + ':' + index}>
      <td>{fill.date}</td><th scope="row">{trade.ticker}</th><td data-tone={fill.tone}>{fill.label}</td>
      <td>{quantity.format(trade.shares)}</td><td>{price.format(fill.value)}</td><td>{price.format(trade.shares * fill.value)}</td>
    </tr>)}{!rows.length && <tr><td className="journal-empty" colSpan={6}>No matching executions.</td></tr>}</tbody>
  </table></div>;
}

function TradeReview({ trade, history, demo, readOnly, apply, onBack, onNext }: {
  trade: JournalTrade; history?: MarketHistory; demo?: boolean; readOnly?: boolean; apply: ApplyAction; onBack: () => void; onNext: () => void;
}) {
  const review = trade.review;
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const result = tradeResult(trade);
  const markers = executions(trade);
  const allPrices = journalPrices(history, trade.ticker);
  const before = allPrices.filter(point => point.date < trade.entryDate).slice(-20);
  const during = allPrices.filter(point => point.date >= trade.entryDate && (!trade.exit || point.date <= trade.exit.date)).slice(-160);
  const after = trade.exit ? allPrices.filter(point => point.date > trade.exit!.date).slice(0, 10) : [];
  return <section className="journal-review" aria-label={'Review ' + trade.ticker}>
    <div className="journal-bar">
      <button type="button" onClick={onBack}>‹ All Trades</button>
      <strong>{trade.ticker}</strong><span>{trade.side === 'long' ? 'Long' : 'Short'}</span>
      <b data-tone={pnlTone(result?.pnl)}>{tradeMoney(result?.pnl)}</b>
      {review?.reviewed && <span className="journal-pill">Reviewed</span>}
    </div>
    <div className="journal-review-body">
      <div className="journal-review-chart">
        <JournalChart label={trade.ticker + ' price and recorded executions'} points={[...before, ...during, ...after]} marks={markers} />
        {!allPrices.length ? <small className="journal-muted">Recorded executions only</small>
          : demo && <small className="journal-muted">Demo prices</small>}
        <ExecutionTable trades={[trade]} />
      </div>
      <form className="journal-form journal-review-form" onSubmit={async event => {
        event.preventDefault();
        if (saving || readOnly) return;
        const fields = new FormData(event.currentTarget);
        const value = (name: string) => String(fields.get(name) ?? '').trim();
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const finish = submitter?.value === 'reviewed';
        const updated: JournalTradeReview = {
          before: value('before'), after: value('after'), playbook: value('playbook'), emotion: value('emotion'),
          tags: journalTags(value('tags')), reviewed: finish || !!review?.reviewed,
        };
        setSaving(true);
        const saved = await apply({ type: 'review-journal-trade', id: trade.id, review: updated });
        setSaving(false);
        setNotice(saved ? 'Saved' : 'Could not save this review');
        if (saved && finish) onNext();
      }}>
        <label>Pre-trade Notes<textarea name="before" rows={3} maxLength={5000} readOnly={readOnly} defaultValue={review?.before} /></label>
        <label>Post-trade Notes<textarea name="after" rows={3} maxLength={5000} readOnly={readOnly} defaultValue={review?.after} /></label>
        <div className="journal-form-pair">
          <label>Playbook<input name="playbook" maxLength={80} readOnly={readOnly} defaultValue={review?.playbook} /></label>
          <label>Emotion<input name="emotion" maxLength={80} readOnly={readOnly} defaultValue={review?.emotion} /></label>
        </div>
        <label>Tags<input name="tags" maxLength={500} placeholder="Separate with commas" readOnly={readOnly} defaultValue={review?.tags.join(', ')} /></label>
        {!readOnly && <div className="journal-bar">
          <button type="submit" disabled={saving}>Save Draft</button>
          <button type="submit" value="reviewed" disabled={saving} className="journal-primary">Save &amp; Next</button>
          {notice && <span role="status">{notice}</span>}
        </div>}
      </form>
    </div>
  </section>;
}

function TradeStop({ trade, apply, readOnly }: { trade: JournalTrade; apply: ApplyAction; readOnly?: boolean }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [error, setError] = useState(false);
  if (readOnly) return <>{tradeMoney(trade.stop)}</>;

  return <>
    <button className="journal-stop" type="button" aria-expanded={!!anchor} aria-haspopup="dialog"
      aria-label={trade.stop === undefined ? 'Add stop for ' + trade.ticker : 'Edit stop for ' + trade.ticker}
      onClick={event => { setError(false); setAnchor(event.currentTarget); }}>
      {trade.stop === undefined ? 'Add Stop' : tradeMoney(trade.stop)}
    </button>
    {anchor && <ActionMenu anchor={anchor} dialog label="Initial Stop" onClose={() => setAnchor(undefined)}>
      <form className="journal-form" onSubmit={async event => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get('stop') ?? '').trim();
        const saved = await apply({ type: 'edit-journal-trade', previous: trade, trade: { ...trade, stop: value ? Number(value) : undefined } });
        if (saved) setAnchor(undefined);
        else setError(true);
      }}>
        <label>Initial Stop<input name="stop" type="number" step="any" min="0" defaultValue={trade.stop} /></label>
        {error && <span role="alert">Could not save this stop.</span>}
        <div className="journal-bar"><button type="submit" className="journal-primary">Save Stop</button></div>
      </form>
    </ActionMenu>}
  </>;
}

export function JournalTrades({ trades = emptyTrades, history, demo, readOnly, apply }: { trades?: JournalTrade[]; history?: MarketHistory; demo?: boolean; readOnly?: boolean; apply: ApplyAction }) {
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'Trades' | 'Executions'>('Trades');
  const [sort, setSort] = useState<'Newest' | 'Oldest'>('Newest');
  const [expandedID, setExpandedID] = useState<string>();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const tableViewport = useRef<HTMLDivElement>(null);
  const [reviewID, setReviewID] = useState<string>();
  const [menu, setMenu] = useState<TradeMenu>();
  const today = easternCalendarDate();
  const normalized = normalizeSearch(query);
  const showing = trades.filter(trade => normalizeSearch(trade.ticker).includes(normalized));
  const shown = showing.filter(trade => {
    switch (filter) {
      case 'Open': return !trade.exit;
      case 'Closed': return !!trade.exit;
      case 'Untagged': return !trade.review?.tags.length;
      case 'Needs Stop': return trade.stop === undefined;
      case 'To Review': return !!trade.exit && !trade.review?.reviewed;
      case 'Reviewed': return !!trade.review?.reviewed;
      default: return true;
    }
  }).sort((a, b) => Number(Boolean(a.exit)) - Number(Boolean(b.exit)) ||
    (sort === 'Newest' ? b.entryDate.localeCompare(a.entryDate) : a.entryDate.localeCompare(b.entryDate)));
  const selectedTrade = menu && trades.find(trade => trade.id === menu.id);
  const review = trades.find(trade => trade.id === reviewID);
  const pageCount = Math.max(1, Math.ceil(shown.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleTrades = shown.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  useEffect(() => {
    const viewport = tableViewport.current;
    if (!viewport) return;
    const fitRows = () => {
      const rowHeight = Number.parseFloat(getComputedStyle(viewport).getPropertyValue('--journal-trade-row'));
      if (rowHeight > 0) setPageSize(Math.max(1, Math.floor(viewport.clientHeight / rowHeight) - 1));
    };
    fitRows();
    const observer = new ResizeObserver(fitRows);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [view, reviewID]);

  function closeMenu() {
    menu?.anchor.focus();
    setMenu(undefined);
  }
  if (review) return <TradeReview key={review.id} trade={review} history={history} demo={demo} readOnly={readOnly} apply={apply}
    onBack={() => setReviewID(undefined)}
    onNext={() => setReviewID(shown.slice(shown.findIndex(trade => trade.id === review.id) + 1).find(trade => !trade.review?.reviewed)?.id)} />;

  return <section className="journal-trades" aria-label="Trade history">
    <div className="journal-bar journal-trade-controls">
      <div className="journal-switch" role="group" aria-label="Trade view">
        {(['Trades', 'Executions'] as const).map(item => <button key={item} type="button" aria-pressed={view === item} onClick={() => setView(item)}>{item}</button>)}
      </div>
      <SearchField label="Search trades" placeholder="Search by symbol" value={query} onChange={value => { setQuery(value); setPage(0); }} />
    </div>
    {view === 'Executions' ? <ExecutionTable trades={showing} /> : <>
      <div className="journal-bar journal-filter-bar">
        <div className="journal-switch" role="group" aria-label="Trade status">
          {filters.map(status => <button key={status} type="button" aria-pressed={status === filter} onClick={() => { setFilter(status); setPage(0); }}>{status}</button>)}
        </div>
        <select aria-label="Sort trades" value={sort} onChange={event => { setSort(event.target.value === 'Oldest' ? 'Oldest' : 'Newest'); setPage(0); }}>
          <option>Newest</option><option>Oldest</option>
        </select>
        <span className="journal-muted">
          {shown.length ? `${currentPage * pageSize + 1}–${currentPage * pageSize + visibleTrades.length} of ${shown.length}` : '0 positions'}
        </span>
        {pageCount > 1 && <div className="journal-switch" role="group" aria-label="Trade pages">
          <button type="button" aria-label="Previous trades" disabled={currentPage === 0}
            onClick={() => { setPage(currentPage - 1); setExpandedID(undefined); }}>‹</button>
          <button type="button" aria-label="Next trades" disabled={currentPage + 1 >= pageCount}
            onClick={() => { setPage(currentPage + 1); setExpandedID(undefined); }}>›</button>
        </div>}
      </div>
      <div className="journal-table-scroll journal-trade-page" ref={tableViewport}>
        <table className="journal-table" aria-label="Trades">
          <thead><tr>
            <th scope="col" data-column="ticker">Symbol</th>
            {['Direction', 'Opened', 'Closed', 'Shares', 'Avg Entry', 'Avg Exit', 'Days Held', 'Initial Stop', 'Initial Risk', 'Net P/L', 'P/L %', 'R', 'Review']
              .map(label => <th key={label} scope="col">{label}</th>)}
            <th scope="col" className="open-position-actions" aria-label="Trade actions" />
          </tr></thead>
          <tbody>
            {visibleTrades.map(trade => {
              const result = tradeResult(trade);
              const tone = pnlTone(result?.pnl);
              const details = expandedID === trade.id;
              return <Fragment key={trade.id}>
                <tr data-open={!trade.exit || undefined}>
                  <th scope="row" data-column="ticker">
                    <div className="journal-position-symbol">
                      <button type="button" className="journal-expand" aria-label={'Executions for ' + trade.ticker}
                        aria-expanded={details} onClick={() => setExpandedID(details ? undefined : trade.id)}>{details ? '▾' : '▸'}</button>
                      <button type="button" className="journal-symbol" onClick={() => setReviewID(trade.id)}>{trade.ticker}</button>
                    </div>
                    {!trade.exit && !readOnly && <button type="button" className="journal-close-position"
                      aria-haspopup="dialog" onClick={event => setMenu({ id: trade.id, anchor: event.currentTarget, mode: 'close' })}>Close Position</button>}
                  </th>
                  <td data-column="side"><span className="journal-pill">{trade.side === 'long' ? 'Long' : 'Short'}</span></td>
                  <td>{trade.entryDate}</td><td>{trade.exit?.date ?? '—'}</td>
                  <td>{quantity.format(trade.shares)}</td><td>{price.format(trade.entryPrice)}</td>
                  <td>{trade.exit ? price.format(trade.exit.price) : '—'}</td>
                  <td>{journalDaysHeld(trade, today)}</td>
                  <td><TradeStop trade={trade} apply={apply} readOnly={readOnly} /></td>
                  <td>{tradeMoney(journalInitialRisk(trade))}</td>
                  <td data-tone={tone}>{result ? price.format(result.pnl) : '—'}</td>
                  <td data-tone={tone}>{result ? signed.format(result.percent) + '%' : '—'}</td>
                  <td data-tone={tone}>{result?.multiple === undefined ? '—' : signed.format(result.multiple) + 'R'}</td>
                  <td><button type="button" className="journal-symbol" onClick={() => setReviewID(trade.id)}>
                    {trade.review?.reviewed ? 'Reviewed' : 'To Review'}
                  </button></td>
                  <td className="open-position-actions">
                    {!readOnly && <MoreActionsButton label={'Actions for ' + trade.ticker} expanded={menu?.id === trade.id}
                      onClick={event => setMenu(menu?.id === trade.id ? undefined : {
                        id: trade.id, anchor: event.currentTarget, mode: 'actions',
                      })} />}
                  </td>
                </tr>
                {details && <tr className="journal-expanded-row"><td colSpan={15}>
                  <div className="journal-bar"><strong>Executions</strong>
                    {trade.review?.tags.map(tag => <span className="journal-pill" key={tag}>{tag}</span>)}</div>
                  <ExecutionTable trades={[trade]} />
                </td></tr>}
              </Fragment>;
            })}
            {!shown.length && <tr><td colSpan={15} className="journal-empty">
              {trades.length ? 'No matching trades.' : 'No trades yet. Use + to add a trade.'}
            </td></tr>}
          </tbody>
        </table>
      </div>
    </>}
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
