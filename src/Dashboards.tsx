import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ActionMenu } from './ActionMenu.tsx';
import { DeleteForm, NameForm } from './WorkspaceForms.tsx';
import { CLASSIC_FOLDER_ID, CLASSIC_FOLDER_NAME, dashboardIsPinned, hasName, isClassicDashboard } from './workspace.ts';
import type { Folder, LocatedDashboard, Workspace } from './workspace.ts';
import type { ApplyAction } from './useWorkspace.ts';

const dashboardActions = [
  { id: 'separator', label: 'Adicionar separador', icon: 'M3 5h12M3 9h8M3 13h5m4-1h4m-2-2v4' },
  { id: 'edit', label: 'Editar', icon: 'm3 11-1 4 4-1L15 5l-3-3zM10.5 3.5l3 3' },
  { id: 'move', label: 'Mover para…', icon: 'M2 4h5l2 2h7v8H2zM6 10h6m-2-2 2 2-2 2' },
  { id: 'delete', label: 'Excluir', icon: 'M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4' },
] as const;
type MenuAction = typeof dashboardActions[number]['id'];
type DashboardControl = { id: string; action: 'menu' | Exclude<MenuAction, 'separator'>; anchor: HTMLButtonElement };

function PinIcon() {
  return <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 3h8l-1 7 3 3v2H6v-2l3-3z" /><path className="pin-stem" d="M12 15v7" /></svg>;
}

function DashboardMenu({ item, anchor, onClose, onAction }: {
  item: LocatedDashboard; anchor: HTMLButtonElement; onClose: () => void; onAction: (action: MenuAction) => void;
}) {
  return <ActionMenu anchor={anchor} alignEnd label={`Ações de ${item.name}`} onClose={onClose}>
    {dashboardActions.map(({ id, label, icon }) => <button key={id} type="button" role="menuitem" tabIndex={-1}
      className={id === 'delete' ? 'menu-delete' : undefined} onClick={() => onAction(id)}>
      <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d={icon} /></svg>
      {id === 'separator' && item.separatorAfter ? 'Remover separador' : label}
    </button>)}
  </ActionMenu>;
}

function MoveDashboardForm({ item, state, apply, onClose }: {
  item: LocatedDashboard; state: Workspace; apply: ApplyAction; onClose: (returnToRow: boolean) => void;
}) {
  const [destination, setDestination] = useState('');
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLSelectElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const destinations = [{ id: null, name: 'Sem pasta', dashboards: state.looseDashboards }, ...state.folders]
    .filter(folder => folder.id !== item.folderId)
    .map(folder => ({ ...folder, value: folder.id === null ? 'loose' : `folder:${folder.id}`, duplicate: hasName(folder.dashboards, item.name) }));
  const selected = destinations.find(folder => folder.value === destination && !folder.duplicate);
  const canMove = destinations.some(folder => !folder.duplicate);

  useEffect(() => { (field.current ?? cancel.current)?.focus(); }, []);

  return <form className="create-form action-form" aria-label={`Mover ${item.name}`} onSubmit={async event => {
    event.preventDefault();
    if (!selected) return;
    if (await apply({ type: 'move-dashboard', folderId: item.folderId, id: item.id, destinationId: selected.id })) onClose(false);
    else setFailed(true);
  }} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(true); }
  }}>
    {!canMove && <p>Os destinos já têm um dashboard com esse nome.</p>}
    <div className="create-fields">
      {canMove && <>
        <select ref={field} aria-label="Folder de destino" value={destination} onChange={event => { setDestination(event.target.value); setFailed(false); }}>
          <option value="" disabled>Escolher destino</option>
          {destinations.map(folder => <option key={folder.value} value={folder.value} disabled={folder.duplicate}>{folder.name}{folder.duplicate ? ' (nome já existe)' : ''}</option>)}
        </select>
        <button type="submit" className="create-submit" disabled={!selected}>Mover</button>
      </>}
      <button ref={cancel} type="button" className="create-submit" onClick={() => onClose(true)}>Cancelar</button>
    </div>
    {failed && <p className="form-error" role="alert">A lista de destinos mudou. Escolha um destino e tente novamente.</p>}
  </form>;
}

function DashboardList({ state, dashboards, apply, sectionButton }: {
  state: Workspace; dashboards: LocatedDashboard[]; apply: ApplyAction; sectionButton: RefObject<HTMLButtonElement | null>;
}) {
  const [control, setControl] = useState<DashboardControl | null>(null);
  const closeMenu = useCallback(() => setControl(current => current?.action === 'menu' ? null : current), []);

  return dashboards.map(item => {
    const current = state.activeDashboardId === item.id;
    const target = { folderId: item.folderId, id: item.id };
    const scope = state.activeFolderId !== null && state.activeFolderId === item.folderId ? 'folder' : 'general';
    const pinned = dashboardIsPinned(item, scope);
    const pinLabel = pinned ? `Desafixar ${item.name} da barra` : `Fixar ${item.name} na barra`;
    const editable = !isClassicDashboard(item.id);
    const active = editable && control?.id === item.id ? control : null;
    const menuOpen = active?.action === 'menu';
    function closeEditor(returnToRow: boolean) {
      setControl(null);
      if (returnToRow && active?.anchor.isConnected) active.anchor.focus();
      else sectionButton.current?.focus();
    }

    return <Fragment key={item.id}>
      <div className="dashboard-row">
        <button type="button" className="dashboard-link" title={item.folderName ? `${item.name} · ${item.folderName}` : item.name}
          aria-current={current ? 'page' : undefined} onClick={() => apply({ type: 'select-dashboard', id: item.id })}>{item.name}</button>
        <button type="button" className="pin-button" aria-label={pinLabel} aria-pressed={pinned}
          title={`${pinLabel} (${scope === 'folder' ? 'pasta' : 'lista geral'})`} onClick={() => apply({ type: 'toggle-dashboard', ...target, scope })}><PinIcon /></button>
        {editable && <button type="button" className="dashboard-more" aria-haspopup="menu" aria-expanded={menuOpen}
          aria-label={`Opções de ${item.name}`} title={`Opções de ${item.name}`}
          onClick={event => setControl(menuOpen ? null : { id: item.id, action: 'menu', anchor: event.currentTarget })}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="3" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="13" cy="8" r="1.2" /></svg>
        </button>}
      </div>
      {menuOpen && <DashboardMenu item={item} anchor={active.anchor} onClose={closeMenu} onAction={action => {
        if (action === 'separator') {
          closeMenu();
          void apply({ type: 'toggle-dashboard-separator', ...target });
          active.anchor.focus();
        } else setControl({ ...active, action });
      }} />}
      {active?.action === 'edit' && <NameForm noun="dashboard" item={item}
        items={state.folders.find(folder => folder.id === item.folderId)?.dashboards ?? state.looseDashboards}
        onSave={name => apply({ type: 'rename-dashboard', ...target, name })} onClose={() => closeEditor(true)} />}
      {active?.action === 'move' && <MoveDashboardForm item={item} state={state} apply={apply} onClose={closeEditor} />}
      {active?.action === 'delete' && <DeleteForm label={`Excluir ${item.name}`} confirmLabel="Excluir" onCancel={() => closeEditor(true)}
        onConfirm={async () => { await apply({ type: 'delete-dashboard', ...target }); closeEditor(false); }}>
        <p>Excluir “{item.name}”?</p>
      </DeleteForm>}
      {item.separatorAfter && <div className="dashboard-separator" role="separator" />}
    </Fragment>;
  });
}

function ClassicFolder({ state, dashboards, searching, apply }: {
  state: Workspace; dashboards: LocatedDashboard[]; searching: boolean; apply: ApplyAction;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState(false);

  return <div>
    <button ref={trigger} type="button" className="classic-folder-button" id="classic-folder-button" aria-expanded={opened}
      aria-controls="classic-dashboards" onClick={() => setOpened(value => !value)}>
      {CLASSIC_FOLDER_NAME}<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="m4.5 3 3 3-3 3" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    <div id="classic-dashboards" className="classic-dashboards" role="group" aria-labelledby="classic-folder-button" hidden={!opened}>
      <DashboardList state={state} dashboards={dashboards} apply={apply} sectionButton={trigger} />
      {!dashboards.length && <p className="empty-list">{searching ? 'Nenhum dashboard encontrado.' : 'Nenhum dashboard criado.'}</p>}
    </div>
  </div>;
}

export function DashboardSection({ state, folder, dashboards, showClassic, searching, creating, apply, onToggleCreate, onFinishCreate, onLeaveFolder }: {
  state: Workspace; folder: Folder | undefined; dashboards: LocatedDashboard[]; showClassic: boolean; searching: boolean; creating: boolean; apply: ApplyAction;
  onToggleCreate: () => void; onFinishCreate: (saved: boolean) => void; onLeaveFolder: () => void;
}) {
  const plus = useRef<HTMLButtonElement>(null);
  const regularDashboards = dashboards.filter(item => item.folderId !== CLASSIC_FOLDER_ID);
  const showEmptyList = !regularDashboards.length && !showClassic;
  return <section aria-labelledby="dashboards-heading">
    <div className="section-heading">
      <h2 id="dashboards-heading">Dashboard</h2>
      {folder && <button type="button" className="leave-folder" aria-label={`Sair da pasta ${folder.name}`} title="Sair da pasta" onClick={() => {
        onLeaveFolder();
        plus.current?.focus();
      }}>{folder.name}<span aria-hidden="true"> ×</span></button>}
      <button ref={plus} type="button" className="section-plus" aria-label="Criar dashboard" title="Criar dashboard" aria-expanded={creating} onClick={onToggleCreate}>＋</button>
    </div>
    {showClassic && <ClassicFolder state={state} dashboards={dashboards.filter(item => item.folderId === CLASSIC_FOLDER_ID)} searching={searching} apply={apply} />}
    {creating && <NameForm noun="dashboard" items={folder?.dashboards ?? state.looseDashboards}
      onSave={name => apply({ type: 'create-dashboard', folderId: folder?.id ?? null, name, id: crypto.randomUUID() })}
      onClose={saved => { onFinishCreate(saved); plus.current?.focus(); }} />}
    <DashboardList key={folder ? `folder:${folder.id}` : 'root'} state={state} dashboards={regularDashboards} apply={apply} sectionButton={plus} />
    {showEmptyList && <p className="empty-list">{searching ? 'Nenhum dashboard encontrado.' : 'Nenhum dashboard criado.'}</p>}
  </section>;
}
