import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { MetricsPanel } from './MetricsPanel.tsx';
import { NotesPanel } from './NotesPanel.tsx';
import { WatchActionIcon } from './WatchActionIcon.tsx';
import type { MarketData, UpdateMarket, WatchList } from './marketData.ts';

export type AssetMenuRequest = Omit<MenuAnchor, 'anchor'> & { id: string; anchor: HTMLElement; symbol: string };
type Mode = 'menu' | 'compare' | 'add' | 'move' | 'delete' | 'alert' | 'note' | 'news' | 'fundamentals' | 'seasonality';
const dialogs = { delete: 'Delete asset', alert: 'Add alert', note: 'Create note', news: 'News', fundamentals: 'Fundamentals', seasonality: 'Seasonality' };
const canEdit = (item: WatchList | undefined): item is WatchList => !!item && !item.flag && !item.screen;

export function AssetContextMenu({ request, data, list, editableSource, update, apply, selectSymbol, onClose, onSelect, initialMode = 'menu' }: {
  initialMode?: 'menu' | 'alert' | 'seasonality'; request: AssetMenuRequest; data: MarketData; list?: WatchList; editableSource: boolean; update: UpdateMarket;
  apply: ApplyAction; selectSymbol: (symbol: string) => void; onClose: () => void; onSelect: () => void;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [noteId, setNoteId] = useState<string>();
  const [price, setPrice] = useState('');
  const [direction, setDirection] = useState<'above' | 'below'>('above');
  const [status, setStatus] = useState('');
  const { symbol, anchor, point } = request;
  const sourceId = editableSource && canEdit(list) && list.symbols.includes(symbol) ? list.id : undefined;
  const destinations = data.lists.filter(item => item.id !== sourceId && canEdit(item));
  const dialog = mode !== 'menu' && mode !== 'add' && mode !== 'move' && mode !== 'compare';
  const comparison = new Set(data.comparisonSymbols);
  const candidates = [...new Set([symbol, ...(list?.symbols ?? []), ...comparison])].filter(ticker => ticker !== (data.symbol ?? symbol));

  function transfer(destinationId?: string) {
    const remove = mode === 'move' || mode === 'delete';
    void update(current => {
      const source = current.lists.find(item => item.id === sourceId);
      const destination = current.lists.find(item => item.id === destinationId);
      if (remove && (!canEdit(source) || !source.symbols.includes(symbol))) return current;
      if (destinationId && (!canEdit(destination) || destination.id === sourceId)) return current;
      return { ...current, lists: current.lists.map(item => {
        if (remove && item === source) return { ...item, symbols: item.symbols.filter(ticker => ticker !== symbol) };
        if (item === destination && !item.symbols.includes(symbol)) return { ...item, symbols: [...item.symbols, symbol] };
        return item;
      }) };
    });
    onClose();
  }

  async function copyTicker() {
    try {
      const clipboard = anchor.ownerDocument.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error('Clipboard unavailable');
      await clipboard.writeText(symbol);
      onClose();
    } catch {
      setStatus('Could not copy the ticker.');
    }
  }

  return <ActionMenu key={mode} anchor={anchor} point={point} dialog={dialog} label={dialog ? dialogs[mode] + ' for ' + symbol :
    mode === 'menu' ? 'Actions for ' + symbol : mode === 'compare' ? 'Compare assets' : mode === 'add' ? 'Add to watchlist' : 'Move to watchlist'} onClose={onClose}>
    {mode === 'menu' && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={onSelect}><WatchActionIcon kind="select" />Select</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('alert')}><WatchActionIcon kind="alert" />Add alert</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        setNoteId('note-' + crypto.randomUUID());
        setMode('note');
      }}><WatchActionIcon kind="note" />Create note</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('news')}><WatchActionIcon kind="news" />Show news</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => { selectSymbol(symbol); setMode('fundamentals'); }}><WatchActionIcon kind="fundamentals" />Show fundamentals</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('seasonality')}><WatchActionIcon kind="seasonality" />Show seasonality</button>
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" onClick={() => setMode('compare')}>
        <WatchActionIcon kind="charts" />Compare assets
      </button>
      <hr className="action-menu-divider" />
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" disabled={!destinations.length} onClick={() => setMode('add')}><WatchActionIcon kind="add" />Add to</button>
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" disabled={!sourceId || !destinations.length} onClick={() => setMode('move')}><WatchActionIcon kind="move" />Move to</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => void copyTicker()}><WatchActionIcon kind="copy" />Copy</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={!sourceId} className="menu-remove" onClick={() => setMode('delete')}><WatchActionIcon kind="delete" />Delete</button>
      {status && <p className="empty-list" role="status">{status}</p>}
    </>}
    {mode === 'compare' && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('menu')}>Back</button>
      {candidates.map(ticker => <button key={ticker} type="button" role="menuitemcheckbox" tabIndex={-1}
        aria-checked={comparison.has(ticker)} onClick={() => {
          void update(current => {
            const saved = current.comparisonSymbols ?? [];
            return { ...current, symbol: current.symbol ?? symbol,
              comparisonSymbols: saved.includes(ticker) ? saved.filter(item => item !== ticker) : [...saved, ticker] };
          });
        }}>{ticker}<span className="compare-check" data-checked={comparison.has(ticker)} aria-hidden="true">
          {comparison.has(ticker) ? '✓' : ''}
        </span></button>)}
    </>}
    {(mode === 'add' || mode === 'move') && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('menu')}>Back</button>
      {destinations.map(item => <button key={item.id} type="button" role="menuitem" tabIndex={-1}
        disabled={mode === 'add' && item.symbols.includes(symbol)} onClick={() => transfer(item.id)}>{item.name}</button>)}
    </>}
    {mode === 'delete' && <DeleteForm label={'Remove ' + symbol + ' from ' + list?.name} confirmLabel="Delete"
      onConfirm={() => transfer()} onCancel={onClose}><p>Remove {symbol} from {list?.name}?</p></DeleteForm>}
    {mode === 'alert' && <form className="asset-alert-form" onSubmit={async event => {
      event.preventDefault();
      const value = Number(price);
      if (!Number.isFinite(value) || value <= 0) return;
      if (await apply({ type: 'add-asset-alert', alert: { id: crypto.randomUUID(), symbol, direction, price: value } })) onClose();
    }}>
      <label>Condition<select value={direction} onChange={event => setDirection(event.target.value === 'below' ? 'below' : 'above')}>
        <option value="above">Price above</option><option value="below">Price below</option>
      </select></label>
      <label>Target price<input aria-label="Target price" type="number" min="0" step="any" required value={price}
        onChange={event => setPrice(event.target.value)} /></label>
      <button type="submit" disabled={!(Number(price) > 0)}>Save alert</button>
    </form>}
    {mode === 'note' && noteId && <div className="asset-panel-preview">
      <NotesPanel data={data} symbol={symbol} selectSymbol={selectSymbol} update={update} draftId={noteId} />
    </div>}
    {mode === 'news' && <p className="empty-list">No news feed connected for {symbol}.</p>}
    {mode === 'seasonality' && <p className="empty-list">No seasonality data available for {symbol}.</p>}
    {mode === 'fundamentals' && <div className="asset-panel-preview"><MetricsPanel symbol={symbol} data={data} update={update} /></div>}
  </ActionMenu>;
}
