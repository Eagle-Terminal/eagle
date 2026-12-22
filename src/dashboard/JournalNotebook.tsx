import { lazy, Suspense, useState } from 'react';
import { DeleteForm, NameForm } from '../WorkspaceForms.tsx';
import { ActionMenu, contextMenuHandlers, MoreActionsButton } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { AccountDialog } from '../AccountPages.tsx';
import { comparePins, togglePin } from '../pinOrder.ts';
import type { ApplyAction } from '../useWorkspace.ts';
import { easternCalendarDate } from './calendarDates.ts';
import { NoteEditor } from './NoteEditor.tsx';
import { SearchField, normalizeSearch } from './SearchField.tsx';
import { emptyNotebook, journalDateLabel, journalTags } from './journalLibrary.ts';
import type { JournalNotebook, NotebookEntry } from './journalLibrary.ts';
import type { NoteToolId } from './marketNotes.ts';
import type { MarketHistory } from './marketHistory.ts';
import { JournalChart } from './JournalChart.tsx';
import { SnapshotPicker } from './JournalSnapshot.tsx';
import { FolderIcon, PinIcon } from './MarketFlags.tsx';
import type { Thesis } from './theses.ts';
import type { TeamProfile } from './teams.ts';
import type { ThesisSource } from './NotebookTheses.tsx';
import './journalNotebook.css';

const views = [['all', 'All Notes'], ['favorites', 'Favorites'], ['templates', 'Templates'],
  ['theses', 'Thesis Reports'], ['trash', 'Trash']] as const;
const NotebookTheses = lazy(() => import('./NotebookTheses.tsx'));
const initialTools: NoteToolId[] = ['bold', 'italic', 'underline', 'bullet', 'numbered'];
const titleOf = (note: NotebookEntry) => note.title.trim() || 'Untitled';

function NotebookChart({ snapshot, remove }: { snapshot: NonNullable<NotebookEntry['snapshot']>; remove?: () => void }) {
  return <div className="journal-note-chart">
    <div className="journal-bar"><strong>{snapshot.ticker} · Daily Snapshot</strong>
      <time className="journal-muted" dateTime={snapshot.capturedOn}>{journalDateLabel(snapshot.capturedOn)}</time>
      {remove && <button type="button" onClick={remove}>Remove Chart</button>}
    </div>
    <JournalChart points={snapshot.prices} label={snapshot.ticker + ' saved daily chart'} />
  </div>;
}

export function JournalNotebookPanel({ notebook = emptyNotebook, apply, history, symbol, theses = [], author, account }: {
  notebook?: JournalNotebook; apply: ApplyAction; history?: MarketHistory; symbol?: string; theses?: Thesis[]; author: string; account?: TeamProfile;
}) {
  const [view, setView] = useState('all');
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState('');
  const [folderMenu, setFolderMenu] = useState<{ anchor: HTMLButtonElement; id: string }>();
  const [folderDialog, setFolderDialog] = useState<{ id?: string; remove?: true }>();
  const [noteMenu, setNoteMenu] = useState<(MenuAnchor & { id: string })>();
  const [thesisSource, setThesisSource] = useState<ThesisSource>();
  const [chartAnchor, setChartAnchor] = useState<HTMLButtonElement>();
  const [toolIds, setTools] = useState(initialTools);
  const [drafts, setDrafts] = useState(new Map<string, Partial<NotebookEntry>>());
  const search = normalizeSearch(query);
  const rows = Object.entries(notebook.entries).filter(([, note]) => {
    if (view === 'trash' ? !note.trashed : note.trashed) return false;
    if (view === 'favorites' && !note.favorite || view === 'templates' && !note.template) return false;
    if (view.startsWith('folder:') && note.folderId !== view.slice(7)) return false;
    return normalizeSearch([note.title, note.text, ...(note.tags ?? [])].join(' ')).includes(search);
  }).sort(([, a], [, b]) => comparePins(a, b) || (b.updatedOn ?? '').localeCompare(a.updatedOn ?? ''));
  const activeFolder = notebook.folders.find(folder => view === 'folder:' + folder.id);
  const editedFolder = folderDialog?.id ? notebook.folders.find(folder => folder.id === folderDialog.id) : undefined;
  const [id, current] = rows.find(([key]) => key === selected) ?? rows[0] ?? [];
  const draft = drafts.get(id);
  const menuNote = noteMenu && notebook.entries[noteMenu.id];

  function createThesis(noteId: string, note: NotebookEntry) {
    setNoteMenu(undefined);
    setThesisSource({ id: noteId, note });
    setView('theses');
  }

  function pinNote(noteId: string) {
    return apply({ type: 'update-journal-notebook', update: state => {
      const note = state.entries[noteId];
      if (!note || note.trashed) return state;
      return { ...state, entries: { ...state.entries, [noteId]: { ...note, ...togglePin(note, Object.values(state.entries)) } } };
    } });
  }

  function editNote(noteId: string, changes: Partial<NotebookEntry>) {
    return apply({ type: 'update-journal-notebook', update: state => {
      const existing = state.entries[noteId];
      if (!existing) return state;
      return { ...state, entries: { ...state.entries, [noteId]: { ...existing,
        updatedOn: existing.manualDate ? existing.updatedOn : easternCalendarDate(), ...changes } } };
    } });
  }

  // The account can pause while an autosave is waiting for the workspace lock.
  // Keep only interrupted fields in this tab, without replaying them on resume.
  async function saveFields(noteId: string, changes: Partial<NotebookEntry>) {
    const saved = await editNote(noteId, changes);
    setDrafts(previous => {
      if (saved && !previous.has(noteId)) return previous;
      const fields = { ...previous.get(noteId) };
      if (saved) {
        for (const key of Object.keys(changes) as (keyof NotebookEntry)[]) delete fields[key];
      } else Object.assign(fields, changes);
      const next = new Map(previous);
      if (Object.keys(fields).length) next.set(noteId, fields);
      else next.delete(noteId);
      return next;
    });
    return saved;
  }

  async function createNote(template?: NotebookEntry) {
    const next = crypto.randomUUID();
    const date = easternCalendarDate();
    const entry: NotebookEntry = {
      title: template?.title ?? '', text: template?.text ?? '', html: template?.html,
      rightText: template?.rightText, rightHtml: template?.rightHtml, twoColumns: template?.twoColumns,
      sheet: template?.sheet, tags: template?.tags, snapshot: template?.snapshot,
      createdOn: date, updatedOn: date, folderId: view.startsWith('folder:') ? view.slice(7) : undefined,
    };
    if (await apply({ type: 'update-journal-notebook', update: state => ({ ...state, entries: { ...state.entries, [next]: entry } }) })) {
      setQuery('');
      setSelected(next);
      if (!entry.folderId) setView('all');
    }
  }

  return <section className="journal-notebook" aria-label="Notebook">
    <aside className="notebook-navigation" aria-label="Notebook navigation">
      <div className="section-heading notebook-heading"><h2>Notes</h2>
        <button type="button" className="market-compact-button market-plus" title="New Note" aria-label="New Note"
          onClick={() => void createNote()}>+</button>
      </div>
      <div className="notebook-links">
        {views.map(([key, label]) => <div key={key} className="dashboard-row"><button type="button" className="dashboard-link"
          aria-current={view === key ? 'page' : undefined}
          onClick={() => { setView(key); setSelected(undefined); setThesisSource(undefined); }}>{label}</button></div>)}
      </div>
      <div className="section-heading notebook-heading"><h2>Folders</h2>
        <button type="button" className="market-compact-button market-plus" title="New Folder" aria-label="New Folder" aria-haspopup="dialog"
          onClick={() => setFolderDialog({})}>+</button>
      </div>
      <div className="notebook-links">
        {notebook.folders.map(folder => <div key={folder.id} className="dashboard-row notebook-row">
          <button type="button" className="dashboard-link notebook-folder-link" aria-current={view === 'folder:' + folder.id ? 'page' : undefined}
            onClick={() => { setView('folder:' + folder.id); setSelected(undefined); }}><FolderIcon /><span>{folder.name}</span></button>
          <MoreActionsButton label={`Folder options ${folder.name}`} expanded={folderMenu?.id === folder.id} onClick={event => {
            setFolderMenu(folderMenu?.id === folder.id ? undefined : { id: folder.id, anchor: event.currentTarget });
          }} />
        </div>)}
      </div>
    </aside>
    {view === 'theses' ? <Suspense fallback={<p className="journal-empty" role="status">Loading reports…</p>}>
      <NotebookTheses key={thesisSource?.id ?? 'library'} source={thesisSource} reports={theses} author={author} account={account} apply={apply} />
    </Suspense> : <>
    <section className="journal-notebook-list" aria-label="Notebook notes">
      {activeFolder && <div className="journal-library-heading"><strong>{activeFolder.name}</strong></div>}
      <SearchField label="Search notes" placeholder="Search" value={query} onChange={setQuery} />
      <div className="notebook-links">
        {rows.map(([key, note]) => <div key={key} className="dashboard-row notebook-row market-note-row">
          <button type="button" className="dashboard-link notebook-note-link" aria-current={key === id ? 'page' : undefined} onClick={() => setSelected(key)}
            {...contextMenuHandlers(anchor => setNoteMenu({ ...anchor, id: key }))}>
            <strong>{titleOf(note)}</strong><small>{note.updatedOn ? journalDateLabel(note.updatedOn) : ''}</small>
            <span>{note.text || note.tags?.join(' · ') || '—'}</span>
            {note.snapshot && <small className="journal-note-ticker">{note.snapshot.ticker} · Chart</small>}
          </button>
          {!note.trashed && <button type="button" className="pin-button" aria-label={`Pin note ${titleOf(note)}`} aria-pressed={Boolean(note.pinned)}
            onClick={() => void pinNote(key)}><PinIcon /></button>}
          <MoreActionsButton label={`Note options ${titleOf(note)}`} expanded={noteMenu?.id === key}
            onClick={event => setNoteMenu(noteMenu?.id === key ? undefined : { id: key, anchor: event.currentTarget })} />
        </div>)}
        {!rows.length && <p className="journal-empty">No notes here yet.</p>}
      </div>
    </section>
    <div className="journal-notebook-editor" key={id ?? 'empty'}>
      {id && current ? <>
        <div className="journal-bar">
          {current.trashed ? <button type="button" onClick={() => void editNote(id, { trashed: undefined })}>Restore</button> : <>
            <button type="button" className="journal-primary" onClick={() => createThesis(id, current)}>Create Thesis</button>
            <button type="button" onClick={event => setChartAnchor(event.currentTarget)}>Add Chart</button>
          </>}
        </div>
        {current.trashed ? <div className="journal-note-readonly"><strong>{titleOf(current)}</strong><p>{current.text}</p></div> : <>
          <div className="journal-notebook-fields">
            <label>Folder<select value={current.folderId ?? ''} onChange={event => void editNote(id, { folderId: event.target.value || undefined })}>
              <option value="">None</option>
              {notebook.folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select></label>
            <label>Tags<input defaultValue={(draft?.tags ?? current.tags)?.join(', ')} maxLength={500} placeholder="Separate with commas"
              onBlur={event => {
                const tags = journalTags(event.target.value);
                if (tags.join(', ') !== (draft?.tags ?? current.tags ?? []).join(', ')) void saveFields(id, { tags });
              }} /></label>
          </div>
          {draft && <div role="status" className="journal-bar">
            Unsaved changes in this tab.
            <button type="button" onClick={() => void saveFields(id, draft)}>Retry save</button>
          </div>}
          <NoteEditor note={draft ? { ...current, ...draft } : current} saved favorites={toolIds}
            toggleFavorite={tool => setTools(previous => previous.includes(tool) ? previous.filter(item => item !== tool) : [...previous, tool])}
            onEdit={changes => saveFields(id, changes)}
            onSheetCellChange={(cell, value) => apply({ type: 'update-journal-notebook', update: state => {
              const note = state.entries[id];
              if (!note?.sheet) return state;
              const sheet = { ...note.sheet };
              if (value) sheet[cell] = value;
              else delete sheet[cell];
              return { ...state, entries: { ...state.entries, [id]: { ...note, sheet } } };
            } })} />
          {current.snapshot && <NotebookChart snapshot={current.snapshot} remove={() => void editNote(id, { snapshot: undefined })} />}
        </>}
      </> : <div className="journal-library-empty">
        <p>Create or select a note.</p>
      </div>}
    </div></>}
    {noteMenu && menuNote && <ActionMenu anchor={noteMenu.anchor} point={noteMenu.point} label="Notebook note options" onClose={() => setNoteMenu(undefined)}>
      {menuNote.trashed ? <button type="button" role="menuitem" onClick={() => {
        setNoteMenu(undefined); void editNote(noteMenu.id, { trashed: undefined });
      }}>Restore</button> : <>
        <button type="button" role="menuitem" onClick={() => createThesis(noteMenu.id, menuNote)}>Create Thesis</button>
        <hr className="action-menu-divider" />
        <button type="button" role="menuitem" onClick={() => {
          setNoteMenu(undefined); void editNote(noteMenu.id, { favorite: !menuNote.favorite });
        }}>{menuNote.favorite ? 'Remove from Favorites' : 'Add to Favorites'}</button>
        <button type="button" role="menuitem" onClick={() => {
          setNoteMenu(undefined);
          if (menuNote.template) void createNote(menuNote);
          else void editNote(noteMenu.id, { template: true });
        }}>{menuNote.template ? 'Use Template' : 'Make Template'}</button>
        <hr className="action-menu-divider" />
        <button type="button" role="menuitem" onClick={() => {
          setNoteMenu(undefined); void editNote(noteMenu.id, { trashed: true });
        }}>Move to Trash</button>
      </>}
    </ActionMenu>}
    {folderMenu && <ActionMenu anchor={folderMenu.anchor} label="Notebook folder options" onClose={() => setFolderMenu(undefined)}>
      <button type="button" role="menuitem" onClick={() => { setFolderDialog({ id: folderMenu.id }); setFolderMenu(undefined); }}>Rename</button>
      <hr className="action-menu-divider" />
      <button type="button" role="menuitem" onClick={() => { setFolderDialog({ id: folderMenu.id, remove: true }); setFolderMenu(undefined); }}>Remove Folder</button>
    </ActionMenu>}
    {folderDialog && <AccountDialog title={folderDialog.remove ? 'Remove Folder' : editedFolder ? 'Rename Folder' : 'New Folder'}
      onCancel={() => setFolderDialog(undefined)}>
      {folderDialog.remove && editedFolder ? <DeleteForm label="Remove Notebook Folder" confirmLabel="Remove Folder"
        onCancel={() => setFolderDialog(undefined)} onConfirm={async () => {
          const saved = await apply({ type: 'update-journal-notebook', update: state => ({
            folders: state.folders.filter(folder => folder.id !== editedFolder.id).map(folder =>
              folder.parentId === editedFolder.id ? { ...folder, parentId: editedFolder.parentId } : folder),
            entries: Object.fromEntries(Object.entries(state.entries).map(([key, entry]) =>
              [key, entry.folderId === editedFolder.id ? { ...entry, folderId: editedFolder.parentId } : entry])),
          }) });
          if (saved) { setView('all'); setFolderDialog(undefined); }
        }}>
        <strong>Remove {editedFolder.name}?</strong>
        <p>Its notes stay in All Notes.</p>
      </DeleteForm> : <div className="notebook-folder-form">
        <NameForm noun="folder" items={notebook.folders} item={editedFolder} onClose={() => setFolderDialog(undefined)} onSave={async name => {
          const folderId = editedFolder?.id ?? crypto.randomUUID();
          const saved = await apply({ type: 'update-journal-notebook', update: state =>
            state.folders.some(folder => folder.id !== folderId && folder.name.toLowerCase() === name.toLowerCase()) ? state
              : { ...state, folders: editedFolder ? state.folders.map(folder => folder.id === folderId ? { ...folder, name } : folder)
                : [...state.folders, { id: folderId, name }] } });
          if (saved) setView('folder:' + folderId);
          return saved;
        }} />
      </div>}
    </AccountDialog>}
    {chartAnchor && id && <ActionMenu anchor={chartAnchor} dialog label="Add Chart to Note" alignEnd onClose={() => setChartAnchor(undefined)}>
      <SnapshotPicker history={history} initial={symbol} onSave={snapshot => editNote(id, { snapshot })} onCancel={() => setChartAnchor(undefined)} />
    </ActionMenu>}
  </section>;
}
