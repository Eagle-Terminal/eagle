import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { MetricsPanel } from './MetricsPanel.tsx';
import { FlagPalette } from './MarketFlags.tsx';
import { setWatchFlag } from './marketData.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { AssetAlertForm } from './AssetAlertForm.tsx';
import { NotesPanel } from './NotesPanel.tsx';
import { WatchActionIcon } from './WatchActionIcon.tsx';
import type { MarketData, UpdateMarket, WatchList } from './marketData.ts';

export type AssetMenuRequest = Omit<MenuAnchor, 'anchor'> & { id: string; anchor: HTMLElement; symbol: string };
type Mode = 'menu' | 'add' | 'move' | 'delete' | 'alert' | 'note' | 'news' | 'fundamentals' | 'seasonality';
const dialogs = { delete: 'Delete asset', alert: 'Add alert', note: 'Create note', news: 'News', fundamentals: 'Fundamentals', seasonality: 'Seasonality' };
const canEdit = (item: WatchList | undefined): item is WatchList => !!item && !item.flag && !item.screen;

export function AssetContextMenu({ request, data, list, editableSource, update, apply, selectSymbol, onClose, onSelect, onCompare, initialMode = 'menu', variant }: {
  variant?: 'movers'; initialMode?: 'menu' | 'alert' | 'seasonality'; request: AssetMenuRequest; data: MarketData; list?: WatchList; editableSource: boolean; update: UpdateMarket;
  apply: ApplyAction; selectSymbol: (symbol: string) => void; onClose: () => void; onSelect?: () => void; onCompare?: () => void;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [noteId, setNoteId] = useState<string>();
  const [status, setStatus] = useState('');
  const [watchlistQuery, setWatchlistQuery] = useState('');
  const movers = variant === 'movers';
  const { symbol, anchor, point } = request;
  const sourceId = editableSource && canEdit(list) && list.symbols.includes(symbol) ? list.id : undefined;
  const destinations = data.lists.filter(item => item.id !== sourceId && canEdit(item));
  const dialog = mode !== 'menu' && mode !== 'add' && mode !== 'move';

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

  function toggleWatchlist(id: string) {
    void update(current => {
      const list = current.lists.find(item => item.id === id);
      if (!canEdit(list)) return current;
      const symbols = list.symbols.includes(symbol) ? list.symbols.filter(ticker => ticker !== symbol) : [...list.symbols, symbol];
      return { ...current, lists: current.lists.map(item => item === list ? { ...list, symbols } : item) };
    });
  }

  async function createWatchlist() {
    const name = watchlistQuery.trim();
    if (!name) return;
    if (await update(current => {
      if (current.lists.some(list => normalizeSearch(list.name) === normalizeSearch(name))) return current;
      const folderId = current.folders.some(folder => folder.id === 'my-watchlists') ? 'my-watchlists' : null;
      return { ...current, lists: [...current.lists, { id: crypto.randomUUID(), name, folderId, symbols: [symbol] }] };
    })) setWatchlistQuery('');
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
    mode === 'menu' ? 'Actions for ' + symbol : mode === 'add' ? 'Add to watchlist' : 'Move to watchlist'} onClose={onClose}
    maxHeight={movers && mode === 'add' ? 300 : undefined}
    pinnedHeader={movers && mode === 'add' && <div className="picker-header mover-watchlist-search">
      <SearchField label="Search watchlists" placeholder="Search" value={watchlistQuery} onChange={value => setWatchlistQuery(value.slice(0, 80))} />
    </div>}>
    {mode === 'menu' && movers && <>
      <FlagPalette value={data.flags?.[symbol]} onSelect={color => {
        void update(current => setWatchFlag(current, symbol, color));
        onClose();
      }} />
      {data.flags?.[symbol] && <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        void update(current => setWatchFlag(current, symbol, undefined));
        onClose();
      }}>Clear Color</button>}
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" onClick={() => setMode('add')}>
        <WatchActionIcon kind="add" />Add to
      </button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => void copyTicker()}><WatchActionIcon kind="copy" />Copy</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('alert')}><WatchActionIcon kind="alert" />Add alert</button>
      {status && <p className="empty-list" role="status">{status}</p>}
    </>}
    {mode === 'menu' && !movers && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={onSelect}><WatchActionIcon kind="select" />Select</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('alert')}><WatchActionIcon kind="alert" />Add alert</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        setNoteId('note-' + crypto.randomUUID());
        setMode('note');
      }}><WatchActionIcon kind="note" />Create note</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('news')}><WatchActionIcon kind="news" />Show news</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => { selectSymbol(symbol); setMode('fundamentals'); }}><WatchActionIcon kind="fundamentals" />Show fundamentals</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('seasonality')}><WatchActionIcon kind="seasonality" />Show seasonality</button>
      {onCompare && <button type="button" role="menuitem" tabIndex={-1} onClick={onCompare}>
        <WatchActionIcon kind="charts" />Compare assets
      </button>}
      <hr className="action-menu-divider" />
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" disabled={!destinations.length} onClick={() => setMode('add')}><WatchActionIcon kind="add" />Add to</button>
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" disabled={!sourceId || !destinations.length} onClick={() => setMode('move')}><WatchActionIcon kind="move" />Move to</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => void copyTicker()}><WatchActionIcon kind="copy" />Copy</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={!sourceId} className="menu-remove" onClick={() => setMode('delete')}><WatchActionIcon kind="delete" />Delete</button>
      {status && <p className="empty-list" role="status">{status}</p>}
    </>}
    {mode === 'add' && movers && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('menu')}>Back</button>
      {destinations.filter(item => normalizeSearch(item.name).includes(normalizeSearch(watchlistQuery))).map(item =>
        <button key={item.id} type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={item.symbols.includes(symbol)}
          onClick={() => toggleWatchlist(item.id)}>{item.name}</button>)}
      <button type="button" role="menuitem" tabIndex={-1} disabled={!watchlistQuery.trim() ||
        data.lists.some(list => normalizeSearch(list.name) === normalizeSearch(watchlistQuery))}
        onClick={() => void createWatchlist()}>Create Watchlist</button>
    </>}
    {(mode === 'add' && !movers || mode === 'move') && <>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('menu')}>Back</button>
      {destinations.map(item => <button key={item.id} type="button" role="menuitem" tabIndex={-1}
        disabled={mode === 'add' && item.symbols.includes(symbol)} onClick={() => transfer(item.id)}>{item.name}</button>)}
    </>}
    {mode === 'delete' && <DeleteForm label={'Remove ' + symbol + ' from ' + list?.name} confirmLabel="Delete"
      onConfirm={() => transfer()} onCancel={onClose}><p>Remove {symbol} from {list?.name}?</p></DeleteForm>}
    {mode === 'alert' && <AssetAlertForm data={data} symbol={symbol} apply={apply} onClose={onClose} />}
    {mode === 'note' && noteId && <div className="asset-panel-preview">
      <NotesPanel data={data} symbol={symbol} selectSymbol={selectSymbol} update={update} draftId={noteId} />
    </div>}
    {mode === 'news' && <p className="empty-list">No news feed connected for {symbol}.</p>}
    {mode === 'seasonality' && <p className="empty-list">No seasonality data available for {symbol}.</p>}
    {mode === 'fundamentals' && <div className="asset-panel-preview"><MetricsPanel symbol={symbol} data={data} update={update} /></div>}
  </ActionMenu>;
}
