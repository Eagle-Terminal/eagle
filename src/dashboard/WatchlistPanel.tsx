import { Fragment, useId, useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DEMO_STOCKS, marketStock } from './marketData.ts';
import type { MarketData, WatchFolder, WatchList } from './marketData.ts';
import type { UpdateMarket } from './MarketPanels.tsx';

type ExistingEditor = { type: 'folder'; item: WatchFolder } | { type: 'list'; item: WatchList };
type Editor = { type: 'new' } | ExistingEditor;
type Menu = { target: ExistingEditor; anchor: HTMLButtonElement };

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: 2, signDisplay: 'exceptZero' });
const columns = ['Ticker', 'Theme', 'Barras 1D', 'Barras 1W', '%D', '%WTD', 'RS Stocks 1D', 'RS Composite 1D', 'RS EPS 1D',
  'ADR vs LOD', 'ATR21E', 'ATR50S'];

export function WatchlistPanel({ data, symbol, selectSymbol, update }: {
  data: MarketData; symbol: string | null; selectSymbol: (symbol: string) => void; update: UpdateMarket;
}) {
  const symbolOptionsId = useId();
  const [query, setQuery] = useState('');
  const [listId, setListId] = useState<string>();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [adding, setAdding] = useState(false);
  const [ticker, setTicker] = useState('');
  const list = data.lists.find(item => item.id === listId) ?? data.lists[0];
  const filter = query.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(filter);
  const symbols = list ? [...list.symbols].sort((left, right) =>
    (marketStock(right)?.daily ?? -100) - (marketStock(left)?.daily ?? -100)) : [];
  const index = symbol ? symbols.indexOf(symbol) : -1;

  function changeList(item: WatchList) {
    setListId(item.id);
    setAdding(false);
    setTicker('');
  }

  async function addTicker(value: string) {
    if (!list || !/^[A-Z0-9.-]{1,12}$/.test(value)) return;
    if (!list.symbols.includes(value)) {
      await update(current => ({
        ...current,
        lists: current.lists.map(item => item.id === list.id && !item.symbols.includes(value)
          ? { ...item, symbols: [...item.symbols, value] } : item),
      }));
    }
    setTicker('');
    setAdding(false);
    selectSymbol(value);
  }

  function actions(target: ExistingEditor, name: string) {
    const expanded = menu?.target.type === target.type && menu.target.item.id === target.item.id;
    return <MoreActionsButton label={`Opções de ${name}`} expanded={expanded}
      onClick={event => setMenu(expanded ? null : { target, anchor: event.currentTarget })} />;
  }

  function renderList(item: WatchList, nested: boolean) {
    return <div key={item.id} className="market-tree-row" data-nested={nested || undefined}
      data-active={list?.id === item.id || undefined}>
      <button type="button" className="market-tree-name" aria-pressed={list?.id === item.id} onClick={() => changeList(item)}>
        <span aria-hidden="true">≡</span>{item.name}
      </button>
      <button type="button" className="market-star" aria-label={`Marcar ${item.name} como favorita`} aria-pressed={!!item.favorite}
        onClick={() => void update(current => ({ ...current, lists: current.lists.map(other =>
          other.id === item.id ? { ...other, favorite: !other.favorite } : other) }))}>{item.favorite ? '★' : '☆'}</button>
      {actions({ type: 'list', item }, item.name)}
    </div>;
  }

  async function remove(target: Exclude<Editor, { type: 'new' }>) {
    await update(current => target.type === 'folder' ? {
      ...current,
      folders: current.folders.filter(folder => folder.id !== target.item.id),
      lists: current.lists.map(item => item.folderId === target.item.id ? { ...item, folderId: null } : item),
    } : { ...current, lists: current.lists.filter(item => item.id !== target.item.id) });
    setEditor(null);
  }

  return <div className="market-watchlist">
    <aside className="market-watch-tree" aria-label="Minhas watchlists">
      <div className="market-tools">
        <input type="search" aria-label="Buscar watchlists" placeholder="Buscar" value={query} onChange={event => setQuery(event.target.value)} />
        <button type="button" onClick={() => setEditor(editor?.type === 'new' ? null : { type: 'new' })}>+ Novo</button>
      </div>
      <div className="market-tree-heading">Minhas watchlists <span>{data.lists.length}</span></div>
      {editor && <WatchEditor key={editor.type === 'new' ? 'new' : editor.item.id} editor={editor} data={data}
        onClose={() => setEditor(null)} onRemove={remove} update={update} onSelect={setListId} />}
      {data.folders.map(folder => {
        const children = data.lists.filter(item => item.folderId === folder.id);
        const visible = matches(folder.name) ? children : children.filter(item => matches(item.name));
        if (filter && !matches(folder.name) && !visible.length) return null;
        const expanded = !folder.closed || !!filter;
        return <Fragment key={folder.id}>
          <div className="market-tree-row">
            <button type="button" className="market-tree-name" aria-expanded={expanded} onClick={() => {
              if (!filter) void update(current => ({ ...current, folders: current.folders.map(item =>
                item.id === folder.id ? { ...item, closed: !item.closed } : item) }));
            }}><span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{folder.name}</button>
            <span className="market-tree-count">{children.length}</span>
            {actions({ type: 'folder', item: folder }, folder.name)}
          </div>
          {expanded && visible.map(item => renderList(item, true))}
        </Fragment>;
      })}
      {data.lists.filter(item => item.folderId === null && matches(item.name)).map(item => renderList(item, false))}
      {menu && <ActionMenu anchor={menu.anchor} alignEnd label="Opções da Watchlist" onClose={() => setMenu(null)}>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setEditor(menu.target); setMenu(null); }}>
          {menu.target.type === 'list' ? 'Editar ou mover lista' : 'Editar pasta'}
        </button>
      </ActionMenu>}
    </aside>
    <div className="market-watch-content">
      <div className="market-tools">
        <button type="button" aria-label="Ativo anterior" disabled={index <= 0} onClick={() => selectSymbol(symbols[index - 1])}>←</button>
        <button type="button" aria-label="Próximo ativo" disabled={index >= symbols.length - 1}
          onClick={() => selectSymbol(symbols[index + 1])}>→</button>
        <button type="button" aria-expanded={adding} disabled={!list} onClick={() => setAdding(!adding)}>ADD</button>
        <span className="market-watch-count">{symbols.length} ativos · Dados fictícios</span>
      </div>
      {adding && <form className="market-tools market-ticker-form" onSubmit={event => { event.preventDefault(); void addTicker(ticker.trim().toUpperCase()); }}>
        <input autoFocus aria-label="Ticker" list={symbolOptionsId} placeholder="Ticker" value={ticker} maxLength={12}
          onChange={event => setTicker(event.target.value.toUpperCase())} />
        <datalist id={symbolOptionsId}>{DEMO_STOCKS.map(item => <option key={item.symbol} value={item.symbol} />)}</datalist>
        <button type="submit" disabled={!/^[A-Z0-9.-]{1,12}$/.test(ticker.trim())}>Adicionar</button>
      </form>}
      <div className="market-watch-table">
        <table aria-label="Ativos da Watchlist">
          <thead><tr>{columns.map(column => <th key={column} scope="col" aria-sort={column === '%D' ? 'descending' : undefined}>
            {column}{column === '%D' && <span aria-hidden="true"> ▾</span>}
          </th>)}</tr></thead>
          <tbody>{symbols.map(value => <StockRow key={value} symbol={value} selected={symbol === value} onSelect={() => selectSymbol(value)} />)}</tbody>
        </table>
        {!symbols.length && <p className="market-table-empty">{list ? 'Esta watchlist está vazia.' : 'Crie uma watchlist para adicionar ativos.'}</p>}
      </div>
    </div>
  </div>;
}

function WatchEditor({ editor, data, onClose, onRemove, update, onSelect }: {
  editor: Editor; data: MarketData; onClose: () => void; onRemove: (editor: Exclude<Editor, { type: 'new' }>) => Promise<void>;
  update: UpdateMarket; onSelect: (id: string) => void;
}) {
  const [kind, setKind] = useState<'folder' | 'list'>(editor.type === 'folder' ? 'folder' : 'list');
  const [name, setName] = useState(editor.type === 'new' ? '' : editor.item.name);
  const [folderId, setFolderId] = useState(editor.type === 'list' ? editor.item.folderId ?? '' : '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState(false);

  async function save() {
    const value = name.trim();
    if (!value) return;
    const id = editor.type === 'new' ? crypto.randomUUID() : editor.item.id;
    const saved = await update(current => {
      const destination = current.folders.some(folder => folder.id === folderId) ? folderId : null;
      const siblings = kind === 'folder' ? current.folders : current.lists.filter(item => item.folderId === destination);
      if (siblings.some(item => item.id !== id && item.name.toLocaleLowerCase() === value.toLocaleLowerCase())) return current;
      if (kind === 'folder') {
        if (editor.type === 'new') return { ...current, folders: [...current.folders, { id, name: value }] };
        return { ...current, folders: current.folders.map(item => item.id === id ? { ...item, name: value } : item) };
      }
      if (editor.type === 'new') return { ...current, lists: [...current.lists, { id, name: value, folderId: destination, symbols: [] }] };
      return { ...current, lists: current.lists.map(item => item.id === id ? { ...item, name: value, folderId: destination } : item) };
    });
    if (!saved) { setError(true); return; }
    if (kind === 'list') onSelect(id);
    onClose();
  }

  return <form className="market-watch-editor" aria-label="Configurar Watchlist" onSubmit={event => { event.preventDefault(); void save(); }}
    onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    {editor.type === 'new' && <select aria-label="Tipo" value={kind} onChange={event => setKind(event.target.value === 'folder' ? 'folder' : 'list')}>
      <option value="list">Watchlist</option><option value="folder">Pasta</option>
    </select>}
    <input autoFocus aria-label="Nome" placeholder="Nome" value={name} maxLength={80}
      onChange={event => { setName(event.target.value); setError(false); }} />
    {kind === 'list' && <select aria-label="Pasta da Watchlist" value={folderId}
      onChange={event => { setFolderId(event.target.value); setError(false); }}>
      <option value="">Sem pasta</option>
      {data.folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </select>}
    {error && <small role="alert">Esse nome já existe neste local.</small>}
    {confirmDelete && <small>{kind === 'folder' ? 'As listas ficarão sem pasta.' : 'Excluir esta watchlist?'}</small>}
    <div className="market-tools">
      <button type="submit" disabled={!name.trim() || confirmDelete}>Salvar</button>
      {editor.type !== 'new' && <button type="button" onClick={() => {
        if (confirmDelete) void onRemove(editor);
        else setConfirmDelete(true);
      }}>{confirmDelete ? 'Confirmar' : 'Excluir'}</button>}
      <button type="button" onClick={onClose}>Cancelar</button>
    </div>
  </form>;
}

function StockRow({ symbol, selected, onSelect }: { symbol: string; selected: boolean; onSelect: () => void }) {
  const item = marketStock(symbol);
  const color = (change: number | undefined) => change === undefined ? undefined : change < 0 ? 'negative' : 'positive';
  const variation = (change: number | undefined) => change === undefined ? '—' : percent.format(change / 100);
  const rs = item ? [item.rating, item.rating - 8, item.rating + 6] : ['—', '—', '—'];
  return <tr className="market-stock-row" data-selected={selected || undefined} onClick={onSelect}>
    <th scope="row"><button type="button" aria-pressed={selected} onClick={event => { event.stopPropagation(); onSelect(); }}>{symbol}</button></th>
    <td>{item?.theme ?? '—'}</td>
    <td>{item ? '1' : '—'}</td><td>{item ? '2' : '—'}</td>
    <td data-change={color(item?.daily)}>{variation(item?.daily)}</td>
    <td data-change={color(item?.weekly)}>{variation(item?.weekly)}</td>
    {rs.map((value, index) => <td key={index}>{typeof value === 'number'
      ? <span className="market-score" data-score={value >= 70 ? 'high' : value < 50 ? 'low' : 'mid'}>{value}</span> : value}</td>)}
    <td>{item ? '0,94×' : '—'}</td><td>{item ? '1,12×' : '—'}</td><td>{item ? '1,06×' : '—'}</td>
  </tr>;
}
