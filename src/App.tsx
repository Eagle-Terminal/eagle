import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { CSSProperties, Dispatch, FormEvent, RefObject } from 'react';
import { activeFolder, initialWorkspace, PAGE_NAMES, parseWorkspace, pinnedDashboards, STANDARD_PAGES, STORAGE_KEY, visibleStandardPages, workspaceReducer } from './workspace.ts';
import type { Action, StandardPage, Workspace } from './workspace.ts';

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

function PinIcon() {
  return <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 3h8l-1 7 3 3v2H6v-2l3-3z" /><path className="pin-stem" d="M12 15v7" /></svg>;
}

function Pin({ name, selected, onClick }: { name: string; selected: boolean; onClick: () => void }) {
  const label = `${selected ? 'Desafixar' : 'Fixar'} ${name} ${selected ? 'da' : 'na'} barra`;
  return <button type="button" className={`pin-button${selected ? ' is-pinned' : ''}`} aria-label={label} aria-pressed={selected} title={label} onClick={onClick}>
    <PinIcon />
  </button>;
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

type Editor = { kind: 'folder' } | { kind: 'dashboard'; folderId: string };

function CreateForm({ kind, existingNames, onCreate, onCancel }: {
  kind: Editor['kind']; existingNames: string[]; onCreate: (name: string) => void; onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const noun = kind === 'folder' ? 'folder' : 'dashboard';
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (!value) { setError('Informe um nome.'); input.current?.focus(); return; }
    if (existingNames.some(item => item.toLocaleLowerCase() === value.toLocaleLowerCase())) { setError(`Já existe um ${noun} com esse nome.`); return; }
    onCreate(value);
  }
  return <form className="create-form" aria-label={`Criar ${noun}`} onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onCancel(); }
  }}>
    <div className="create-fields">
      <input ref={input} aria-label={`Nome do ${noun}`} placeholder={`Nome do ${noun}`} maxLength={80} value={name} onChange={event => { setName(event.target.value); setError(''); }} aria-invalid={!!error} aria-describedby={error ? 'create-error' : undefined} />
      <button type="submit" className="create-submit">Criar</button>
      <button type="button" className="close-button" aria-label="Cancelar criação" title="Cancelar" onClick={onCancel}>×</button>
    </div>
    {error && <p className="form-error" id="create-error" role="alert">{error}</p>}
  </form>;
}

function Dropdown({ state, dispatch, panelRef, onClose, style, onPinMenu }: {
  state: Workspace; dispatch: Dispatch<Action>; panelRef: RefObject<HTMLDivElement | null>; onClose: () => void; style: CSSProperties; onPinMenu: OpenPinMenu;
}) {
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const folderPlus = useRef<HTMLButtonElement>(null);
  const dashboardPlus = useRef<HTMLButtonElement>(null);
  const folder = activeFolder(state);
  const query = search.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(query);
  const folders = state.folders.filter(item => matches(item.name) || item.dashboards.some(dashboard => matches(dashboard.name)));
  const dashboards = folder?.dashboards.filter(item => matches(folder.name) || matches(item.name)) ?? [];
  useEffect(() => { input.current?.focus(); }, []);
  const cancelEditor = () => {
    const ref = editor?.kind === 'folder' ? folderPlus : dashboardPlus;
    setEditor(null);
    ref.current?.focus();
  };
  function create(name: string) {
    if (!editor) return;
    if (editor.kind === 'folder') dispatch({ type: 'create-folder', name, id: crypto.randomUUID() });
    else dispatch({ type: 'create-dashboard', folderId: editor.folderId, name, id: crypto.randomUUID() });
    setSearch('');
    cancelEditor();
  }
  return <div ref={panelRef} className="workspace-dropdown" id="workspace-dropdown" role="dialog" aria-label="Páginas e dashboards" style={style}>
    <div className="search-row">
      <label htmlFor="workspace-search">Search</label>
      <input ref={input} id="workspace-search" type="search" autoComplete="off" value={search} onChange={event => setSearch(event.target.value)} />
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
          <button ref={folderPlus} type="button" className="section-plus" aria-label="Criar folder" title="Criar folder" aria-expanded={editor?.kind === 'folder'} onClick={() => setEditor(editor?.kind === 'folder' ? null : { kind: 'folder' })}>＋</button>
        </div>
        {editor?.kind === 'folder' && <CreateForm kind="folder" existingNames={state.folders.map(item => item.name)} onCreate={create} onCancel={cancelEditor} />}
        <div className="folder-list">
          {folders.map((item, index) => <span className="folder-choice" key={item.id}><button type="button" className={`folder-link${folder?.id === item.id ? ' is-selected' : ''}`} aria-pressed={folder?.id === item.id} title={item.name} onClick={() => {
            setEditor(null);
            dispatch({ type: 'select-folder', id: item.id });
          }}>{item.name}</button>{index < folders.length - 1 && <span className="folder-dot" aria-hidden="true">•</span>}</span>)}
          {!folders.length && <p className="empty-list">{state.folders.length ? 'Nenhum folder encontrado.' : 'Nenhum folder criado.'}</p>}
        </div>
      </section>
      <section aria-labelledby="dashboards-heading">
        <div className="section-heading">
          <h2 id="dashboards-heading">Dashboard</h2>
          <button ref={dashboardPlus} type="button" className="section-plus" aria-label="Criar dashboard" title={folder ? 'Criar dashboard' : 'Crie ou selecione um folder primeiro'} disabled={!folder} aria-expanded={editor?.kind === 'dashboard'} onClick={() => folder && setEditor(editor?.kind === 'dashboard' ? null : { kind: 'dashboard', folderId: folder.id })}>＋</button>
        </div>
        {editor?.kind === 'dashboard' && folder && <CreateForm kind="dashboard" existingNames={folder.dashboards.map(item => item.name)} onCreate={create} onCancel={cancelEditor} />}
        <div className="dashboard-list">
          {folder && dashboards.map(item => <div className={`dashboard-row${state.view.kind === 'dashboard' && state.view.id === item.id ? ' is-current' : ''}`} key={item.id}>
            <button type="button" className="dashboard-link" title={item.name} aria-current={state.view.kind === 'dashboard' && state.view.id === item.id ? 'page' : undefined} onClick={() => dispatch({ type: 'select-dashboard', folderId: folder.id, id: item.id })}>{item.name}</button>
            <Pin name={item.name} selected={item.bookmarked} onClick={() => dispatch({ type: 'toggle-dashboard', folderId: folder.id, id: item.id })} />
          </div>)}
          {!dashboards.length && <p className="empty-list">{!folder ? 'Selecione um folder.' : folder.dashboards.length ? 'Nenhum dashboard encontrado.' : 'Nenhum dashboard criado.'}</p>}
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
  const folder = activeFolder(state);
  const dashboard = folder?.dashboards.find(item => state.view.kind === 'dashboard' && item.id === state.view.id);
  const title = state.view.kind === 'standard' ? PAGE_NAMES[state.view.id] : dashboard?.name ?? folder?.name ?? 'Eagle';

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
      <button ref={plus} type="button" className={`workspace-plus${open ? ' is-open' : ''}`} aria-label="Abrir páginas e dashboards" aria-expanded={open} aria-controls="workspace-dropdown" aria-haspopup="dialog" title="Páginas e dashboards" onClick={() => setOpen(value => !value)} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); }
      }}>＋</button>
      <nav className="topnav" aria-label="Navegação principal">
        {standardPages.map(id => <StandardPageButton key={id} id={id} className="topnav-item" current={state.view.kind === 'standard' && state.view.id === id} onSelect={() => dispatch({ type: 'select-standard', id })} onPinMenu={openPinMenu} />)}
        {folder && <>
          {standardPages.length > 0 && <span className="nav-separator" aria-hidden="true" />}
          <button type="button" className="topnav-folder" title={folder.name} onClick={() => dispatch({ type: 'select-folder', id: folder.id })}>{folder.name}</button>
          {pinnedDashboards(state).map(item => <button type="button" className="topnav-item topnav-dashboard" key={item.id} title={item.name} aria-current={state.view.kind === 'dashboard' && state.view.id === item.id ? 'page' : undefined} onClick={() => dispatch({ type: 'select-dashboard', folderId: folder.id, id: item.id })}>{item.name}</button>)}
        </>}
      </nav>
    </header>
    <main className="workspace" aria-label={`Página ${title}`}>
      <div className="workspace-location">
        {state.view.kind === 'dashboard' && folder && <span className="workspace-folder">{folder.name}<span aria-hidden="true"> / </span></span>}
        <h1>{title}</h1>
      </div>
    </main>
    {warning && <div className="storage-warning" role="alert"><span>{warning}</span><button type="button" className="close-button" aria-label="Fechar aviso" onClick={() => setWarning('')}>×</button></div>}
    {open && <Dropdown state={state} dispatch={dispatch} panelRef={panel} onClose={close} style={{ left: position.left, top: position.top }} onPinMenu={openPinMenu} />}
    {pinMenu && <PinMenu id={pinMenu.id} pinned={state.bookmarks[pinMenu.id]} menuRef={menu} point={pinMenu.point} onToggle={() => {
      dispatch({ type: 'toggle-standard', id: pinMenu.id });
      setPinMenu(null);
      pinMenu.anchor.isConnected ? pinMenu.anchor.focus() : plus.current?.focus();
    }} />}
  </>;
}
