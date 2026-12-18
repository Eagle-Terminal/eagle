import { comparePins, togglePin } from '../pinOrder.ts';
import { useContext, useState } from 'react';
import type { ApplyAction } from '../useWorkspace.ts';
import { SharedNotes } from './SharedNotes.ts';
import type { JournalNotebook, NotebookEntry } from './journalLibrary.ts';
import { NotebookChart } from './JournalNotebook.tsx';
import { ActionMenu, MoreActionsButton, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import type { MarketData, WatchFlag, UpdateMarket } from './marketData.ts';
import { moveWatchItem, watchLocalDate, WATCH_FLAGS } from './marketData.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { canMoveNoteFolder, noteItemOrder, noteTicker } from './marketNotes.ts';
import type { MarketNote, NoteFolder, NoteItemKey } from './marketNotes.ts';
import { useWatchDrag } from './watchDrag.ts';
import { FlagIcon, FlagPalette, FolderColor, PinIcon } from './MarketFlags.tsx';
import { BulkActions, SelectItem, useMultiSelect } from '../MultiSelect.tsx';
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

function nameOf(id: string, note: MarketNote) {
  const title = note.title.trim();
  const ticker = noteTicker(id, note);
  if (ticker) return title ? `${ticker} · ${title}` : ticker;
  return title || (note.text || note.rightText || '').trim().slice(0, 45) || 'Untitled note';
}

export function NotesPanel({ data, symbol, selectSymbol, update, apply, draftId }: {
  data: MarketData; symbol: string | null; selectSymbol: (symbol: string) => void; update: UpdateMarket; apply: ApplyAction; draftId?: string;
}) {
  const book = useContext(SharedNotes);
  const [view, setView] = useState(draftId && symbol ? 'current' : 'all');
  const [selectedFolderId, setFolder] = useState<string>();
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
  const selection = useMultiSelect();
  const [openedNotes, setOpenedNotes] = useState<string[]>([]);
  const activeView = view === 'current' || view === 'new-general' || Object.hasOwn(book.entries, view) && !book.entries[view].trashed ? view : 'all';
  const entries = Object.entries(book.entries).filter(([, note]) => !note.trashed);
  const currentId = currentNote?.ticker === symbol ? currentNote.id :
    entries.findLast(([id, note]) => noteTicker(id, note) === symbol)?.[0];
  const activeId = activeView === 'all' ? null : activeView === 'current' ? currentId ?? symbol : activeView === 'new-general' ? generalId : activeView;
  const activeTicker = activeView === 'current' ? symbol ?? undefined : activeId ? noteTicker(activeId, book.entries[activeId]) : undefined;
  const activeNote: NotebookEntry | undefined = activeId ? book.entries[activeId] : undefined;
  const rangeStart = period ? periodStart(period) : undefined;
  const titleQuery = normalizeSearch(query);
  const foldersById = new Map(book.folders.map(item => [item.id, item]));
  const folder = selectedFolderId && foldersById.get(selectedFolderId)?.id;
  const noteRows = new Map(entries.filter(([id, note]) => {
    const day = note.updatedOn ?? note.createdOn;
    const matchesDate = rangeStart ? day ? day >= rangeStart && day <= today : period === 'year' : !date || day === date;
    return normalizeSearch(nameOf(id, note)).includes(titleQuery) && matchesDate && (!folder || note.folderId === folder) && (!flagFilter || note.flag === flagFilter) &&
      (scope === 'all' || Boolean(noteTicker(id, note)) === (scope === 'asset'));
  }));
  const rows = noteItemOrder(book).flatMap(key => {
    const isFolder = key.startsWith('folder:');
    const id = key.slice(isFolder ? 7 : 5);
    const item = isFolder ? (folder ? undefined : foldersById.get(id)) : noteRows.get(id);
    return item ? [{ key, id, item }] : [];
  }).sort((first, second) => comparePins(first.item, second.item));
  const menuFlag = flagMenu?.id ? book.entries[flagMenu.id]?.flag : flagFilter;
  const menuFolder = menu?.kind === 'folder' ? book.folders.find(item => item.id === menu.id) : undefined;
  const menuFavorite = menu?.kind === 'folder' ? menuFolder?.favorite : menu && book.entries[menu.id]?.favorite;

  function changeBook(change: (current: JournalNotebook) => JournalNotebook) {
    return apply({ type: 'update-journal-notebook', update: change });
  }

  function changeNote(id: string, change: Partial<MarketNote> | ((note: MarketNote) => Partial<MarketNote>)) {
    const createdOn = watchLocalDate();
    return changeBook(current => {
      const previous = current.entries[id] ?? { ...emptyNote, createdOn };
      if ('trashed' in previous && previous.trashed) return current;
      const fields = typeof change === 'function' ? change(previous) : change;
      if (Object.entries(fields).every(([key, value]) => previous[key as keyof MarketNote] === value)) return current;
      const editsContent = ['title', 'text', 'html', 'rightText', 'rightHtml', 'twoColumns', 'sheet'].some(key =>
        Object.hasOwn(fields, key) && previous[key as keyof MarketNote] !== fields[key as keyof MarketNote]);
      const next = { ...previous, ...(editsContent && !previous.manualDate && { updatedOn: createdOn }), ...fields };
      const entries = { ...current.entries };
      if (next.title.trim() || next.text.trim() || next.html || next.rightText?.trim() || next.rightHtml || next.sheet || next.clips?.length || ('snapshot' in next && next.snapshot) || next.favorite || next.folderId || next.flag) entries[id] = next;
      else delete entries[id];
      return { ...current, entries };
    });
  }

  function pinItem(kind: ItemKind, id: string) {
    return changeBook(current => {
      const items = [...Object.values(current.entries), ...current.folders];
      if (kind === 'folder') return { ...current, folders: current.folders.map(item => item.id === id ? { ...item, ...togglePin(item, items) } : item) };
      const item = current.entries[id];
      return item ? { ...current, entries: { ...current.entries, [id]: { ...item, ...togglePin(item, items) } } } : current;
    });
  }

  function changeFolder(id: string, fields: Partial<Omit<NoteFolder, 'id'>>) {
    return changeBook(current => ({
      ...current, folders: current.folders.map(item => item.id === id ? { ...item, ...fields } : item),
    }));
  }

  function moveFolder(id: string, parentId?: string) {
    return changeBook(current => {
      const item = current.folders.find(candidate => candidate.id === id);
      if (!item || !canMoveNoteFolder(current.folders, id, parentId)) return current;
      if (item.parentId === parentId) return current;
      const folders = current.folders.map(folder => folder.id === id ? { ...folder, parentId } : folder);
      const order = parentId ? moveWatchItem(noteItemOrder(current), key => key, 'folder:' + id, 'folder:' + parentId, 'after') : current.order;
      return { ...current, folders, order };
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

  function rowMenu(kind: ItemKind, id: string) {
    return contextMenuHandlers<HTMLDivElement>(({ anchor, point }) => {
      const button = anchor.querySelector<HTMLButtonElement>('.dashboard-more');
      if (button) setMenu({ id, kind, anchor: button, point, mode: 'menu' });
    });
  }

  function options(kind: ItemKind, id: string, name: string) {
    const expanded = menu?.kind === kind && menu.id === id;
    return <MoreActionsButton label={kind === 'folder' ? `Folder options ${name}` : `Note options ${name}`} expanded={expanded}
      onClick={event => setMenu(expanded ? undefined : { id, kind, anchor: event.currentTarget, mode: 'menu' })} />;
  }

  function dropOnRow(kind: ItemKind, id: string) {
    const target = kind + ':' + id;
    return drag.drop(target, source => (source.kind === 'note' || source.kind === 'folder') &&
      source.kind + ':' + source.id !== target, (source, side) => {
      if (side === 'inside') {
        if (source.kind === 'folder') void moveFolder(source.id, id);
        else void changeNote(source.id, { folderId: id });
        return;
      }
      void changeBook(current => ({
        ...current, order: moveWatchItem(noteItemOrder(current), key => key, source.kind + ':' + source.id, target, side),
      }));
    }, 'vertical', kind === 'folder' ? (source, event) => {
      if (source.kind === 'folder' && !canMoveNoteFolder(book.folders, source.id, id)) return false;
      const bounds = event.currentTarget.getBoundingClientRect();
      const offset = (event.clientY - bounds.top) / bounds.height;
      return offset >= .25 && offset <= .75;
    } : undefined);
  }

  function renderFolder(key: NoteItemKey, item: NoteFolder) {
    let depth = 0;
    for (let parent = item.parentId; parent; parent = foldersById.get(parent)?.parentId) depth++;
    return <div key={key} className="market-note-row market-note-folder-row"
      style={depth ? { paddingInlineStart: 9 * depth } : undefined} {...rowMenu('folder', item.id)} {...drag.drag('folder', item.id)} {...dropOnRow('folder', item.id)}>
      {selection.active && <SelectItem label={item.name} checked={selection.ids.has(key)} onChange={() => selection.toggle(key)} />}
      <FolderColor name={item.name} color={item.color} colorTitle={item.colorTitle}
        onChange={color => void changeFolder(item.id, { color })} onColorTitle={colorTitle => void changeFolder(item.id, { colorTitle })} />
      <button type="button" className="market-note-link market-note-folder-link" data-flag={item.colorTitle ? item.color : undefined} onClick={() => selection.active ? selection.toggle(key) : setFolder(item.id)}><span>{item.name}</span></button>
      <button type="button" className="pin-button" aria-label={'Pin folder ' + item.name} aria-pressed={Boolean(item.pinned)}
        onClick={() => void pinItem('folder', item.id)}><PinIcon /></button>
      {options('folder', item.id, item.name)}
    </div>;
  }

  const selectedNoteIds = entries.filter(([id]) => selection.ids.has('note:' + id)).map(([id]) => id);
  const selectedFolderIds = new Set(book.folders.filter(item => selection.ids.has('folder:' + item.id)).map(item => item.id));
  const folderDestinations = [{ id: null, label: 'No folder' }, ...book.folders.map(item => ({ id: item.id, label: item.name }))]
    .filter(option => [...selectedFolderIds].every(id => canMoveNoteFolder(book.folders, id, option.id ?? undefined)));
  function folderSelected(id?: string) {
    while (id) {
      if (selectedFolderIds.has(id)) return true;
      id = book.folders.find(item => item.id === id)?.parentId;
    }
    return false;
  }
  const shareSelection = [...book.folders.filter(item => selectedFolderIds.has(item.id)).map(item => item.name),
    ...entries.filter(([id, note]) => selectedNoteIds.includes(id) || folderSelected(note.folderId))
      .map(([id, note]) => [nameOf(id, note), note.text, note.rightText].filter(Boolean).join('\n'))].join('\n\n');

  function runBulk(mode: 'delete' | 'move' | 'copy', destination?: string | null) {
    const parentId = destination ?? undefined;
    void changeBook(current => {
      const folders = current.folders;
      const notes = { ...current.entries };
      if (mode === 'delete') {
        function remainingParent(id?: string) {
          while (id && selectedFolderIds.has(id)) id = folders.find(item => item.id === id)?.parentId;
          return id;
        }
        for (const [id, note] of Object.entries(notes)) {
          if (selectedNoteIds.includes(id)) delete notes[id];
          else if (note.folderId && selectedFolderIds.has(note.folderId)) notes[id] = { ...note, folderId: remainingParent(note.folderId) };
        }
        return { entries: notes, folders: folders.filter(item => !selectedFolderIds.has(item.id)).map(item => ({
          ...item, parentId: remainingParent(item.parentId),
        })) };
      }
      if (parentId && !folders.some(item => item.id === parentId)) return current;
      if ([...selectedFolderIds].some(id => !canMoveNoteFolder(folders, id, parentId))) return current;
      if (mode === 'move') {
        for (const id of selectedNoteIds) if (notes[id]) notes[id] = { ...notes[id], folderId: parentId };
        return { entries: notes, folders: folders.map(item => selectedFolderIds.has(item.id) ? { ...item, parentId } : item) };
      }
      const copies = new Map<string, string>();
      for (const item of folders) {
        let id: string | undefined = item.id;
        while (id && !selectedFolderIds.has(id)) id = folders.find(folder => folder.id === id)?.parentId;
        if (id) copies.set(item.id, crypto.randomUUID());
      }
      const copiedFolders = folders.filter(item => copies.has(item.id)).map(item => ({
        ...item, id: copies.get(item.id)!, parentId: copies.get(item.parentId ?? '') ?? parentId,
        name: (item.name.slice(0, 73) + ' (copy)'), favorite: undefined, pinned: undefined, pinOrder: undefined,
      }));
      for (const [id, note] of Object.entries(notes)) {
        const clonedFolder = copies.get(note.folderId ?? '');
        if (!selectedNoteIds.includes(id) && !clonedFolder) continue;
        notes['note-' + crypto.randomUUID()] = { ...note, ticker: noteTicker(id, note), folderId: clonedFolder ?? parentId,
          favorite: undefined, pinned: undefined, pinOrder: undefined };
      }
      return { entries: notes, folders: [...folders, ...copiedFolders] };
    });
    if (mode === 'delete' && folder && selectedFolderIds.has(folder)) setFolder(undefined);
    selection.exit();
  }

  const bulkActions = [
    { label: 'Open', run: () => {
      setOpenedNotes(selectedNoteIds);
      if (selectedNoteIds[0]) openNote(selectedNoteIds[0], true);
      else if (selectedFolderIds.size) setFolder([...selectedFolderIds][0]);
      selection.exit();
    } },
    { label: 'Move to', destinations: folderDestinations, run: (id?: string | null) => runBulk('move', id) },
    { label: 'Copy to', destinations: folderDestinations, run: (id?: string | null) => runBulk('copy', id) },
    { label: 'Delete', confirm: true, run: () => runBulk('delete') },
  ];

  const shortcuts: { id: string; name: string; kind?: ItemKind }[] = [
    { id: 'all', name: 'All' }, { id: 'current', name: 'Current' },
    ...entries.filter(([id, note]) => note.favorite || openedNotes.includes(id)).map(([id, note]) => ({ id, name: nameOf(id, note), kind: 'note' as const })),
    ...book.folders.filter(item => item.favorite).map(item => ({ id: item.id, name: item.name, kind: 'folder' as const })),
  ];

  return <div className="market-notes" data-watch-drag={drag.source ? true : undefined}>
    <div className="folder-list" role="group" aria-label="Favorites">
      {shortcuts.map(({ id, name, kind }, index) => {
        const selected = kind === 'folder' ? activeView === 'all' && folder === id : activeView === id && (id !== 'all' || !folder);
        return <span className="folder-choice" key={`${kind ?? 'fixed'}:${id}`}>
          {index > 0 && <span className="folder-dot" aria-hidden="true">•</span>}
          <button type="button" className={`folder-link${selected ? ' is-selected' : ''}`}
            title={id === 'current' ? 'Current asset' : name} aria-pressed={selected}
            {...(kind ? contextMenuHandlers(anchor => setFavoriteMenu({ ...anchor, id, kind })) : {})}
            onClick={() => {
              if (id === 'current') setOpenedSavedNote(false);
              selection.exit();
              setFolder(kind === 'folder' ? id : undefined);
              openNote(kind === 'folder' ? 'all' : id, false);
            }}>{name}</button>
        </span>;
      })}
    </div>
    {activeView === 'all' && <>
      {selection.active && <BulkActions count={selection.ids.size} actions={bulkActions} onExit={selection.exit} share={shareSelection} />}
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
      {drag.source && <div className="market-note-drop-root"
        {...drag.drop('note-root', source => source.kind === 'note' || source.kind === 'folder', source => {
          if (source.kind === 'folder') void moveFolder(source.id);
          else void changeNote(source.id, { folderId: undefined });
        }, 'vertical', () => true)}>No folder</div>}
      <div className="market-note-list" aria-label="All notes">
        {rows.map(({ key, id, item }) => {
          if ('name' in item) return renderFolder(key, item);
          const note = item;
          return <div className="market-note-row" key={key} data-divider-before={note.dividerBefore || undefined}
            data-divider-after={note.dividerAfter || undefined} {...rowMenu('note', id)} {...drag.drag('note', id)} {...dropOnRow('note', id)}>
            {selection.active && <SelectItem label={nameOf(id, note)} checked={selection.ids.has('note:' + id)} onChange={() => selection.toggle('note:' + id)} />}
            <button type="button" className="market-note-link" onClick={() => selection.active ? selection.toggle('note:' + id) : openNote(id, true)}>
              <strong>{nameOf(id, note)}</strong><span>{note.text || note.rightText || note.clips?.[0]?.text}</span>
            </button>
            <button type="button" className="market-flag-button market-note-flag" data-flag={note.flag}
              aria-label={`Note flag ${nameOf(id, note)}`} title={note.flag ? WATCH_FLAGS[note.flag].label : 'Note flag'}
              aria-haspopup="menu" aria-expanded={flagMenu?.id === id} onClick={event => setFlagMenu(flagMenu?.id === id ? undefined : {
                anchor: event.currentTarget, id,
              })}><FlagIcon /></button>
            <button type="button" className="pin-button" aria-label={`Pin note ${nameOf(id, note)}`} aria-pressed={Boolean(note.pinned)}
              onClick={() => void pinItem('note', id)}><PinIcon /></button>
            {options('note', id, nameOf(id, note))}
          </div>;
        })}
        {!noteRows.size && <p className="empty-list">No notes.</p>}
      </div>
    </>}
    {activeView === 'current' && !activeId && <p className="empty-list">Select an asset in the Watchlist.</p>}
    {activeId && <><NoteEditor key={activeId} chooseFormat={activeView === 'new-general'} ticker={activeTicker} note={book.entries[activeId] ?? emptyNote} saved={Object.hasOwn(book.entries, activeId)}
      onNewNote={activeView === 'new-general' ? () => setGeneralId(`note-${crypto.randomUUID()}`) :
        activeView === 'current' && symbol && (!openedSavedNote || currentNote?.ticker !== symbol) ? () => setCurrentNote({ ticker: symbol, id: `note-${crypto.randomUUID()}` }) : undefined}
      onSheetCellChange={(cell, value) => changeNote(activeId, note => {
        if (!note.sheet) return {};
        const sheet = { ...note.sheet };
        if (value) sheet[cell] = value;
        else delete sheet[cell];
        return { sheet };
      })}
      favorites={data.favoriteNoteTools ?? []} toggleFavorite={tool => void update(current => {
        const favorites = current.favoriteNoteTools ?? [];
        return { ...current, favoriteNoteTools: favorites.includes(tool) ? favorites.filter(id => id !== tool) : [...favorites, tool] };
      })} onEdit={fields => changeNote(activeId, activeTicker ? { ...fields, ticker: activeTicker } : fields)} />
      {activeNote?.snapshot && <NotebookChart snapshot={activeNote.snapshot} />}
    </>}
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
    {periodAnchor && <ActionMenu anchor={periodAnchor} label="Note period" onClose={() => setPeriodAnchor(undefined)}>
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
    {menu?.mode === 'menu' && <ActionMenu anchor={menu.anchor} point={menu.point} alignEnd label={menu.kind === 'folder' ? 'Folder options' : 'Note options'}
      onClose={() => closeMenu()}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        if (menu.kind === 'folder') void changeFolder(menu.id, { favorite: !menuFavorite });
        else void changeNote(menu.id, { favorite: !menuFavorite });
        closeMenu(true);
      }}>{menuFavorite ? 'Remove from Favorites' : 'Add to Favorites'}</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        selection.start(menu.kind + ':' + menu.id); closeMenu(true);
      }}>Select</button>
      {menu.kind === 'folder' && <hr className="action-menu-divider" />}
      {menu.kind === 'folder' && <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'rename' })}>Rename folder</button>}
      {menu.kind === 'note' && (['Before', 'After'] as const).map(side => {
        const field = side === 'Before' ? 'dividerBefore' : 'dividerAfter';
        const present = book.entries[menu.id]?.[field];
        return <button key={side} type="button" role="menuitem" tabIndex={-1} onClick={() => {
          void changeNote(menu.id, { [field]: !present }); closeMenu(true);
        }}>{present ? 'Remove' : 'Add'} divider {side === 'Before' ? 'above' : 'below'}</button>;
      })}
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'move' })}>Move to folder</button>
      {menu.kind === 'folder' && <hr className="action-menu-divider" />}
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
