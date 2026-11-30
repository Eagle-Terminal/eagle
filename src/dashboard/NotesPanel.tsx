import { useState } from 'react';
import type { ReactNode } from 'react';
import { ActionMenu, MoreActionsButton, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import type { DropSide, MarketData, WatchFlag, UpdateMarket } from './marketData.ts';
import { moveWatchItem, watchLocalDate, WATCH_FLAGS } from './marketData.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { canMoveNoteFolder, isExampleNote, noteTicker, readNoteBook } from './marketNotes.ts';
import type { MarketNote, NoteBook, NoteFolder } from './marketNotes.ts';
import { useWatchDrag } from './watchDrag.ts';
import { FlagIcon, FlagPalette, PinIcon } from './MarketFlags.tsx';
import { NoteEditor } from './NoteEditor.tsx';

const periods = [
  ['week', 'This week'], ['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'],
] as const;
const scopes = [
  ['all', 'All notes'], ['asset', 'Individual assets'], ['general', 'General notes'],
] as const;

function periodStart(period: typeof periods[number][0]) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  if (period === 'week') {
    now.setDate(now.getDate() - (now.getDay() + 6) % 7);
    return watchLocalDate(now);
  }
  const startMonth = period === 'year' ? 0 : period === 'quarter' ? Math.floor(month / 3) * 3 : month;
  return watchLocalDate(new Date(year, startMonth, 1));
}

const emptyNote: MarketNote = { title: '', text: '' };
type ItemKind = 'note' | 'folder';
type NotesMenu = MenuAnchor & { id: string; kind: ItemKind; mode: 'menu' | 'move' | 'rename' | 'delete' };
const FolderIcon = () => <span className="market-note-folder-icon" aria-hidden="true">📁</span>;

function nameOf(id: string, note: MarketNote) {
  const title = note.title.trim();
  const ticker = noteTicker(id, note);
  if (ticker) return title ? `${ticker} · ${title}` : ticker;
  return title || note.text.trim().slice(0, 45) || 'Untitled note';
}

export function NotesPanel({ data, symbol, selectSymbol, update, draftId }: {
  data: MarketData; symbol: string | null; selectSymbol: (symbol: string) => void; update: UpdateMarket; draftId?: string;
}) {
  const book = readNoteBook(data.noteBook, data.notes);
  const [view, setView] = useState(draftId && symbol ? 'current' : 'all');
  const [folder, setFolder] = useState<string>();
  const [generalId, setGeneralId] = useState<string>();
  const [currentNote, setCurrentNote] = useState<{ ticker: string; id: string } | undefined>(() => draftId && symbol ? { ticker: symbol, id: draftId } : undefined);
  const [openedSavedNote, setOpenedSavedNote] = useState(false);
  const [creation, setCreation] = useState<{ mode: 'menu' | 'folder'; anchor: HTMLButtonElement }>();
  const [searchAnchor, setSearchAnchor] = useState<HTMLButtonElement>();
  const [query, setQuery] = useState('');
  const today = watchLocalDate();
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState<typeof periods[number][0] | undefined>('year');
  const [periodAnchor, setPeriodAnchor] = useState<HTMLButtonElement>();
  const [scope, setScope] = useState<typeof scopes[number][0]>('all');
  const [flagFilter, setFlagFilter] = useState<WatchFlag>();
  const [flagMenu, setFlagMenu] = useState<{ anchor: HTMLButtonElement; id?: string }>();
  const [menu, setMenu] = useState<NotesMenu>();
  const [favoriteMenu, setFavoriteMenu] = useState<MenuAnchor & { id: string; kind: ItemKind }>();
  const drag = useWatchDrag();
  const activeView = view === 'current' || view === 'new-general' || Object.hasOwn(book.entries, view) ? view : 'all';
  const entries = Object.entries(book.entries);
  const currentId = currentNote?.ticker === symbol ? currentNote.id :
    entries.findLast(([id, note]) => noteTicker(id, note) === symbol)?.[0];
  const activeId = activeView === 'all' ? null : activeView === 'current' ? currentId ?? symbol : activeView === 'new-general' ? generalId : activeView;
  const activeTicker = activeView === 'current' ? symbol ?? undefined : activeId ? noteTicker(activeId, book.entries[activeId]) : undefined;
  const rangeStart = period ? periodStart(period) : undefined;
  const titleQuery = normalizeSearch(query);
  const noteRows = entries.filter(([id, note]) => {
    const day = note.createdOn ?? (isExampleNote(id) ? today : undefined);
    const matchesDate = rangeStart ? day !== undefined && day >= rangeStart && day <= today : !date || day === date;
    return normalizeSearch(nameOf(id, note)).includes(titleQuery) && matchesDate && (!folder || note.folderId === folder) && (!flagFilter || note.flag === flagFilter) &&
      (scope === 'all' || Boolean(noteTicker(id, note)) === (scope === 'asset'));
  }).sort(([, first], [, second]) => Number(Boolean(second.pinned)) - Number(Boolean(first.pinned)));
  const menuFlag = flagMenu?.id ? book.entries[flagMenu.id]?.flag : flagFilter;
  const menuFolder = menu?.kind === 'folder' ? book.folders.find(item => item.id === menu.id) : undefined;
  const menuFavorite = menu?.kind === 'folder' ? menuFolder?.favorite : menu && book.entries[menu.id]?.favorite;

  function changeBook(change: (current: NoteBook) => NoteBook) {
    return update(current => {
      const saved = readNoteBook(current.noteBook, current.notes);
      const next = change(saved);
      return next === saved ? current : { ...current, notes: {}, noteBook: next };
    });
  }

  function changeNote(id: string, fields: Partial<MarketNote>) {
    const createdOn = watchLocalDate();
    return changeBook(current => {
      const previous = current.entries[id] ?? { ...emptyNote, createdOn };
      if (Object.entries(fields).every(([key, value]) => previous[key as keyof MarketNote] === value)) return current;
      const next = { ...previous, ...fields };
      const entries = { ...current.entries };
      if (next.title.trim() || next.text.trim() || next.html || next.favorite || next.folderId || next.flag) entries[id] = next;
      else delete entries[id];
      return { ...current, entries };
    });
  }

  function changeFolder(id: string, fields: Partial<Omit<NoteFolder, 'id'>>) {
    return changeBook(current => ({
      ...current, folders: current.folders.map(item => item.id === id ? { ...item, ...fields } : item),
    }));
  }

  function moveFolder(id: string, parentId?: string, targetId?: string, side: DropSide = 'after') {
    return changeBook(current => {
      const item = current.folders.find(candidate => candidate.id === id);
      if (!item || !canMoveNoteFolder(current.folders, id, parentId)) return current;
      if (!targetId && item.parentId === parentId) return current;
      const moved = current.folders.map(folder => folder.id === id ? { ...folder, parentId } : folder);
      return { ...current, folders: moveWatchItem(moved, folder => folder.id, id, targetId, side) };
    });
  }

  function saveFolderName(name: string, id?: string) {
    return changeBook(current => {
      if (current.folders.some(item => item.id !== id && normalizeSearch(item.name) === normalizeSearch(name))) return current;
      const folders = id ? current.folders.map(item => item.id === id ? { ...item, name } : item)
        : [...current.folders, { id: crypto.randomUUID(), name }];
      return { ...current, folders };
    });
  }

  function deleteFolder(id: string) {
    void changeBook(current => {
      const removed = current.folders.find(item => item.id === id);
      if (!removed) return current;
      return {
        folders: current.folders.filter(item => item.id !== id).map(item =>
          item.parentId === id ? { ...item, parentId: removed.parentId } : item),
        entries: Object.fromEntries(Object.entries(current.entries).map(([id, note]) =>
          [id, note.folderId === removed.id ? { ...note, folderId: removed.parentId } : note])),
      };
    });
    if (folder === id) setFolder(menuFolder?.parentId);
    closeMenu();
  }

  function openNote(id: string, fromAll: boolean) {
    const ticker = noteTicker(id, book.entries[id]);
    if (ticker) {
      selectSymbol(ticker);
      setCurrentNote({ ticker, id });
      setOpenedSavedNote(true);
      setView(fromAll ? 'current' : id);
    } else setView(id);
  }

  function closeMenu(restoreFocus = false) {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }

  function options(kind: ItemKind, id: string, name: string) {
    const expanded = menu?.kind === kind && menu.id === id;
    return <MoreActionsButton label={kind === 'folder' ? `Folder options ${name}` : `Note options ${name}`} expanded={expanded}
      onClick={event => setMenu(expanded ? undefined : { id, kind, anchor: event.currentTarget, mode: 'menu' })} />;
  }

  function renderFolders(parentId?: string): ReactNode {
    return book.folders.filter(item => item.parentId === parentId).map(item => <div key={item.id} className="market-note-branch">
      <div className="market-note-row market-note-folder-row" {...drag.drag('folder', item.id)}
        {...drag.drop(`folder:${item.id}`, source => source.kind === 'note' ||
          source.kind === 'folder' && canMoveNoteFolder(book.folders, source.id, item.id), (source, side) => {
          if (source.kind === 'note') void changeNote(source.id, { folderId: item.id });
          else if (side === 'inside') void moveFolder(source.id, item.id);
          else void moveFolder(source.id, item.parentId, item.id, side);
        }, 'vertical', (source, event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const offset = (event.clientY - bounds.top) / bounds.height;
          return source.kind === 'note' || (offset >= .25 && offset <= .75);
        })}>
        <button type="button" className="market-note-link market-note-folder-link" aria-pressed={folder === item.id}
          onClick={() => setFolder(folder === item.id ? undefined : item.id)}><FolderIcon /><span>{item.name}</span></button>
        {options('folder', item.id, item.name)}
      </div>
      {renderFolders(item.id)}
    </div>);
  }

  const shortcuts: { id: string; name: string; kind?: ItemKind }[] = [
    { id: 'all', name: 'All' }, { id: 'current', name: 'Current' },
    ...entries.filter(([, note]) => note.favorite).map(([id, note]) => ({ id, name: nameOf(id, note), kind: 'note' as const })),
    ...book.folders.filter(item => item.favorite).map(item => ({ id: item.id, name: item.name, kind: 'folder' as const })),
  ];

  return <div className="market-notes" data-watch-drag={drag.source ? true : undefined}>
    <div className="folder-list" role="group" aria-label="Favorites">
      {shortcuts.map(({ id, name, kind }, index) => {
        const selected = kind === 'folder' ? activeView === 'all' && folder === id : activeView === id && (id !== 'all' || !folder);
        return <span className="folder-choice" key={`${kind ?? 'fixed'}:${id}`}>
          {index > 0 && <span className="folder-dot" aria-hidden="true">•</span>}
          <button type="button" className={`folder-link${selected ? ' is-selected' : ''}${kind === 'folder' ? ' market-note-folder-link' : ''}`}
            title={id === 'current' ? 'Current asset' : name} aria-pressed={selected}
            {...(kind ? contextMenuHandlers(anchor => setFavoriteMenu({ ...anchor, id, kind })) : {})}
            onClick={() => {
              if (id === 'current') setOpenedSavedNote(false);
              setFolder(kind === 'folder' ? id : undefined);
              openNote(kind === 'folder' ? 'all' : id, false);
            }}>{kind === 'folder' && <FolderIcon />}{name}</button>
        </span>;
      })}
    </div>
    {activeView === 'all' && <>
      <div className="market-tools market-note-filters" role="group" aria-label="Note filters">
        <button type="button" className="market-note-search-button" aria-label="Search notes" title="Search notes"
          aria-pressed={Boolean(query)} aria-haspopup="dialog" aria-expanded={Boolean(searchAnchor)}
          onClick={event => setSearchAnchor(searchAnchor ? undefined : event.currentTarget)}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="4" /><path d="m10 10 4 4" /></svg>
        </button>
        <div className="market-note-period">
          {!period && <input type="date" aria-label="Note date" title="Filter by note date" value={date}
            onChange={event => setDate(event.target.value)} />}
          <button type="button" aria-label="Note period" title="Note period" aria-haspopup="menu" aria-expanded={Boolean(periodAnchor)}
            onClick={event => setPeriodAnchor(periodAnchor ? undefined : event.currentTarget)}><span className="market-note-period-label">{periods.find(([id]) => id === period)?.[1]}</span>{!period && <span aria-hidden="true">▾</span>}</button>
        </div>
        <button type="button" aria-label="Filter by flag color" aria-haspopup="menu" aria-expanded={Boolean(flagMenu && !flagMenu.id)}
          className="market-note-flag-filter" data-flag={flagFilter}
          onClick={event => setFlagMenu(flagMenu && !flagMenu.id ? undefined : { anchor: event.currentTarget })}>
          {flagFilter ? WATCH_FLAGS[flagFilter].label : scopes.find(([id]) => id === scope)?.[1]}
        </button>
        <button type="button" aria-haspopup="menu" aria-expanded={Boolean(creation)}
          onClick={event => setCreation(creation?.mode === 'menu' ? undefined : { mode: 'menu', anchor: event.currentTarget })}>New</button>
      </div>
      {!!book.folders.length && <div className="market-note-folders" aria-label="Note folders">{renderFolders()}</div>}
      {drag.source && <div className="market-note-drop-root"
        {...drag.drop('note-root', source => source.kind === 'note' || source.kind === 'folder', source => {
          if (source.kind === 'folder') void moveFolder(source.id);
          else void changeNote(source.id, { folderId: undefined });
        }, 'vertical', () => true)}>No folder</div>}
      <div className="market-note-list" aria-label="All notes">
        {!noteRows.length && <p className="empty-list">No notes.</p>}
        {noteRows.map(([id, note]) =>
          <div className="market-note-row" key={id} {...drag.drag('note', id)}>
            <button type="button" className="market-note-link" onClick={() => openNote(id, true)}>
              <strong>{nameOf(id, note)}</strong><span>{note.text}</span>
            </button>
            <button type="button" className="market-flag-button market-note-flag" data-flag={note.flag}
              aria-label={`Note flag ${nameOf(id, note)}`} title={note.flag ? WATCH_FLAGS[note.flag].label : 'Note flag'}
              aria-haspopup="menu" aria-expanded={flagMenu?.id === id} onClick={event => setFlagMenu(flagMenu?.id === id ? undefined : {
                anchor: event.currentTarget, id,
              })}><FlagIcon /></button>
            <button type="button" className="pin-button" aria-label={`Pin note ${nameOf(id, note)}`} aria-pressed={Boolean(note.pinned)}
              onClick={() => void changeNote(id, { pinned: !note.pinned })}><PinIcon /></button>
            {options('note', id, nameOf(id, note))}
          </div>)}
      </div>
    </>}
    {activeView === 'current' && !activeId && <p className="empty-list">Select an asset in the Watchlist.</p>}
    {activeId && <NoteEditor key={activeId} ticker={activeTicker} note={book.entries[activeId] ?? emptyNote} saved={Object.hasOwn(book.entries, activeId)}
      onNewNote={activeView === 'new-general' ? () => setGeneralId(`note-${crypto.randomUUID()}`) :
        activeView === 'current' && symbol && (!openedSavedNote || currentNote?.ticker !== symbol) ? () => setCurrentNote({ ticker: symbol, id: `note-${crypto.randomUUID()}` }) : undefined}
      favorites={data.favoriteNoteTools ?? []} toggleFavorite={tool => void update(current => {
        const favorites = current.favoriteNoteTools ?? [];
        return { ...current, favoriteNoteTools: favorites.includes(tool) ? favorites.filter(id => id !== tool) : [...favorites, tool] };
      })} onEdit={fields => changeNote(activeId, activeTicker ? { ...fields, ticker: activeTicker } : fields)} />}
    {searchAnchor && <ActionMenu anchor={searchAnchor} label="Search note titles" dialog onClose={() => setSearchAnchor(undefined)}>
      <SearchField label="Note title search" placeholder="Search" value={query} onChange={setQuery} />
    </ActionMenu>}
    {creation?.mode === 'menu' && <ActionMenu anchor={creation.anchor} alignEnd label="New note or folder" onClose={() => setCreation(undefined)}>
      <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => setCreation({ ...creation, mode: 'folder' })}>New folder</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        setGeneralId('note-' + crypto.randomUUID());
        setView('new-general');
        setCreation(undefined);
      }}>New general</button>
    </ActionMenu>}
    {creation?.mode === 'folder' && <ActionMenu anchor={creation.anchor} alignEnd dialog label="New note folder" onClose={() => setCreation(undefined)}>
      <NoteFolderForm label="Note folder name" onCancel={() => setCreation(undefined)} onSubmit={saveFolderName} />
    </ActionMenu>}
    {periodAnchor && <ActionMenu anchor={periodAnchor} alignEnd label="Note period" onClose={() => setPeriodAnchor(undefined)}>
      <button type="button" role="menuitemradio" tabIndex={-1} aria-checked={!period} onClick={() => {
        setPeriod(undefined); setDate(today); setPeriodAnchor(undefined);
      }}>Specific date</button>
      {periods.map(([id, name]) => <button key={id} type="button" role="menuitemradio" tabIndex={-1} aria-checked={period === id}
        onClick={() => { setPeriod(id); setPeriodAnchor(undefined); }}>{name}</button>)}
    </ActionMenu>}
    {flagMenu && <ActionMenu anchor={flagMenu.anchor} alignEnd label={flagMenu.id ? 'Note flag color' : 'Note color filter'}
      onClose={() => setFlagMenu(undefined)}>
      <FlagPalette value={menuFlag} onSelect={flag => {
        if (flagMenu.id) void changeNote(flagMenu.id, { flag });
        else setFlagFilter(flag);
        flagMenu.anchor.focus({ preventScroll: true });
        setFlagMenu(undefined);
      }} />
      {flagMenu.id && menuFlag && <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        void changeNote(flagMenu.id!, { flag: undefined });
        flagMenu.anchor.focus({ preventScroll: true });
        setFlagMenu(undefined);
      }}>Clear color</button>}
      {!flagMenu.id && <div className="market-note-scope-options" role="group" aria-label="Note type">
        {scopes.map(([id, label]) => <button type="button" role="menuitemradio" tabIndex={-1} key={id} aria-checked={scope === id}
          onClick={() => {
            setScope(id);
            if (id === 'all') {
              setFlagFilter(undefined);
              flagMenu.anchor.focus({ preventScroll: true });
              setFlagMenu(undefined);
            }
          }}>{label}</button>)}
      </div>}
    </ActionMenu>}
    {favoriteMenu && <ActionMenu anchor={favoriteMenu.anchor} point={favoriteMenu.point} alignEnd label="Favorite options" onClose={() => setFavoriteMenu(undefined)}>
      <button type="button" role="menuitem" className="menu-delete" tabIndex={-1} onClick={() => {
        if (favoriteMenu.kind === 'folder') void changeFolder(favoriteMenu.id, { favorite: false });
        else void changeNote(favoriteMenu.id, { favorite: false });
        setFavoriteMenu(undefined);
      }}>Delete</button>
    </ActionMenu>}
    {menu?.mode === 'menu' && <ActionMenu anchor={menu.anchor} alignEnd label={menu.kind === 'folder' ? 'Folder options' : 'Note options'}
      onClose={() => closeMenu()}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        if (menu.kind === 'folder') void changeFolder(menu.id, { favorite: !menuFavorite });
        else void changeNote(menu.id, { favorite: !menuFavorite });
        closeMenu(true);
      }}>{menuFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</button>
      {menu.kind === 'folder' && <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'rename' })}>Rename folder</button>}
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'move' })}>Move to folder</button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => {
        if (menu.kind === 'folder') { setMenu({ ...menu, mode: 'delete' }); return; }
        void changeBook(current => {
          const entries = { ...current.entries };
          delete entries[menu.id];
          return { ...current, entries };
        });
        closeMenu(true);
      }}>{menu.kind === 'folder' ? 'Delete folder' : 'Delete note'}</button>
    </ActionMenu>}
    {menu?.mode === 'delete' && menuFolder && <ActionMenu anchor={menu.anchor} alignEnd dialog label="Delete note folder" onClose={() => closeMenu()}>
      <DeleteForm label="Confirm note folder deletion" confirmLabel="Delete" onCancel={() => closeMenu(true)} onConfirm={() => deleteFolder(menu.id)}>
        <p>Delete “{menuFolder.name}”?</p>
        <p>Notes and subfolders will move to the parent folder.</p>
      </DeleteForm>
    </ActionMenu>}
    {menu && (menu.mode === 'rename' || menu.mode === 'move') && <ActionMenu anchor={menu.anchor} alignEnd dialog
      label={menu.mode === 'rename' ? 'Rename note folder'
        : menu.kind === 'folder' ? 'Move note folder' : 'Move note to folder'} onClose={() => closeMenu()}>
      {menu.mode === 'move' ? <NoteFolderForm key="move"
        label={menu.kind === 'folder' ? 'Destination folder' : 'Note folder'}
        folders={menu.kind === 'folder' ? book.folders.filter(item => canMoveNoteFolder(book.folders, menu.id, item.id)) : book.folders}
        initial={menu.kind === 'folder' ? menuFolder?.parentId : book.entries[menu.id]?.folderId} onCancel={() => closeMenu(true)}
        onSubmit={value => menu.kind === 'folder' ? moveFolder(menu.id, value || undefined) : changeNote(menu.id, { folderId: value || undefined })} />
        : <NoteFolderForm key="name" label="Note folder name" initial={menuFolder?.name} onCancel={() => closeMenu(true)}
          onSubmit={value => saveFolderName(value, menu.id)} />}
    </ActionMenu>}
  </div>;
}

function NoteFolderForm({ label, folders, initial = '', onSubmit, onCancel }: {
  label: string; folders?: NoteFolder[]; initial?: string;
  onSubmit: (value: string) => Promise<boolean>; onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState(false);

  return <form className="market-popup-editor" onSubmit={async event => {
    event.preventDefault();
    const next = value.trim();
    if (initial === next || await onSubmit(next)) onCancel();
    else setError(true);
  }}>
    {folders ? <select aria-label={label} value={value} onChange={event => { setValue(event.target.value); setError(false); }}>
      <option value="">No folder</option>
      {folders.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select> : <input aria-label={label} placeholder="Folder name" maxLength={80} value={value}
      onChange={event => { setValue(event.target.value); setError(false); }} />}
    {error && <small role="alert">Could not save the folder.</small>}
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={!folders && !value.trim()}>Save</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
