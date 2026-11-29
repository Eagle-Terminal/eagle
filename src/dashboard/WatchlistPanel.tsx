import { Fragment, useEffect, useId, useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { normalizeSearch } from './SearchField.tsx';
import { WatchSearch } from './WatchSearch.tsx';
import type { WatchSearchResult } from './WatchSearch.tsx';
import { WatchlistTable } from './WatchlistTable.tsx';
import { DEMO_STOCKS, marketStock, moveWatchItem, validTicker, sortWatchSymbols, deleteWatchItem, duplicateWatchItem, watchLocalDate, isNumericWatchColumn } from './marketData.ts';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { WatchlistDivider } from './WatchlistDivider.tsx';
import type { DropSide, MarketData, Screener, WatchFolder, WatchList } from './marketData.ts';
import type { UpdateMarket } from './MarketPanels.tsx';
import { useWatchDrag } from './watchDrag.ts';

type ExistingItem = { kind: 'folder'; item: WatchFolder } | { kind: 'list'; item: WatchList };
type Editor = (ExistingItem & { anchor: HTMLButtonElement }) | { kind: 'folder' | 'list'; item?: undefined; anchor?: undefined };
type Menu = { type: 'new'; anchor: HTMLButtonElement } | { type: 'item'; target: ExistingItem; anchor: HTMLButtonElement };

export function WatchlistPanel({ data, symbol, selectSymbol, update }: {
  data: MarketData; symbol: string | null; selectSymbol: (symbol: string) => void; update: UpdateMarket;
}) {
  const symbolOptionsId = useId();
  const sidebarId = useId();
  const collapsed = data.treeCollapsed === true;
  const [treeQuery, setTreeQuery] = useState('');
  const [assetQuery, setAssetQuery] = useState('');
  const [menu, setMenu] = useState<Menu | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState<ExistingItem | null>(null);
  const [sharing, setSharing] = useState<ExistingItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [ticker, setTicker] = useState('');
  const treeDrag = useWatchDrag();
  const today = watchLocalDate();
  const date = data.watchDate && data.watchDate < today ? data.watchDate : today;
  const historical = date !== today;
  const missingToday = data.lists.some(list => list.history?.[today] === undefined);
  useEffect(() => {
    if (missingToday) void update(current => current);
  }, [missingToday, today, update]);

  const list = data.lists.find(item => item.id === data.listId) ?? data.lists[0];
  const screener = historical ? undefined : data.screener;
  const filter = normalizeSearch(treeQuery);
  const assetFilter = normalizeSearch(assetQuery);
  const matches = (name: string) => normalizeSearch(name).includes(filter);
  const screenedLists = screener?.kind === 'folder'
    ? data.lists.filter(item => item.folderId === screener.id)
    : data.lists.filter(item => item.id === screener?.id);
  const datedSymbols = historical ? list?.history?.[date] : undefined;
  const candidates = historical ? datedSymbols ?? [] :
    screener ? [...new Set(screenedLists.flatMap(item => item.symbols))] : list?.symbols ?? [];
  const sort = list?.sort;
  const symbols = sortWatchSymbols(candidates, historical && sort && isNumericWatchColumn(sort.id) ? undefined : sort).filter(value => {
    const stock = marketStock(value);
    if (!normalizeSearch(`${value} ${stock?.theme ?? ''}`).includes(assetFilter)) return false;
    if (!screener || screener.direction === 'all') return true;
    return stock !== undefined && (screener.direction === 'up' ? stock.daily > 0 : stock.daily < 0);
  });
  const index = symbol ? symbols.indexOf(symbol) : -1;

  function toggleFolder(folder: WatchFolder, expand?: boolean) {
    void update(current => ({ ...current, folders: current.folders.map(item =>
      item.id === folder.id ? { ...item, closed: expand ? false : !item.closed } : item) }));
  }

  const treeResults: WatchSearchResult[] = [
    ...data.folders.map(folder => ({
      key: `folder:${folder.id}`, title: folder.name, detail: 'Folder',
      choose: () => {
        setTreeQuery('');
        toggleFolder(folder, true);
        document.getElementById(`${symbolOptionsId}-folder-${folder.id}`)?.scrollIntoView?.({ block: 'nearest' });
      },
    })),
    ...data.lists.map(item => ({
      key: `list:${item.id}`, title: item.name, detail: data.folders.find(folder => folder.id === item.folderId)?.name ?? 'Watchlist',
      choose: () => {
        const folder = data.folders.find(folder => folder.id === item.folderId);
        if (folder?.closed) toggleFolder(folder, true);
        setTreeQuery('');
        changeList(item);
      },
    })),
  ].filter(item => matches(item.title));

  const listSymbols = (item: WatchList) => historical ? item.history?.[date] ?? [] : item.symbols;
  const searchAll = data.searchAllAssets === true;
  const searchableSymbols = searchAll ? [...new Set([
    ...candidates, ...data.lists.flatMap(item => [...listSymbols(item), ...item.symbols]), ...DEMO_STOCKS.map(stock => stock.symbol),
  ])] : symbols;
  const assetResults: WatchSearchResult[] = searchableSymbols.flatMap(ticker => {
    const theme = marketStock(ticker)?.theme ?? '';
    if (!normalizeSearch(`${ticker} ${theme}`).includes(assetFilter)) return [];
    const owner = list && listSymbols(list).includes(ticker) ? list : data.lists.find(item => listSymbols(item).includes(ticker));
    return [{
      key: ticker, title: ticker, detail: theme || owner?.name || '',
      choose: () => {
        if (searchAll && owner && owner.id !== list?.id) changeList(owner);
        selectSymbol(ticker);
        setAssetQuery('');
      },
    }];
  });

  function changeList(item: WatchList) {
    void update(current => ({ ...current, listId: item.id, screener: undefined }));
    setAdding(false);
    setTicker('');
  }

  function showScreener(target: ExistingItem) {
    void update(current => ({
      ...current, listId: target.kind === 'list' ? target.item.id : current.listId,
      screener: { kind: target.kind, id: target.item.id, direction: 'all' },
    }));
    setAdding(false);
    setMenu(null);
  }

  async function addTicker(value: string) {
    if (!list || !validTicker(value)) return;
    await update(current => ({
      ...current,
      symbol: value,
      lists: current.lists.map(item => item.id === list.id && !item.symbols.includes(value)
        ? { ...item, symbols: [...item.symbols, value] } : item),
    }));
    setTicker('');
    setAdding(false);
    setAssetQuery('');
  }

  function moveList(id: string, folderId: string | null, target?: string, side: DropSide = 'after') {
    void update(current => {
      const source = current.lists.find(item => item.id === id);
      if (!source || (source.flag && folderId !== source.folderId) || (folderId !== null && !current.folders.some(item => item.id === folderId)) ||
          (target && !current.lists.some(item => item.id === target && item.folderId === folderId))) return current;
      if (current.lists.some(item => item.id !== id && item.folderId === folderId &&
          normalizeSearch(item.name) === normalizeSearch(source.name))) return current;
      const lists = current.lists.map(item => item.id === id ? { ...item, folderId } : item);
      const folders = current.folders.map(item => item.id === folderId && item.closed ? { ...item, closed: false } : item);
      return { ...current, folders, lists: moveWatchItem(lists, item => item.id, id, target, side) };
    });
  }

  function actions(target: ExistingItem) {
    const menuOpen = menu?.type === 'item' && menu.target.kind === target.kind && menu.target.item.id === target.item.id;
    const editorOpen = editor?.kind === target.kind && editor.item?.id === target.item.id;
    return <MoreActionsButton label={`Opções de ${target.item.name}`} expanded={menuOpen || editorOpen}
      onClick={event => {
        const anchor = event.currentTarget;
        if (editorOpen) setEditor(null);
        setMenu(menuOpen || editorOpen ? null : { type: 'item', target, anchor });
      }} />;
  }

  function renderList(item: WatchList) {
    return <div key={item.id} className="market-tree-row market-list-row" data-nested={item.folderId !== null || undefined}
      data-active={!screener && list?.id === item.id || undefined}
      {...treeDrag.drag('list', item.id)}
      {...treeDrag.drop(`list:${item.id}`, source => source.kind === 'list' && source.id !== item.id,
        (source, side) => moveList(source.id, item.folderId, item.id, side === 'before' ? 'before' : 'after'))}>
      <button type="button" className="market-tree-name" aria-pressed={!screener && list?.id === item.id} onClick={() => changeList(item)}>
        <span aria-hidden="true">≡</span>{item.name}
      </button>
      <span className="market-asset-count" aria-label={`${listSymbols(item).length} ativos em ${item.name}`}>{listSymbols(item).length}</span>
      {actions({ kind: 'list', item })}
    </div>;
  }

  function toggleSidebar() {
    if (!collapsed) {
      setMenu(null);
      setEditor(null);
      setSharing(null);
      setDeleting(null);
    }
    void update(current => ({ ...current, treeCollapsed: !current.treeCollapsed }));
  }

  function setDirection(direction: Screener['direction']) {
    void update(current => current.screener ? { ...current, screener: { ...current.screener, direction } } : current);
  }

  const editorForm = editor && <WatchEditor key={editor.item?.id ?? editor.kind} editor={editor} data={data}
    defaultFolder={list?.folderId ?? ''} onClose={() => {
      setEditor(null);
      editor.anchor?.focus({ preventScroll: true });
    }} update={update} onShare={target => { setSharing(target); setEditor(null); }} />;

  return <div className="market-watchlist" data-watch-drag={treeDrag.source ? true : undefined}
    data-tree-right={data.treeOnRight || undefined} data-tree-collapsed={collapsed || undefined}>
    <aside id={sidebarId} className="market-watch-tree" aria-label="Pastas e watchlists" hidden={collapsed}>
      <WatchSearch label="Buscar watchlists" value={treeQuery} onChange={setTreeQuery} results={treeResults}>
        <button className="market-compact-button market-plus" type="button" aria-label="Criar pasta ou watchlist" aria-haspopup="menu"
          aria-expanded={menu?.type === 'new'} onClick={event => setMenu(menu?.type === 'new' ? null : { type: 'new', anchor: event.currentTarget })}>+</button>
      </WatchSearch>
      {deleting && <DeleteForm label={`Confirmar exclusão de ${deleting.item.name}`} confirmLabel="Excluir"
        onCancel={() => setDeleting(null)} onConfirm={() => {
          void update(current => deleteWatchItem(current, deleting.kind, deleting.item.id));
          setDeleting(null);
        }}>
        <p>Excluir “{deleting.item.name}”?</p>
        {deleting.kind === 'folder' && data.lists.some(item => item.folderId === deleting.item.id && !item.flag) &&
          <p>As watchlists da pasta ficarão sem pasta.</p>}
        {data.lists.some(item => item.flag && (deleting.kind === 'folder' ? item.folderId === deleting.item.id : item.id === deleting.item.id)) &&
          <p>As bandeiras das listas de cor excluídas serão removidas.</p>}
      </DeleteForm>}
      {sharing && <WatchShare key={sharing.item.id} target={sharing} data={data} close={() => setSharing(null)} />}
      {!editor?.anchor && editorForm}
      {data.folders.map(folder => {
        const children = data.lists.filter(item => item.folderId === folder.id);
        const visible = matches(folder.name) ? children : children.filter(item => matches(item.name));
        if (filter && !matches(folder.name) && !visible.length) return null;
        const expanded = !folder.closed || !!filter;
        return <Fragment key={folder.id}>
          <div className="market-tree-row market-tree-folder" id={`${symbolOptionsId}-folder-${folder.id}`} {...treeDrag.drag('folder', folder.id)}
            {...treeDrag.drop(`folder:${folder.id}`, source => source.kind === 'list' || source.kind === 'folder' && source.id !== folder.id,
              (source, side) => {
                if (source.kind === 'list') moveList(source.id, folder.id);
                else void update(current => ({ ...current, folders: moveWatchItem(current.folders, item => item.id, source.id,
                  folder.id, side === 'before' ? 'before' : 'after') }));
              }, 'vertical', source => source.kind === 'list')}>
            <button type="button" className="market-tree-name" aria-expanded={expanded} onClick={() => {
              if (!filter) toggleFolder(folder);
            }}><span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{folder.name}</button>
            {actions({ kind: 'folder', item: folder })}
          </div>
          {expanded && visible.map(renderList)}
        </Fragment>;
      })}
      {data.lists.filter(item => item.folderId === null && matches(item.name)).map(renderList)}
      {treeDrag.source?.kind === 'list' && <div className="market-tree-drop-root"
        {...treeDrag.drop('root', source => source.kind === 'list', source => moveList(source.id, null), 'vertical', () => true)}>Sem pasta</div>}
      {editor?.anchor && <ActionMenu anchor={editor.anchor} alignEnd dialog label={editor.kind === 'folder' ? 'Editar folder' : 'Editar watchlist'}
        onClose={() => setEditor(null)}>{editorForm}</ActionMenu>}
      {menu && <ActionMenu anchor={menu.anchor} alignEnd label="Opções da Watchlist" onClose={() => setMenu(null)}>
        {menu.type === 'new' ? <>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setEditor({ kind: 'folder' }); setMenu(null); }}>Criar folder</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setEditor({ kind: 'list' }); setMenu(null); }}>Criar watchlist</button>
        </> : <>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
            setEditor({ ...menu.target, anchor: menu.anchor });
            setMenu(null);
          }}>{menu.target.kind === 'folder' ? 'Editar folder' : 'Editar watchlist'}</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => showScreener(menu.target)}>Screener</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setSharing(menu.target); setMenu(null); }}>Share</button>
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
            const { kind, item } = menu.target;
            void update(current => duplicateWatchItem(current, kind, item.id));
            setTreeQuery('');
            setMenu(null);
          }}>Duplicate</button>
          <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => {
            setEditor(null);
            setSharing(null);
            setDeleting(menu.target);
            setMenu(null);
          }}>{menu.target.kind === 'folder' ? 'Excluir pasta' : 'Excluir watchlist'}</button>
        </>}
      </ActionMenu>}
    </aside>
    <WatchlistDivider sidebarId={sidebarId} collapsed={collapsed} onToggle={toggleSidebar} />
    <div className="market-watch-content">
      <WatchSearch label="Buscar ativos" value={assetQuery} onChange={setAssetQuery} results={assetResults}
        filters={<div className="market-search-scopes" role="group" aria-label="Escopo da busca">
          {[false, true].map(all => <button key={String(all)} type="button" aria-pressed={searchAll === all} onClick={() => {
            if (searchAll !== all) void update(current => ({ ...current, searchAllAssets: all }));
          }}>{all ? 'Todos os ativos' : 'Watchlist atual'}</button>)}
        </div>}>
        <button className="market-compact-button market-plus" type="button" aria-label="Adicionar ativo" aria-expanded={adding}
          disabled={historical || !list || !!list.flag || !!screener} onClick={() => setAdding(!adding)}>+</button>
        <input className="market-watch-date" type="date" aria-label="Data da Watchlist"
          value={date} max={today} onChange={event => {
            const selectedDate = event.target.value;
            if (selectedDate && selectedDate > today) return;
            setAdding(false);
            setAssetQuery('');
            void update(current => ({ ...current, watchDate: selectedDate && selectedDate !== today ? selectedDate : undefined }));
          }} />
        <button className="market-compact-button" type="button" aria-label="Ativo anterior" disabled={index <= 0} onClick={() => selectSymbol(symbols[index - 1])}><WatchArrow direction="left" /></button>
        <button className="market-compact-button" type="button" aria-label="Próximo ativo" disabled={index >= symbols.length - 1}
          onClick={() => selectSymbol(symbols[index + 1])}><WatchArrow direction="right" /></button>
      </WatchSearch>
      {screener && <div className="market-tools">
        <label>Screener <select value={screener.direction} onChange={event => setDirection(event.target.value as Screener['direction'])}>
          <option value="all">Todos</option><option value="up">Em alta</option><option value="down">Em baixa</option>
        </select></label>
        <button type="button" onClick={() => void update(current => ({ ...current, screener: undefined }))}>Voltar</button>
      </div>}
      {adding && !historical && <form className="market-tools market-ticker-form" onSubmit={event => { event.preventDefault(); void addTicker(ticker.trim()); }}>
        <input autoFocus aria-label="Ticker" list={symbolOptionsId} placeholder="Ticker" value={ticker} maxLength={12}
          onChange={event => setTicker(event.target.value.toUpperCase())} />
        <datalist id={symbolOptionsId}>{DEMO_STOCKS.map(item => <option key={item.symbol} value={item.symbol} />)}</datalist>
        <button type="submit" disabled={!validTicker(ticker.trim())}>Adicionar</button>
      </form>}
      <WatchlistTable key={list?.id ?? 'empty'} list={list} symbols={symbols} historical={historical} flags={historical ? undefined : data.flags} selected={symbol} selectSymbol={selectSymbol}
        update={update} rowDragEnabled={!historical && !screener} emptyMessage={historical && list && !datedSymbols ? 'Sem histórico salvo para esta data.' :
          assetFilter || screener ? 'Nenhum ativo encontrado.' :
          list ? 'Esta watchlist está vazia.' : 'Crie uma watchlist para adicionar ativos.'} />
    </div>
  </div>;
}

function WatchEditor({ editor, data, defaultFolder, onClose, update, onShare }: {
  editor: Editor; data: MarketData; defaultFolder: string; onClose: () => void; update: UpdateMarket;
  onShare: (target: ExistingItem) => void;
}) {
  const [name, setName] = useState(editor.item?.name ?? '');
  const [folderId, setFolderId] = useState(defaultFolder);
  const [error, setError] = useState(false);

  async function save() {
    const value = name.trim();
    if (!value) return;
    const id = editor.item?.id ?? crypto.randomUUID();
    const saved = await update(current => {
      const previousList = current.lists.find(list => list.id === id);
      const destination = previousList ? previousList.folderId : current.folders.some(folder => folder.id === folderId) ? folderId : null;
      const siblings = editor.kind === 'folder' ? current.folders : current.lists.filter(item => item.folderId === destination);
      if (siblings.some(item => item.id !== id && normalizeSearch(item.name) === normalizeSearch(value))) return current;
      if (editor.kind === 'folder') {
        if (!editor.item) return { ...current, folders: [...current.folders, { id, name: value }] };
        return { ...current, folders: current.folders.map(item => item.id === id ? { ...item, name: value } : item) };
      }
      if (editor.item) return { ...current, lists: current.lists.map(item => item.id === id ? { ...item, name: value } : item) };
      const folders = current.folders.map(item => item.id === destination && item.closed ? { ...item, closed: false } : item);
      return { ...current, folders, listId: id, screener: undefined,
        lists: [...current.lists, { id, name: value, folderId: destination, symbols: [] }] };
    });
    if (!saved) { setError(true); return; }
    onClose();
  }

  return <form className={editor.anchor ? 'market-popup-editor' : 'market-watch-editor'} aria-label="Configurar Watchlist"
    onSubmit={event => { event.preventDefault(); void save(); }}
    onKeyDown={event => { if (!editor.anchor && event.key === 'Escape') onClose(); }}>
    <input autoFocus={!editor.anchor} aria-label="Nome" placeholder="Nome" value={name} maxLength={80}
      onChange={event => { setName(event.target.value); setError(false); }} />
    {editor.kind === 'list' && !editor.item && <select aria-label="Pasta da Watchlist" value={folderId}
      onChange={event => { setFolderId(event.target.value); setError(false); }}>
      <option value="">Sem pasta</option>
      {data.folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </select>}
    {error && <small role="alert">Esse nome já existe neste local.</small>}
    <div className={editor.anchor ? 'market-popup-editor-actions' : 'market-tools'}>
      <button type="submit" disabled={!name.trim()}>Salvar</button>
      <button type="button" onClick={onClose}>Cancelar</button>
      {editor.item && <button type="button" onClick={() => onShare(editor)}>Share</button>}
    </div>
  </form>;
}

function WatchArrow({ direction }: { direction: 'left' | 'right' }) {
  return <svg className="market-watch-arrow" data-direction={direction} viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3.5 8h8m-4-4 4 4-4 4" />
  </svg>;
}

function WatchShare({ target, data, close }: { target: ExistingItem; data: MarketData; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const lists = target.kind === 'folder' ? data.lists.filter(list => list.folderId === target.item.id) :
    data.lists.filter(list => list.id === target.item.id);
  const shareText = (target.kind === 'folder' ? [target.item.name, ''] : []).concat(lists.map(list =>
    `${list.name}\n${list.symbols.join(', ')}`)).join('\n');
  return <div className="market-watch-editor" aria-label="Share">
    <textarea aria-label="Conteúdo para compartilhar" readOnly value={shareText} onFocus={event => event.currentTarget.select()} />
    <div className="market-tools">
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(shareText); setCopied(true); }
        catch { setCopied(false); }
      }}>Copiar</button>
      <button type="button" onClick={close}>Fechar</button>
    </div>
    {copied && <small role="status">Copiado</small>}
  </div>;
}
