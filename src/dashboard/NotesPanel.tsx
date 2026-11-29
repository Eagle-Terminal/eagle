import { useLayoutEffect, useRef, useState } from 'react';
import { ActionMenu, MoreActionsButton, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import type { MarketData } from './marketData.ts';
import { validTicker } from './marketData.ts';
import { normalizeSearch } from './SearchField.tsx';
import type { UpdateMarket } from './MarketPanels.tsx';
import { readNoteBook } from './marketNotes.ts';
import type { MarketNote, NoteBook } from './marketNotes.ts';

const emptyNote: MarketNote = { title: '', text: '' };
function nameOf(id: string, note: MarketNote) {
  const title = note.title.trim();
  if (validTicker(id)) return title ? `${id} · ${title}` : id;
  return title || note.text.trim().slice(0, 45) || 'Nota sem título';
}

export function NotesPanel({ data, symbol, selectSymbol, update }: {
  data: MarketData; symbol: string | null; selectSymbol: (symbol: string) => void; update: UpdateMarket;
}) {
  const book = readNoteBook(data.noteBook, data.notes);
  const [view, setView] = useState('all');
  const [folder, setFolder] = useState<string>();
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLButtonElement; mode: 'menu' | 'create' | 'move' }>();
  const [favoriteMenu, setFavoriteMenu] = useState<(MenuAnchor & { id: string })>();
  const favorites = Object.entries(book.entries).filter(([, note]) => note.favorite);
  const activeView = view === 'current' || Object.hasOwn(book.entries, view) ? view : 'all';
  const activeId = activeView === 'all' ? null : activeView === 'current' ? symbol : activeView;
  const noteRows = Object.entries(book.entries).filter(([, note]) => !folder || note.folderId === folder);

  function changeBook(change: (current: NoteBook) => NoteBook) {
    return update(current => {
      const saved = readNoteBook(current.noteBook, current.notes);
      const next = change(saved);
      return next === saved ? current : { ...current, notes: {}, noteBook: next };
    });
  }

  function changeNote(id: string, fields: Partial<MarketNote>) {
    return changeBook(current => {
      const previous = current.entries[id] ?? emptyNote;
      if (Object.entries(fields).every(([key, value]) => previous[key as keyof MarketNote] === value)) return current;
      const next = { ...previous, ...fields };
      const entries = { ...current.entries };
      if (next.title.trim() || next.text.trim() || next.favorite || next.folderId) entries[id] = next;
      else delete entries[id];
      return { ...current, entries };
    });
  }

  function openNote(id: string, fromAll: boolean) {
    if (validTicker(id)) {
      selectSymbol(id);
      setView(fromAll ? 'current' : id);
    } else setView(id);
  }

  function closeMenu(restoreFocus = false) {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }

  return <div className="market-notes">
    <div className="folder-list" role="group" aria-label="Favorites">
      {[['all', 'All'], ['current', 'Current'], ...favorites.map(([id, note]) => [id, nameOf(id, note)])].map(([id, name], index) =>
        <span className="folder-choice" key={id}>
          {index > 0 && <span className="folder-dot" aria-hidden="true">•</span>}
          <button type="button" className={`folder-link${activeView === id ? ' is-selected' : ''}`}
            title={id === 'current' ? 'Current asset' : name} aria-pressed={activeView === id}
            {...(id === 'all' || id === 'current' ? {} : contextMenuHandlers(anchor => setFavoriteMenu({ ...anchor, id })))}
            onClick={() => {
              setFolder(undefined);
              openNote(id, false);
            }}>{name}</button>
        </span>)}
    </div>
    {activeView === 'all' && <>
      {!!book.folders.length && <div className="market-note-folders" aria-label="Pastas de notas">
        {book.folders.map(item => <button key={item.id} type="button" className="folder-link" aria-pressed={folder === item.id}
          onClick={() => setFolder(folder === item.id ? undefined : item.id)}>{item.name}</button>)}
      </div>}
      <div className="market-note-list" aria-label="Todas as notas">
        {!noteRows.length && <p className="empty-list">Nenhuma nota.</p>}
        {noteRows.map(([id, note]) =>
          <div className="market-note-row" key={id}>
            <MoreActionsButton label={`Opções da nota ${nameOf(id, note)}`} expanded={menu?.id === id}
              onClick={event => setMenu(menu?.id === id ? undefined : { id, anchor: event.currentTarget, mode: 'menu' })} />
            <button type="button" className="market-note-link" onClick={() => openNote(id, true)}>
              <strong>{nameOf(id, note)}</strong><span>{note.text}</span>
            </button>
          </div>)}
      </div>
    </>}
    {activeView === 'current' && !activeId && <p className="empty-list">Select an asset in the Watchlist.</p>}
    {activeId && <NoteEditor key={activeId} id={activeId} note={book.entries[activeId] ?? emptyNote}
      onEdit={fields => changeNote(activeId, fields)} />}
    {favoriteMenu && <ActionMenu anchor={favoriteMenu.anchor} point={favoriteMenu.point} alignEnd label="Opções do favorito" onClose={() => setFavoriteMenu(undefined)}>
      <button type="button" role="menuitem" className="menu-delete" tabIndex={-1} onClick={() => {
        void changeNote(favoriteMenu.id, { favorite: false });
        setFavoriteMenu(undefined);
      }}>Excluir</button>
    </ActionMenu>}
    {menu?.mode === 'menu' && <ActionMenu anchor={menu.anchor} alignEnd label="Opções da nota" onClose={() => closeMenu()}>
      {!book.entries[menu.id]?.favorite && <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        void changeNote(menu.id, { favorite: true });
        closeMenu(true);
      }}>Adicionar aos Favorites</button>}
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'create' })}>Criar pasta</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'move' })}>Mover para pasta</button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => {
        void changeBook(current => {
          const entries = { ...current.entries };
          delete entries[menu.id];
          return { ...current, entries };
        });
        closeMenu(true);
      }}>Excluir nota</button>
    </ActionMenu>}
    {menu && menu.mode !== 'menu' && <ActionMenu anchor={menu.anchor} alignEnd dialog
      label={menu.mode === 'create' ? 'Criar pasta de notas' : 'Mover nota para pasta'} onClose={() => closeMenu()}>
      <NoteFolderForm mode={menu.mode} book={book} note={book.entries[menu.id]} onCancel={() => closeMenu(true)}
        onSubmit={async value => {
          if (menu.mode === 'move') return changeNote(menu.id, { folderId: value || undefined });
          return changeBook(current => {
            if (current.folders.some(item => normalizeSearch(item.name) === normalizeSearch(value))) return current;
            return { ...current, folders: [...current.folders, { id: crypto.randomUUID(), name: value }] };
          });
        }} />
    </ActionMenu>}
  </div>;
}

function NoteFolderForm({ mode, book, note, onSubmit, onCancel }: {
  mode: 'create' | 'move'; book: NoteBook; note: MarketNote | undefined;
  onSubmit: (value: string) => Promise<boolean>; onCancel: () => void;
}) {
  const [value, setValue] = useState(mode === 'create' ? '' : note?.folderId ?? '');
  const [error, setError] = useState(false);

  return <form className="market-popup-editor" onSubmit={async event => {
    event.preventDefault();
    if (mode === 'move' && value === (note?.folderId ?? '')) { onCancel(); return; }
    if (await onSubmit(value.trim())) onCancel();
    else setError(true);
  }}>
    {mode === 'create' ? <input aria-label="Nome da pasta de notas" placeholder="Nome da pasta" maxLength={80} value={value}
      onChange={event => { setValue(event.target.value); setError(false); }} />
      : <select aria-label="Pasta da nota" value={value} onChange={event => setValue(event.target.value)}>
        <option value="">Sem pasta</option>
        {book.folders.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>}
    {error && <small role="alert">Não foi possível salvar a pasta.</small>}
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={mode === 'create' && !value.trim()}>Salvar</button>
      <button type="button" onClick={onCancel}>Cancelar</button>
    </div>
  </form>;
}

const formatting = [
  { label: 'Negrito', text: 'B', command: 'bold' },
  { label: 'Itálico', text: 'I', command: 'italic' },
  { label: 'Sublinhado', text: 'U', command: 'underline' },
  { label: 'Reduzir fonte', text: 'A−', command: 'fontSize', value: '2' },
  { label: 'Aumentar fonte', text: 'A+', command: 'fontSize', value: '5' },
];

function NoteEditor({ id, note, onEdit }: { id: string; note: MarketNote; onEdit: (fields: Partial<MarketNote>) => Promise<boolean> }) {
  const editor = useRef<HTMLDivElement>(null);
  const lastInput = useRef<Partial<MarketNote>>(undefined);
  const pendingBodySaves = useRef(0);
  const [draftTitle, setDraftTitle] = useState<string>();
  const titleRevision = useRef(0);
  const selection = useRef<Range | null>(null);

  useLayoutEffect(() => {
    const element = editor.current;
    if (!element || pendingBodySaves.current || (lastInput.current && note.text === lastInput.current.text && note.html === lastInput.current.html)) return;
    lastInput.current = undefined;
    if (note.html) element.innerHTML = cleanNoteHtml(note.html);
    else element.textContent = note.text;
  }, [note.html, note.text]);

  function saveBody(element: HTMLDivElement) {
    const text = element.innerText ?? element.textContent ?? '';
    const html = cleanNoteHtml(element.innerHTML);
    const body = text.trim() ? text.slice(0, 5000) : '';
    const withinLimit = text.length <= 5000 && html.length <= 40000;
    const fields = { text: body, html: body && withinLimit ? html : undefined };
    if (!withinLimit) element.textContent = body;
    if (lastInput.current?.text === fields.text && lastInput.current?.html === fields.html) return;
    lastInput.current = fields;
    pendingBodySaves.current++;
    void onEdit(fields).finally(() => { pendingBodySaves.current--; });
  }

  function format(command: string, value?: string) {
    const element = editor.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    const current = document.getSelection();
    if (selection.current && element.contains(selection.current.commonAncestorContainer)) {
      current?.removeAllRanges();
      current?.addRange(selection.current);
    }
    document.execCommand(command, false, value);
    saveBody(element);
  }

  return <>
    <div className="market-tools market-note-toolbar" role="group" aria-label="Formatação da nota">
      {formatting.map(({ label, text, command, value }) => <button key={label} type="button" aria-label={label} title={label}
        data-format={command} onPointerDown={event => event.preventDefault()} onClick={() => format(command, value)}>{text}</button>)}
    </div>
    <div className="market-note-heading">
      {validTicker(id) && <strong>{id}</strong>}
      <input className="market-note-title" type="text" aria-label="Título da nota" placeholder="Título (opcional)" maxLength={120}
        value={draftTitle ?? note.title} onChange={async event => {
          const title = event.currentTarget.value;
          const revision = ++titleRevision.current;
          setDraftTitle(title);
          await onEdit({ title });
          if (titleRevision.current === revision) setDraftTitle(undefined);
        }} />
    </div>
    <div ref={editor} className="market-note-editor" contentEditable suppressContentEditableWarning={true}
      role="textbox" aria-multiline="true" aria-label="Anotações deste ativo" data-placeholder="Escreva uma nota…"
      onInput={event => saveBody(event.currentTarget)} onBlur={event => {
        const range = document.getSelection();
        selection.current = range?.rangeCount && event.currentTarget.contains(range.getRangeAt(0).commonAncestorContainer)
          ? range.getRangeAt(0).cloneRange() : null;
      }} onPaste={event => {
        event.preventDefault();
        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
        if (editor.current) saveBody(editor.current);
      }} onDrop={event => event.preventDefault()} />
  </>;
}

const noteTags = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'DIV', 'P', 'BR', 'FONT']);

function cleanNoteHtml(html: string) {
  const input = document.createElement('template');
  input.innerHTML = html;
  const output = document.createElement('div');

  function copy(node: Node, parent: HTMLElement, depth = 0) {
    if (depth >= 60) { parent.append(node.textContent ?? ''); return; }
    if (node.nodeType === Node.TEXT_NODE) { parent.append(node.textContent ?? ''); return; }
    if (!(node instanceof Element)) return;
    if (noteTags.has(node.tagName)) {
      const child = document.createElement(node.tagName.toLowerCase());
      const size = node.tagName === 'FONT' ? node.getAttribute('size') : null;
      if (size && /^[1-7]$/.test(size)) child.setAttribute('size', size);
      for (const entry of node.childNodes) copy(entry, child, depth + 1);
      parent.append(child);
    } else if (!['SCRIPT', 'STYLE'].includes(node.tagName)) {
      for (const entry of node.childNodes) copy(entry, parent, depth + 1);
    }
  }

  for (const child of input.content.childNodes) copy(child, output);
  return output.innerHTML;
}
