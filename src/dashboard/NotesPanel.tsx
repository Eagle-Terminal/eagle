import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ActionMenu, MoreActionsButton, contextMenuHandlers } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import type { DropSide, MarketData } from './marketData.ts';
import { moveWatchItem, validTicker, watchLocalDate } from './marketData.ts';
import { normalizeSearch } from './SearchField.tsx';
import type { UpdateMarket } from './MarketPanels.tsx';
import { canMoveNoteFolder, readNoteBook } from './marketNotes.ts';
import type { MarketNote, NoteBook, NoteFolder } from './marketNotes.ts';
import { useWatchDrag } from './watchDrag.ts';

const emptyNote: MarketNote = { title: '', text: '' };
type ItemKind = 'note' | 'folder';
type NotesMenu = MenuAnchor & { id: string; kind: ItemKind; mode: 'menu' | 'create' | 'move' | 'rename' | 'delete' };
const FolderIcon = () => <span className="market-note-folder-icon" aria-hidden="true">📁</span>;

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
  const [date, setDate] = useState('');
  const [ticker, setTicker] = useState('');
  const [menu, setMenu] = useState<NotesMenu>();
  const [favoriteMenu, setFavoriteMenu] = useState<MenuAnchor & { id: string; kind: ItemKind }>();
  const drag = useWatchDrag();
  const activeView = view === 'current' || Object.hasOwn(book.entries, view) ? view : 'all';
  const activeId = activeView === 'all' ? null : activeView === 'current' ? symbol : activeView;
  const entries = Object.entries(book.entries);
  const tickers = entries.map(([id]) => id).filter(validTicker).sort();
  const noteRows = entries.filter(([id, note]) => (!folder || note.folderId === folder) &&
    (!date || note.createdOn === date) && (!ticker || id === ticker));
  const menuFolder = menu?.kind === 'folder' ? book.folders.find(item => item.id === menu.id) : undefined;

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
      if (next.title.trim() || next.text.trim() || next.favorite || next.folderId) entries[id] = next;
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
    if (validTicker(id)) {
      selectSymbol(id);
      setView(fromAll ? 'current' : id);
    } else setView(id);
  }

  function closeMenu(restoreFocus = false) {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }

  function options(kind: ItemKind, id: string, name: string) {
    const expanded = menu?.kind === kind && menu.id === id;
    return <MoreActionsButton label={kind === 'folder' ? `Opções da pasta ${name}` : `Opções da nota ${name}`} expanded={expanded}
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
              setFolder(kind === 'folder' ? id : undefined);
              openNote(kind === 'folder' ? 'all' : id, false);
            }}>{kind === 'folder' && <FolderIcon />}{name}</button>
        </span>;
      })}
    </div>
    {activeView === 'all' && <>
      <div className="market-tools market-note-filters" role="group" aria-label="Filtros de notas">
        <input type="date" aria-label="Data da nota" title="Filtrar pela data de criação" value={date} max={watchLocalDate()}
          onChange={event => setDate(event.target.value)} />
        <select aria-label="Ativo da nota" value={ticker} onChange={event => setTicker(event.target.value)}>
          <option value="">Todos os ativos</option>
          {tickers.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
      </div>
      {!!book.folders.length && <div className="market-note-folders" aria-label="Pastas de notas">{renderFolders()}</div>}
      {drag.source && <div className="market-note-drop-root"
        {...drag.drop('note-root', source => source.kind === 'note' || source.kind === 'folder', source => {
          if (source.kind === 'folder') void moveFolder(source.id);
          else void changeNote(source.id, { folderId: undefined });
        }, 'vertical', () => true)}>Sem pasta</div>}
      <div className="market-note-list" aria-label="Todas as notas">
        {!noteRows.length && <p className="empty-list">Nenhuma nota.</p>}
        {noteRows.map(([id, note]) =>
          <div className="market-note-row" key={id} {...drag.drag('note', id)}>
            <button type="button" className="market-note-link" onClick={() => openNote(id, true)}>
              <strong>{nameOf(id, note)}</strong><span>{note.text}</span>
            </button>
            {options('note', id, nameOf(id, note))}
          </div>)}
      </div>
    </>}
    {activeView === 'current' && !activeId && <p className="empty-list">Select an asset in the Watchlist.</p>}
    {activeId && <NoteEditor key={activeId} id={activeId} note={book.entries[activeId] ?? emptyNote}
      onEdit={fields => changeNote(activeId, fields)} />}
    {favoriteMenu && <ActionMenu anchor={favoriteMenu.anchor} point={favoriteMenu.point} alignEnd label="Opções do favorito" onClose={() => setFavoriteMenu(undefined)}>
      <button type="button" role="menuitem" className="menu-delete" tabIndex={-1} onClick={() => {
        if (favoriteMenu.kind === 'folder') void changeFolder(favoriteMenu.id, { favorite: false });
        else void changeNote(favoriteMenu.id, { favorite: false });
        setFavoriteMenu(undefined);
      }}>Excluir</button>
    </ActionMenu>}
    {menu?.mode === 'menu' && <ActionMenu anchor={menu.anchor} alignEnd label={menu.kind === 'folder' ? 'Opções da pasta' : 'Opções da nota'}
      onClose={() => closeMenu()}>
      {!(menuFolder?.favorite ?? book.entries[menu.id]?.favorite) && <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        if (menu.kind === 'folder') void changeFolder(menu.id, { favorite: true });
        else void changeNote(menu.id, { favorite: true });
        closeMenu(true);
      }}>Adicionar aos Favorites</button>}
      {menu.kind === 'folder'
        ? <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'rename' })}>Renomear pasta</button>
        : <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'create' })}>Criar pasta</button>}
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setMenu({ ...menu, mode: 'move' })}>Mover para pasta</button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => {
        if (menu.kind === 'folder') { setMenu({ ...menu, mode: 'delete' }); return; }
        void changeBook(current => {
          const entries = { ...current.entries };
          delete entries[menu.id];
          return { ...current, entries };
        });
        closeMenu(true);
      }}>{menu.kind === 'folder' ? 'Excluir pasta' : 'Excluir nota'}</button>
    </ActionMenu>}
    {menu?.mode === 'delete' && menuFolder && <ActionMenu anchor={menu.anchor} alignEnd dialog label="Excluir pasta de notas" onClose={() => closeMenu()}>
      <DeleteForm label="Confirmar exclusão da pasta de notas" confirmLabel="Excluir" onCancel={() => closeMenu(true)} onConfirm={() => deleteFolder(menu.id)}>
        <p>Excluir “{menuFolder.name}”?</p>
        <p>As notas e subpastas serão movidas para a pasta acima.</p>
      </DeleteForm>
    </ActionMenu>}
    {menu && (menu.mode === 'create' || menu.mode === 'rename' || menu.mode === 'move') && <ActionMenu anchor={menu.anchor} alignEnd dialog
      label={menu.mode === 'create' ? 'Criar pasta de notas' : menu.mode === 'rename' ? 'Renomear pasta de notas'
        : menu.kind === 'folder' ? 'Mover pasta de notas' : 'Mover nota para pasta'} onClose={() => closeMenu()}>
      {menu.mode === 'move' ? <NoteFolderForm key="move"
        label={menu.kind === 'folder' ? 'Pasta de destino' : 'Pasta da nota'}
        folders={menu.kind === 'folder' ? book.folders.filter(item => canMoveNoteFolder(book.folders, menu.id, item.id)) : book.folders}
        initial={menu.kind === 'folder' ? menuFolder?.parentId : book.entries[menu.id]?.folderId} onCancel={() => closeMenu(true)}
        onSubmit={value => menu.kind === 'folder' ? moveFolder(menu.id, value || undefined) : changeNote(menu.id, { folderId: value || undefined })} />
        : <NoteFolderForm key="name" label="Nome da pasta de notas" initial={menuFolder?.name} onCancel={() => closeMenu(true)}
          onSubmit={value => saveFolderName(value, menu.mode === 'rename' ? menu.id : undefined)} />}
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
      <option value="">Sem pasta</option>
      {folders.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select> : <input aria-label={label} placeholder="Nome da pasta" maxLength={80} value={value}
      onChange={event => { setValue(event.target.value); setError(false); }} />}
    {error && <small role="alert">Não foi possível salvar a pasta.</small>}
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={!folders && !value.trim()}>Salvar</button>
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
