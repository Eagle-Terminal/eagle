import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { FlagIcon, FlagPalette, PinIcon } from './dashboard/MarketFlags.tsx';
import { ActionMenu, MoreActionsButton } from './ActionMenu.tsx';
import { DeleteForm, NameForm } from './WorkspaceForms.tsx';
import { dashboardIsPinned, hasName, isFixedDashboard, MARKETS_DASHBOARD_ID } from './workspace.ts';
import type { Folder, LocatedDashboard, Workspace } from './workspace.ts';
import type { ApplyAction } from './useWorkspace.ts';

const dashboardActions = [
  { id: 'separator', label: 'Add separator', icon: 'M3 5h12M3 9h8M3 13h5m4-1h4m-2-2v4' },
  { id: 'edit', label: 'Edit', icon: 'm3 11-1 4 4-1L15 5l-3-3zM10.5 3.5l3 3' },
  { id: 'move', label: 'Move to…', icon: 'M2 4h5l2 2h7v8H2zM6 10h6m-2-2 2 2-2 2' },
  { id: 'delete', label: 'Delete', icon: 'M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4' },
] as const;
type MenuAction = typeof dashboardActions[number]['id'];
type DashboardControl = { id: string; action: 'menu' | Exclude<MenuAction, 'separator'>; anchor: HTMLButtonElement };

function DashboardMenu({ item, anchor, onClose, onAction }: {
  item: LocatedDashboard; anchor: HTMLButtonElement; onClose: () => void; onAction: (action: MenuAction) => void;
}) {
  return <ActionMenu anchor={anchor} alignEnd label={`Actions for ${item.name}`} onClose={onClose}>
    {dashboardActions.map(({ id, label, icon }) => <button key={id} type="button" role="menuitem" tabIndex={-1}
      className={id === 'delete' ? 'menu-delete' : undefined} onClick={() => onAction(id)}>
      <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d={icon} /></svg>
      {id === 'separator' && item.separatorAfter ? 'Remove separator' : label}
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
  const destinations = [{ id: null, name: 'No folder', dashboards: state.looseDashboards }, ...state.folders]
    .filter(folder => folder.id !== item.folderId)
    .map(folder => ({ ...folder, value: folder.id === null ? 'loose' : `folder:${folder.id}`, duplicate: hasName(folder.dashboards, item.name) }));
  const selected = destinations.find(folder => folder.value === destination && !folder.duplicate);
  const canMove = destinations.some(folder => !folder.duplicate);

  useEffect(() => { (field.current ?? cancel.current)?.focus(); }, []);

  return <form className="create-form action-form" aria-label={`Move ${item.name}`} onSubmit={async event => {
    event.preventDefault();
    if (!selected) return;
    if (await apply({ type: 'move-dashboard', folderId: item.folderId, id: item.id, destinationId: selected.id })) onClose(false);
    else setFailed(true);
  }} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose(true); }
  }}>
    {!canMove && <p>The destinations already have a dashboard with this name.</p>}
    <div className="create-fields">
      {canMove && <>
        <select ref={field} aria-label="Destination folder" value={destination} onChange={event => { setDestination(event.target.value); setFailed(false); }}>
          <option value="" disabled>Choose a destination</option>
          {destinations.map(folder => <option key={folder.value} value={folder.value} disabled={folder.duplicate}>{folder.name}{folder.duplicate ? ' (name already exists)' : ''}</option>)}
        </select>
        <button type="submit" className="create-submit" disabled={!selected}>Move</button>
      </>}
      <button ref={cancel} type="button" className="create-submit" onClick={() => onClose(true)}>Cancel</button>
    </div>
    {failed && <p className="form-error" role="alert">The destinations changed. Choose a destination and try again.</p>}
  </form>;
}

function DashboardList({ state, dashboards, apply, sectionButton }: {
  state: Workspace; dashboards: LocatedDashboard[]; apply: ApplyAction; sectionButton: RefObject<HTMLButtonElement | null>;
}) {
  const [control, setControl] = useState<DashboardControl | null>(null);
  const [flagMenu, setFlagMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const closeMenu = useCallback(() => setControl(current => current?.action === 'menu' ? null : current), []);

  const scopeFor = (item: LocatedDashboard) => state.activeFolderId !== null && state.activeFolderId === item.folderId ? 'folder' : 'general';
  const ordered = [...dashboards].sort((a, b) => Number(dashboardIsPinned(b, scopeFor(b))) - Number(dashboardIsPinned(a, scopeFor(a))));
  return ordered.map(item => {
    const current = state.activeDashboardId === item.id;
    const target = { folderId: item.folderId, id: item.id };
    const scope = scopeFor(item);
    const fixedPin = item.id === MARKETS_DASHBOARD_ID;
    const pinned = fixedPin || dashboardIsPinned(item, scope);
    const pinLabel = fixedPin ? item.name + ' is always pinned' : pinned ? `Unpin ${item.name} from the toolbar` : `Pin ${item.name} to the toolbar`;
    const editable = !isFixedDashboard(item.id);
    const active = editable && control?.id === item.id ? control : null;
    const menuOpen = active?.action === 'menu';
    const flagOpen = flagMenu?.id === item.id;
    function closeEditor(returnToRow: boolean) {
      setControl(null);
      if (returnToRow && active?.anchor.isConnected) active.anchor.focus();
      else sectionButton.current?.focus();
    }

    return <Fragment key={item.id}>
      <div className="dashboard-row">
        <button type="button" className="dashboard-link" title={item.folderName ? `${item.name} · ${item.folderName}` : item.name}
          aria-current={current ? 'page' : undefined} onClick={() => apply({ type: 'select-dashboard', id: item.id })}>{item.name}</button>
        <button type="button" className="market-flag-button dashboard-flag-button" data-flag={item.flag}
          aria-label={'Flag ' + item.name} aria-haspopup="menu" aria-expanded={flagOpen}
          onClick={event => setFlagMenu(flagOpen ? undefined : { id: item.id, anchor: event.currentTarget })}><FlagIcon /></button>
        <button type="button" className="pin-button dashboard-pin" aria-label={pinLabel} aria-pressed={pinned} aria-disabled={fixedPin || undefined}
          title={`${pinLabel} (${scope === 'folder' ? 'folder' : 'all dashboards'})`} onClick={() => apply({ type: 'toggle-dashboard', ...target, scope })}><PinIcon /></button>
        {editable && <MoreActionsButton label={`Options for ${item.name}`} expanded={menuOpen}
          onClick={event => setControl(menuOpen ? null : { id: item.id, action: 'menu', anchor: event.currentTarget })} />}
      </div>
      {flagOpen && <ActionMenu anchor={flagMenu.anchor} alignEnd label="Flag colors" onClose={() => setFlagMenu(undefined)}>
        <FlagPalette value={item.flag} onSelect={flag => {
          void apply({ type: 'set-dashboard-flag', ...target, flag });
          setFlagMenu(undefined);
          flagMenu.anchor.focus({ preventScroll: true });
        }} />
        {item.flag && <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
          void apply({ type: 'set-dashboard-flag', ...target });
          setFlagMenu(undefined);
          flagMenu.anchor.focus({ preventScroll: true });
        }}>Clear color</button>}
      </ActionMenu>}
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
      {active?.action === 'delete' && <DeleteForm label={`Delete ${item.name}`} confirmLabel="Delete" onCancel={() => closeEditor(true)}
        onConfirm={async () => { await apply({ type: 'delete-dashboard', ...target }); closeEditor(false); }}>
        <p>Delete “{item.name}”?</p>
      </DeleteForm>}
      {item.separatorAfter && <div className="dashboard-separator" role="separator" />}
    </Fragment>;
  });
}

export function DashboardSection({ state, folder, dashboards, searching, creating, apply, onToggleCreate, onFinishCreate, onLeaveFolder }: {
  state: Workspace; folder: Folder | undefined; dashboards: LocatedDashboard[]; searching: boolean; creating: boolean; apply: ApplyAction;
  onToggleCreate: () => void; onFinishCreate: (saved: boolean) => void; onLeaveFolder: () => void;
}) {
  const plus = useRef<HTMLButtonElement>(null);
  return <section aria-labelledby="dashboards-heading">
    <div className="section-heading">
      <h2 id="dashboards-heading">Dashboard</h2>
      {folder && <button type="button" className="leave-folder" aria-label={`Leave folder ${folder.name}`} title="Leave folder" onClick={() => {
        onLeaveFolder();
        plus.current?.focus();
      }}>{folder.name}<span aria-hidden="true"> ×</span></button>}
      <button ref={plus} type="button" className="section-plus" aria-label="Create dashboard" title="Create dashboard" aria-expanded={creating} onClick={onToggleCreate}>＋</button>
    </div>
    {creating && <NameForm noun="dashboard" items={folder?.dashboards ?? state.looseDashboards}
      onSave={name => apply({ type: 'create-dashboard', folderId: folder?.id ?? null, name, id: crypto.randomUUID() })}
      onClose={saved => { onFinishCreate(saved); plus.current?.focus(); }} />}
    <DashboardList key={folder ? `folder:${folder.id}` : 'root'} state={state} dashboards={dashboards} apply={apply} sectionButton={plus} />
    {!dashboards.length && <p className="empty-list">{searching ? 'No dashboards found.' : 'No dashboards yet.'}</p>}
  </section>;
}
