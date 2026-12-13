import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { FlagPalette } from './MarketFlags.tsx';
import { setWatchFlag } from './marketData.ts';
import type { MarketData, UpdateMarket, WatchList } from './marketData.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { WatchActionIcon } from './WatchActionIcon.tsx';

const editable = (list: WatchList) => !list.flag && !list.screen;

export function NewHighsLowsActions({ request, data, update, close }: {
  request: MenuAnchor & { symbol: string };
  data: MarketData;
  update: UpdateMarket;
  close: () => void;
}) {
  const [mode, setMode] = useState<'actions' | 'add' | 'create'>('actions');
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const { symbol, ...anchor } = request;

  function addToList(id: string) {
    void update(current => ({
      ...current,
      lists: current.lists.map(list => list.id === id && editable(list) && !list.symbols.includes(symbol)
        ? { ...list, symbols: [...list.symbols, symbol] } : list),
    }));
    close();
  }

  async function createList() {
    const value = name.trim();
    if (!value) return;
    const saved = await update(current => {
      const folderId = current.folders.find(folder => folder.id === 'my-watchlists' ||
        normalizeSearch(folder.name) === 'my watchlists')?.id ?? null;
      if (current.lists.some(list => list.folderId === folderId && normalizeSearch(list.name) === normalizeSearch(value))) return current;
      const list = { id: crypto.randomUUID(), name: value, folderId, symbols: [symbol] };
      return { ...current, lists: [...current.lists, list] };
    });
    if (saved) close();
    else setError('That name already exists here.');
  }

  async function copyTicker() {
    try {
      const clipboard = request.anchor.ownerDocument.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error('Clipboard unavailable');
      await clipboard.writeText(symbol);
      setError('');
      setCopied(true);
    } catch {
      setError('Could not copy the ticker.');
    }
  }

  const labels = { actions: 'Actions for ' + symbol, add: 'Add to watchlist', create: 'Create watchlist' };
  return <ActionMenu key={mode} {...anchor} label={labels[mode]} onClose={close} dialog={mode === 'create'}>
    {mode === 'actions' && <>
      <FlagPalette value={data.flags?.[symbol]} onSelect={flag => {
        void update(current => setWatchFlag(current, symbol, flag));
        close();
      }} />
      {data.flags?.[symbol] && <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        void update(current => setWatchFlag(current, symbol, undefined));
        close();
      }}>Clear tag</button>}
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu"
        onClick={() => { setError(''); setMode('add'); }}><WatchActionIcon kind="add" />Add to watchlist</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => void copyTicker()}><WatchActionIcon kind="copy" />{copied ? 'Copied' : 'Copy'}</button>
    </>}
    {mode === 'add' && <>
      <SearchField placeholder="Search" label="Search watchlists" value={query} onChange={setQuery} />
      {data.lists.filter(list => editable(list) && normalizeSearch(list.name).includes(normalizeSearch(query)))
        .map(list => <button key={list.id} type="button" role="menuitem" tabIndex={-1}
          disabled={list.symbols.includes(symbol)} onClick={() => addToList(list.id)}>{list.name}</button>)}
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMode('create')}>
        <WatchActionIcon kind="add" />Create watchlist
      </button>
    </>}
    {mode === 'create' && <form className="market-popup-editor" onSubmit={event => {
      event.preventDefault();
      void createList();
    }}>
      <input aria-label="Name" placeholder="Name" maxLength={80} value={name}
        onChange={event => { setName(event.currentTarget.value); setError(''); }} />
      <div className="market-popup-editor-actions">
        <button type="submit" disabled={!name.trim()}>Save</button>
        <button type="button" onClick={() => { setError(''); setMode('add'); }}>Cancel</button>
      </div>
    </form>}
    {error && <p className="empty-list" role="alert">{error}</p>}
  </ActionMenu>;
}
