import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { CSSProperties, Dispatch, FormEvent, RefObject } from 'react';
import { DashboardList, PinIcon } from './DashboardList.tsx';
import { activeFolder, allDashboards, hasDashboardName, initialWorkspace, PAGE_NAMES, parseWorkspace, STANDARD_PAGES, STORAGE_KEY, visibleDashboards, visibleStandardPages, workspaceReducer } from './workspace.ts';
import type { Action, Dashboard, Folder, LocatedDashboard, StandardPage, Workspace } from './workspace.ts';

function loadWorkspace(): { state: Workspace; warning: string } {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return { state: initialWorkspace(), warning: '' };
    const state = parseWorkspace(saved);
    return state ? { state, warning: '' } : { state: initialWorkspace(), warning: 'Não foi possível restaurar as configurações salvas neste navegador.' };
  } catch {
    return { state: initialWorkspace(), warning: 'O armazenamento deste navegador está indisponível. As alterações valerão nesta sessão.' };
  }
}

type OpenPinMenu = (id: StandardPage, anchor: HTMLButtonElement, point?: { x: number; y: number }) => void;

function StandardPageButton({ id, current, className, onSelect, onPinMenu }: {
  id: StandardPage; current: boolean; className: string; onSelect: () => void; onPinMenu: OpenPinMenu;
}) {
  return <button type="button" className={className} aria-current={current ? 'page' : undefined} aria-haspopup="menu" title="Botão direito para fixar ou desafixar" onClick={onSelect} onContextMenu={event => {
    event.preventDefault();
    onPinMenu(id, event.currentTarget, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined);
  }} onKeyDown={event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      onPinMenu(id, event.currentTarget);
    }
  }}>{PAGE_NAMES[id]}</button>;
}

function PinMenu({ id, pinned, menuRef, point, onToggle }: {
  id: StandardPage; pinned: boolean; menuRef: RefObject<HTMLDivElement | null>; point: { x: number; y: number }; onToggle: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { button.current?.focus(); }, [id, point.x, point.y]);
  return <div ref={menuRef} className="pin-menu" role="menu" aria-label={`Fixação de ${PAGE_NAMES[id]}`} style={{ left: point.x, top: point.y }}>
    <button ref={button} type="button" role="menuitem" onClick={onToggle} onKeyDown={event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') event.preventDefault();
    }}><PinIcon /><span>{pinned ? 'Desafixar da barra' : 'Fixar na barra'}</span></button>
  </div>;
}

type Editor = { kind: 'folder'; renameId?: string } | { kind: 'dashboard'; folderId: string | null };

function CreateForm({ kind, existingNames, initialName, onCreate, onCancel }: {
  kind: Editor['kind']; existingNames: string[]; initialName?: string; onCreate: (name: string) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(initialName ?? '');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    if (initialName !== undefined) input.current?.select();
  }, [initialName]);
  const noun = kind === 'folder' ? 'folder' : 'dashboard';
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value) { setError('Informe um nome.'); input.current?.focus(); return; }
    if (existingNames.some(item => item.toLocaleLowerCase() === value.toLocaleLowerCase())) { setError(`Já existe um ${noun} com esse nome.`); return; }
    onCreate(value);
  }
  return <form className="create-form" aria-label={`${initialName === undefined ? 'Criar' : 'Renomear'} ${noun}`} onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onCancel(); }
  }}>
    <div className="create-fields">
      <input ref={input} aria-label={`Nome do ${noun}`} placeholder={`Nome do ${noun}`} maxLength={80} value={name} onChange={event => { setName(event.target.value); setError(''); }} aria-invalid={!!error} aria-describedby={error ? 'create-error' : undefined} />
      <button type="submit" className="create-submit">{initialName === undefined ? 'Criar' : 'Salvar'}</button>
      <button type="button" className="close-button" aria-label={initialName === undefined ? 'Cancelar criação' : 'Cancelar renomeação'} title="Cancelar" onClick={onCancel}>×</button>
    </div>
    {error && <p className="form-error" id="create-error" role="alert">{error}</p>}
  </form>;
}

function DeleteFolderForm({ folder, looseDashboards, onConfirm, onCancel }: {
  folder: Folder; looseDashboards: Dashboard[]; onConfirm: () => void; onCancel: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  const hasConflict = folder.dashboards.some(item => hasDashboardName(looseDashboards, item.name));
  return <form className="create-form dashboard-action-form" aria-label={`Confirmar exclusão de ${folder.name}`}
    onSubmit={event => { event.preventDefault(); onConfirm(); }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); onCancel(); }
    }}>
    <p>Excluir a pasta “{folder.name}”?</p>
    {folder.dashboards.length > 0 && <p>Os dashboards vão ficar sem pasta.</p>}
    {hasConflict && <p>Nomes repetidos receberão um número.</p>}
    <div className="create-fields">
      <button type="submit" className="create-submit dashboard-confirm-delete">Excluir pasta</button>
      <button ref={cancel} type="button" className="create-submit" onClick={onCancel}>Cancelar</button>
    </div>
  </form>;
}

function Dropdown({ state, allItems, dispatch, panelRef, onClose, style, onPinMenu }: {
  state: Workspace; allItems: LocatedDashboard[]; dispatch: Dispatch<Action>; panelRef: RefObject<HTMLDivElement | null>; onClose: () => void; style: CSSProperties; onPinMenu: OpenPinMenu;
}) {
  const [search, setSearch] = useState('');
  const [editingFolders, setEditingFolders] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [folderToDelete, setFolderToDelete] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const folderPlus = useRef<HTMLButtonElement>(null);
  const dashboardPlus = useRef<HTMLButtonElement>(null);
  const folder = activeFolder(state);
  const deletingFolder = state.folders.find(item => item.id === folderToDelete?.id);
  const renamingFolder = editor?.kind === 'folder' ? state.folders.find(item => item.id === editor.renameId) : undefined;
  const query = search.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(query);
  const folders = state.folders.filter(item => matches(item.name));
  const matchingFolderIds = new Set(folders.map(item => item.id));
  const dashboards = allItems.filter(item => {
    if (query) return matches(item.name) || (item.folderId !== null && matchingFolderIds.has(item.folderId));
    return !folder || item.folderId === folder.id;
  });
  const creationGroup = folder?.dashboards ?? state.looseDashboards;
  useEffect(() => { input.current?.focus(); }, []);
  function selectFolder(id: string | null) {
    setSearch('');
    setEditor(null);
    setFolderToDelete(null);
    dispatch({ type: 'select-folder', id });
  }
  function toggleEditor(next: Editor) {
    setFolderToDelete(null);
    setEditor(current => current?.kind === next.kind ? null : next);
  }
  function toggleFolderMode() {
    setFolderToDelete(null);
    setEditingFolders(!editingFolders);
    setEditor(!editingFolders && !state.folders.length ? { kind: 'folder' } : null);
    if (!editingFolders) setSearch('');
  }
  function cancelFolderDeletion() {
    folderToDelete?.trigger.focus();
    setFolderToDelete(null);
  }
  const cancelEditor = () => {
    const ref = editor?.kind === 'folder' ? folderPlus : dashboardPlus;
    setEditor(null);
    ref.current?.focus();
  };
  function saveEditor(name: string) {
    if (!editor) return;
    if (editor.kind === 'folder' && editor.renameId) dispatch({ type: 'rename-folder', name, id: editor.renameId });
    else if (editor.kind === 'folder') dispatch({ type: 'create-folder', name, id: crypto.randomUUID() });
    else dispatch({ type: 'create-dashboard', folderId: editor.folderId, name, id: crypto.randomUUID() });
    setSearch('');
    cancelEditor();
  }
  return <div ref={panelRef} className="workspace-dropdown" id="workspace-dropdown" role="dialog" aria-label="Páginas e dashboards" style={style}>
    <div className="search-row">
      <label htmlFor="workspace-search">Search</label>
      <input ref={input} id="workspace-search" type="search" autoComplete="off" value={search} onChange={event => {
        setSearch(event.target.value);
        setEditor(null);
        setFolderToDelete(null);
      }} />
      <button type="button" className="close-button" aria-label="Fechar dropdown" title="Fechar" onClick={onClose}>×</button>
    </div>
    <div className="standard-pages">
      {STANDARD_PAGES.map(id => <div className={`standard-page${state.view.kind === 'standard' && state.view.id === id ? ' is-current' : ''}`} key={id}>
        <StandardPageButton id={id} className="standard-page-link" current={state.view.kind === 'standard' && state.view.id === id} onSelect={() => dispatch({ type: 'select-standard', id })} onPinMenu={onPinMenu} />
      </div>)}
    </div>
    <div className="dropdown-content">
      <section aria-labelledby="folders-heading">
        <div className="section-heading">
          <h2 id="folders-heading">Folders</h2>
          {editingFolders && <button type="button" className="folder-new" onClick={() => {
            setFolderToDelete(null);
            setEditor({ kind: 'folder' });
          }}>Nova pasta</button>}
          <button ref={folderPlus} type="button" className="section-plus folder-mode" aria-label="Modo de edição de pastas" title={editingFolders ? 'Sair da edição de pastas' : 'Editar ou criar pastas'} aria-pressed={editingFolders} onClick={toggleFolderMode}>＋</button>
        </div>
        {folders.length > 0 && <div className="folder-list">
          {folders.map((item, index) => <span className="folder-choice" key={item.id}>
            <button type="button" className={`folder-link${folder?.id === item.id ? ' is-selected' : ''}`} aria-pressed={editingFolders ? undefined : folder?.id === item.id} title={editingFolders ? `Renomear pasta ${item.name}` : item.name} onClick={() => {
              if (editingFolders) {
                setFolderToDelete(null);
                setEditor({ kind: 'folder', renameId: item.id });
              } else selectFolder(item.id);
            }}>{item.name}</button>
            {editingFolders && <button type="button" className="folder-remove" aria-label={`Excluir pasta ${item.name}`} title={`Excluir pasta ${item.name}`} aria-expanded={folderToDelete?.id === item.id} onClick={event => {
              setEditor(null);
              setFolderToDelete({ id: item.id, trigger: event.currentTarget });
            }}>×</button>}
            {index < folders.length - 1 && <span className="folder-dot" aria-hidden="true">•</span>}
          </span>)}
        </div>}
        {editingFolders && editor?.kind === 'folder' && <CreateForm key={editor.renameId ?? 'new-folder'} kind="folder"
          initialName={renamingFolder?.name} existingNames={state.folders.filter(item => item.id !== editor.renameId).map(item => item.name)}
          onCreate={saveEditor} onCancel={cancelEditor} />}
        {deletingFolder && <DeleteFolderForm key={deletingFolder.id} folder={deletingFolder} looseDashboards={state.looseDashboards} onCancel={cancelFolderDeletion} onConfirm={() => {
          dispatch({ type: 'delete-folder', id: deletingFolder.id });
          setFolderToDelete(null);
          setSearch('');
          folderPlus.current?.focus();
        }} />}
      </section>
      <section aria-labelledby="dashboards-heading">
        <div className="section-heading">
          <h2 id="dashboards-heading">Dashboard</h2>
          {folder && <button type="button" className="leave-folder" aria-label={`Sair da pasta ${folder.name}`} title="Sair da pasta" onClick={() => {
            selectFolder(null);
            dashboardPlus.current?.focus();
          }}>{folder.name}<span aria-hidden="true"> · Sair</span></button>}
          <button ref={dashboardPlus} type="button" className="section-plus" aria-label="Criar dashboard" title="Criar dashboard" aria-expanded={editor?.kind === 'dashboard'} onClick={() => toggleEditor({ kind: 'dashboard', folderId: folder?.id ?? null })}>＋</button>
        </div>
        {editor?.kind === 'dashboard' && <CreateForm kind="dashboard" existingNames={creationGroup.map(item => item.name)} onCreate={saveEditor} onCancel={cancelEditor} />}
        <div className="dashboard-list">
          <DashboardList key={folder?.id ?? 'root'} activeFolderId={state.activeFolderId} folders={state.folders} looseDashboards={state.looseDashboards} dashboards={dashboards} view={state.view} dispatch={dispatch} fallbackFocus={dashboardPlus} />
          {!dashboards.length && <p className="empty-list">{query ? 'Nenhum dashboard encontrado.' : 'Nenhum dashboard criado.'}</p>}
        </div>
      </section>
    </div>
  </div>;
}

export function App() {
  const [loaded] = useState(loadWorkspace);
  const [state, dispatch] = useReducer(workspaceReducer, loaded.state);
  const [warning, setWarning] = useState(loaded.warning);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 44 });
  const [pinMenu, setPinMenu] = useState<{ id: StandardPage; anchor: HTMLButtonElement; point: { x: number; y: number } } | null>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const standardPages = visibleStandardPages(state);
  const allItems = allDashboards(state);
  const dashboard = allItems.find(item => state.view.kind === 'dashboard' && item.id === state.view.id);
  const dashboardFolder = state.folders.find(folder => folder.id === dashboard?.folderId);
  const title = state.view.kind === 'standard' ? PAGE_NAMES[state.view.id] : dashboard?.name ?? 'Eagle';

  useEffect(() => {
    document.title = `${title} · Eagle`;
  }, [title]);

  useEffect(() => {
    // Do not overwrite unreadable saved data during initial mount.
    if (state === loaded.state) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch { setWarning('Não foi possível salvar as alterações neste navegador. Elas valerão nesta sessão.'); }
  }, [state, loaded.state]);

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const rect = plus.current?.getBoundingClientRect();
      if (rect) setPosition({ left: Math.max(8, Math.min(rect.left - 4, window.innerWidth - 328)), top: rect.bottom + 10 });
    };
    reposition();
    window.addEventListener('resize', reposition);
    return () => window.removeEventListener('resize', reposition);
  }, [open]);

  useEffect(() => {
    if (!open && !pinMenu) return;
    function onPointerDown(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      const insideMenu = menu.current?.contains(event.target);
      if (!insideMenu) setPinMenu(null);
      if (!insideMenu && !panel.current?.contains(event.target) && !plus.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        if (pinMenu) { setPinMenu(null); pinMenu.anchor.isConnected ? pinMenu.anchor.focus() : plus.current?.focus(); }
        else { setOpen(false); plus.current?.focus(); }
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, pinMenu]);

  function close() { setOpen(false); setPinMenu(null); plus.current?.focus(); }
  const openPinMenu: OpenPinMenu = (id, anchor, point) => {
    const rect = anchor.getBoundingClientRect();
    setPinMenu({ id, anchor, point: {
      x: Math.max(8, Math.min(point?.x ?? rect.left, window.innerWidth - 172)),
      y: Math.max(8, Math.min(point?.y ?? rect.bottom, window.innerHeight - 38)),
    } });
  };
  return <>
    <header className="topbar">
      <button type="button" className="brand" aria-label="Eagle — Home" onClick={() => dispatch({ type: 'select-standard', id: 'home' })}>
        <img src="/assets/eagle.png" className="brand-eagle" alt="" aria-hidden="true" />
        <img src="/assets/eagle-wordmark.svg" className="brand-wordmark" alt="EAGLE" />
      </button>
      <button ref={plus} type="button" className="workspace-plus" aria-label="Abrir páginas e dashboards" aria-expanded={open} aria-controls="workspace-dropdown" aria-haspopup="dialog" title="Páginas e dashboards" onClick={() => setOpen(value => !value)} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); }
      }}><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 1v10M1 6h10" fill="none" stroke="currentColor" strokeWidth="2" /></svg></button>
      <nav className="topnav" aria-label="Navegação principal">
        {standardPages.map(id => <StandardPageButton key={id} id={id} className="topnav-item" current={state.view.kind === 'standard' && state.view.id === id} onSelect={() => dispatch({ type: 'select-standard', id })} onPinMenu={openPinMenu} />)}
        {visibleDashboards(state, allItems).map(item => <button type="button" className="topnav-item topnav-dashboard" key={item.id} title={item.name} aria-current={dashboard?.id === item.id ? 'page' : undefined} onClick={() => dispatch({ type: 'select-dashboard', id: item.id })}>{item.name}</button>)}
      </nav>
    </header>
    <main className="workspace" aria-label={`Página ${title}`}>
      <div className="workspace-location">
        {dashboardFolder && <span className="workspace-folder">{dashboardFolder.name}<span aria-hidden="true"> / </span></span>}
        <h1>{title}</h1>
      </div>
    </main>
    {warning && <div className="storage-warning" role="alert"><span>{warning}</span><button type="button" className="close-button" aria-label="Fechar aviso" onClick={() => setWarning('')}>×</button></div>}
    {open && <Dropdown state={state} allItems={allItems} dispatch={dispatch} panelRef={panel} onClose={close} style={{ left: position.left, top: position.top }} onPinMenu={openPinMenu} />}
    {pinMenu && <PinMenu id={pinMenu.id} pinned={state.bookmarks[pinMenu.id]} menuRef={menu} point={pinMenu.point} onToggle={() => {
      dispatch({ type: 'toggle-standard', id: pinMenu.id });
      setPinMenu(null);
      pinMenu.anchor.isConnected ? pinMenu.anchor.focus() : plus.current?.focus();
    }} />}
  </>;
}
