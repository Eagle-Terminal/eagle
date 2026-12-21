import { useState } from 'react';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { ActionMenu } from '../ActionMenu.tsx';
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

const views = [['all', 'All Notes', '▤'], ['favorites', 'Favorites', '☆'], ['templates', 'Templates', '▧'], ['trash', 'Trash', '×']] as const;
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

export function JournalNotebookPanel({ notebook = emptyNotebook, apply, history, symbol }: {
  notebook?: JournalNotebook; apply: ApplyAction; history?: MarketHistory; symbol?: string;
}) {
  const [view, setView] = useState('all');
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState('');
  const [folderMenu, setFolderMenu] = useState<{ anchor: HTMLButtonElement; id?: string }>();
  const [removeFolder, setRemoveFolder] = useState(false);
  const [chartAnchor, setChartAnchor] = useState<HTMLButtonElement>();
  const [toolIds, setTools] = useState(initialTools);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState(new Map<string, Partial<NotebookEntry>>());
  const search = normalizeSearch(query);
  const rows = Object.entries(notebook.entries).filter(([, note]) => {
    if (view === 'trash' ? !note.trashed : note.trashed) return false;
    if (view === 'favorites' && !note.favorite || view === 'templates' && !note.template) return false;
    if (view.startsWith('folder:') && note.folderId !== view.slice(7)) return false;
    return normalizeSearch([note.title, note.text, ...(note.tags ?? [])].join(' ')).includes(search);
  }).sort(([, a], [, b]) => (b.updatedOn ?? '').localeCompare(a.updatedOn ?? ''));
  const activeFolder = notebook.folders.find(folder => view === 'folder:' + folder.id);
  const editedFolder = folderMenu?.id ? notebook.folders.find(folder => folder.id === folderMenu.id) : undefined;
  const [id, current] = rows.find(([key]) => key === selected) ?? rows[0] ?? [];
  const draft = drafts.get(id);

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
    <aside className="journal-library-navigation" aria-label="Notebook navigation">
      <button type="button" className="journal-primary" onClick={() => void createNote()}>+ New Note</button>
      <div className="journal-library-list">
        {views.map(([key, label, icon]) => <button key={key} type="button" aria-pressed={view === key}
          onClick={() => { setView(key); setSelected(undefined); }}><span className="journal-note-icon" aria-hidden="true">{icon}</span>{label}</button>)}
      </div>
      <div className="journal-library-heading"><span>Folders</span>
        <button type="button" className="market-compact-button market-plus" title="New Folder" aria-label="New Folder"
          onClick={event => { setError(''); setRemoveFolder(false); setFolderMenu({ anchor: event.currentTarget }); }}>+</button>
      </div>
      <div className="journal-library-list">
        {notebook.folders.map(folder => <button key={folder.id} type="button" aria-pressed={view === 'folder:' + folder.id}
          onClick={() => { setView('folder:' + folder.id); setSelected(undefined); }}><span className="journal-note-icon" aria-hidden="true">▱</span>{folder.name}</button>)}
      </div>
    </aside>
    <section className="journal-notebook-list" aria-label="Notebook notes">
      {activeFolder && <div className="journal-library-heading"><strong>{activeFolder.name}</strong>
        <button type="button" className="market-compact-button" aria-label="Folder Settings" title="Folder Settings"
          onClick={event => { setError(''); setRemoveFolder(false); setFolderMenu({ anchor: event.currentTarget, id: activeFolder.id }); }}>⋯</button></div>}
      <SearchField label="Search notes" placeholder="Search notes" value={query} onChange={setQuery} />
      <div className="journal-library-list">
        {rows.map(([key, note]) => <button type="button" key={key} aria-pressed={key === id} onClick={() => setSelected(key)}>
          <strong>{titleOf(note)}</strong><small>{note.updatedOn ? journalDateLabel(note.updatedOn) : ''}</small>
          <span>{note.text || note.tags?.join(' · ') || '—'}</span>
          {note.snapshot && <small className="journal-note-ticker">{note.snapshot.ticker} · Chart</small>}
        </button>)}
        {!rows.length && <p className="journal-empty">No notes here yet.</p>}
      </div>
    </section>
    <div className="journal-notebook-editor" key={id ?? 'empty'}>
      {id && current ? <>
        <div className="journal-bar">
          {current.trashed ? <button type="button" onClick={() => void editNote(id, { trashed: undefined })}>Restore</button> : <>
            <button type="button" aria-pressed={!!current.favorite} onClick={() => void editNote(id, { favorite: !current.favorite })}>Favorite</button>
            {current.template
              ? <button type="button" onClick={() => void createNote(current)}>Use Template</button>
              : <button type="button" onClick={() => void editNote(id, { template: true })}>Make Template</button>}
            <button type="button" onClick={event => setChartAnchor(event.currentTarget)}>Add Chart</button>
            <button type="button" onClick={() => void editNote(id, { trashed: true })}>Trash</button>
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
        <strong>Trading Notebook</strong>
        <button type="button" className="journal-primary" onClick={() => void createNote()}>New Note</button>
      </div>}
    </div>
    {folderMenu && <ActionMenu anchor={folderMenu.anchor} dialog label={editedFolder ? 'Folder Settings' : 'New Folder'}
      onClose={() => setFolderMenu(undefined)}>
      {removeFolder && editedFolder ? <DeleteForm label="Remove Notebook Folder" confirmLabel="Remove Folder"
        onCancel={() => setRemoveFolder(false)} onConfirm={async () => {
          const saved = await apply({ type: 'update-journal-notebook', update: state => ({
            folders: state.folders.filter(folder => folder.id !== editedFolder.id).map(folder =>
              folder.parentId === editedFolder.id ? { ...folder, parentId: editedFolder.parentId } : folder),
            entries: Object.fromEntries(Object.entries(state.entries).map(([key, entry]) =>
              [key, entry.folderId === editedFolder.id ? { ...entry, folderId: editedFolder.parentId } : entry])),
          }) });
          if (saved) { setView('all'); setFolderMenu(undefined); }
        }}>
        <strong>Remove {editedFolder.name}?</strong>
        <p>Its notes stay in All Notes.</p>
      </DeleteForm> : <form className="journal-form" onSubmit={async event => {
        event.preventDefault();
        const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
        if (!name) return;
        const folderId = editedFolder?.id ?? crypto.randomUUID();
        const saved = await apply({ type: 'update-journal-notebook', update: state =>
          state.folders.some(folder => folder.id !== folderId && folder.name.toLowerCase() === name.toLowerCase()) ? state
            : { ...state, folders: editedFolder ? state.folders.map(folder => folder.id === folderId ? { ...folder, name } : folder)
              : [...state.folders, { id: folderId, name }] } });
        if (saved) { setView('folder:' + folderId); setFolderMenu(undefined); }
        else setError('Could not save this folder. Choose a unique name.');
      }}>
        <label>Folder Name<input name="name" maxLength={80} defaultValue={editedFolder?.name} required /></label>
        {error && <span role="alert">{error}</span>}
        <div className="journal-bar">
          {editedFolder && <button type="button" onClick={() => setRemoveFolder(true)}>Remove</button>}
          <button type="submit" className="journal-primary">{editedFolder ? 'Save Folder' : 'Create Folder'}</button>
        </div>
      </form>}
    </ActionMenu>}
    {chartAnchor && id && <ActionMenu anchor={chartAnchor} dialog label="Add Chart to Note" alignEnd onClose={() => setChartAnchor(undefined)}>
      <SnapshotPicker history={history} initial={symbol} onSave={snapshot => editNote(id, { snapshot })} onCancel={() => setChartAnchor(undefined)} />
    </ActionMenu>}
  </section>;
}
