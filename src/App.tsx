import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { CSSProperties, Dispatch, FormEvent } from 'react';
import { activeFolder, initialWorkspace, PAGE_NAMES, parseWorkspace, pinnedDashboards, STANDARD_PAGES, STORAGE_KEY, workspaceReducer } from './workspace.ts';
import type { Action, Workspace } from './workspace.ts';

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

function Bookmark({ name, selected, onClick }: { name: string; selected: boolean; onClick: () => void }) {
  const label = `${selected ? 'Desafixar' : 'Fixar'} ${name} ${selected ? 'da' : 'na'} barra`;
  return <button type="button" className={`bookmark${selected ? ' is-bookmarked' : ''}`} aria-label={label} aria-pressed={selected} title={label} onClick={onClick}>
    <svg viewBox="0 0 16 18" width="11" height="13" aria-hidden="true"><path d="M3.5 2h9v13.5L8 12l-4.5 3.5z" /></svg>
  </button>;
}

function FolderIcon() {
  return <svg viewBox="0 0 16 14" width="12" height="11" aria-hidden="true"><path d="M1 12V2h5l1.5 2H15v8z" /></svg>;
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

function Dropdown({ state, dispatch, panelRef, onClose, style }: {
  state: Workspace; dispatch: Dispatch<Action>; panelRef: React.RefObject<HTMLDivElement | null>; onClose: () => void; style: CSSProperties;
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
        <button type="button" className="standard-page-link" aria-current={state.view.kind === 'standard' && state.view.id === id ? 'page' : undefined} onClick={() => dispatch({ type: 'select-standard', id })}>{PAGE_NAMES[id]}</button>
        <Bookmark name={PAGE_NAMES[id]} selected={state.bookmarks[id]} onClick={() => dispatch({ type: 'toggle-standard', id })} />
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
          {folders.map(item => <button type="button" key={item.id} className={`folder-link${folder?.id === item.id ? ' is-selected' : ''}`} aria-pressed={folder?.id === item.id} title={item.name} onClick={() => {
            setEditor(null);
            dispatch({ type: 'select-folder', id: item.id });
          }}><FolderIcon /><span>{item.name}</span></button>)}
          {!folders.length && <p className="empty-list">{state.folders.length ? 'Nenhum folder encontrado.' : 'Nenhum folder criado.'}</p>}
        </div>
      </section>
      <section aria-labelledby="dashboards-heading">
        <div className="section-heading">
          <h2 id="dashboards-heading">Dashboard</h2>
          {folder && <span className="section-context" title={folder.name}>{folder.name}</span>}
          <button ref={dashboardPlus} type="button" className="section-plus" aria-label="Criar dashboard" title={folder ? 'Criar dashboard' : 'Crie ou selecione um folder primeiro'} disabled={!folder} aria-expanded={editor?.kind === 'dashboard'} onClick={() => folder && setEditor(editor?.kind === 'dashboard' ? null : { kind: 'dashboard', folderId: folder.id })}>＋</button>
        </div>
        {editor?.kind === 'dashboard' && folder && <CreateForm kind="dashboard" existingNames={folder.dashboards.map(item => item.name)} onCreate={create} onCancel={cancelEditor} />}
        <div className="dashboard-list">
          {folder && dashboards.map(item => <div className={`dashboard-row${state.view.kind === 'dashboard' && state.view.id === item.id ? ' is-current' : ''}`} key={item.id}>
            <button type="button" className="dashboard-link" title={item.name} aria-current={state.view.kind === 'dashboard' && state.view.id === item.id ? 'page' : undefined} onClick={() => dispatch({ type: 'select-dashboard', folderId: folder.id, id: item.id })}>{item.name}</button>
            <Bookmark name={item.name} selected={item.bookmarked} onClick={() => dispatch({ type: 'toggle-dashboard', folderId: folder.id, id: item.id })} />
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
  const plus = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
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
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !plus.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) { setOpen(false); plus.current?.focus(); }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function close() { setOpen(false); plus.current?.focus(); }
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
        {STANDARD_PAGES.filter(id => state.bookmarks[id]).map(id => <button type="button" className="topnav-item" key={id} aria-current={state.view.kind === 'standard' && state.view.id === id ? 'page' : undefined} onClick={() => dispatch({ type: 'select-standard', id })}>{PAGE_NAMES[id]}</button>)}
        {folder && <>
          {STANDARD_PAGES.some(id => state.bookmarks[id]) && <span className="nav-separator" aria-hidden="true" />}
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
    {open && <Dropdown state={state} dispatch={dispatch} panelRef={panel} onClose={close} style={{ left: position.left, top: position.top }} />}
  </>;
}
