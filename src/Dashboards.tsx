import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { BulkActions, SelectItem, useMultiSelect } from './MultiSelect.tsx';
import type { BulkAction } from './MultiSelect.tsx';
import { FlagIcon, FlagPalette, PinIcon } from './dashboard/MarketFlags.tsx';
import { ActionMenu, contextMenuHandlers, MoreActionsButton } from './ActionMenu.tsx';
import type { MenuAnchor } from './ActionMenu.tsx';
import { DeleteForm, NameForm } from './WorkspaceForms.tsx';
import { allDashboards, dashboardIsPinned, dashboardPinOrder, hasName, isFixedDashboard } from './workspace.ts';
import type { Folder, LocatedDashboard, Workspace } from './workspace.ts';
import type { ApplyAction } from './useWorkspace.ts';

const dashboardActions = [
  { id: 'select', label: 'Select', icon: 'M3 3h12v12H3zm2 6 2 2 5-5' },
  { id: 'separator', label: 'Add separator', icon: 'M3 5h12M3 9h8M3 13h5m4-1h4m-2-2v4' },
  { id: 'edit', label: 'Edit', icon: 'm3 11-1 4 4-1L15 5l-3-3zM10.5 3.5l3 3' },
  { id: 'move', label: 'Move to…', icon: 'M2 4h5l2 2h7v8H2zM6 10h6m-2-2 2 2-2 2' },
  { id: 'copy', label: 'Copy to…', icon: 'M6 3h8v9H6zM4 6H2v9h9v-1' },
  { id: 'delete', label: 'Delete', icon: 'M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4' },
] as const;
type MenuAction = typeof dashboardActions[number]['id'];
type DashboardControl = MenuAnchor & { id: string; action: 'menu' | Exclude<MenuAction, 'select' | 'separator'> };

function DashboardMenu({ item, anchor, point, onClose, onAction }: MenuAnchor & {
  item: LocatedDashboard; onClose: () => void; onAction: (action: MenuAction) => void;
}) {
  return <ActionMenu anchor={anchor} point={point} alignEnd label={`Actions for ${item.name}`} onClose={onClose}>
    {dashboardActions.filter(action => action.id === 'copy' || action.id === 'select' || !isFixedDashboard(item.id)).map(({ id, label, icon }) => <Fragment key={id}>
      {(id === 'edit' || id === 'move' || id === 'delete' || id === 'copy' && isFixedDashboard(item.id)) && <hr className="action-menu-divider" />}
      <button type="button" role="menuitem" tabIndex={-1}
      className={id === 'delete' ? 'menu-delete' : undefined} onClick={() => onAction(id)}>
      <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d={icon} /></svg>
      {id === 'separator' && item.separatorAfter ? 'Remove separator' : label}
      </button>
    </Fragment>)}
  </ActionMenu>;
}

function TransferDashboardForm({ item, state, apply, onClose, action }: {
  item: LocatedDashboard; state: Workspace; apply: ApplyAction; onClose: (returnToRow: boolean) => void; action: 'move' | 'copy';
}) {
  const [destination, setDestination] = useState('');
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLSelectElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const copying = action === 'copy';
  const verb = copying ? 'Copy' : 'Move';
  const destinations = [{ id: null, name: 'No folder', dashboards: state.looseDashboards }, ...state.folders]
    .filter(folder => copying || folder.id !== item.folderId)
    .map(folder => ({ ...folder, value: folder.id === null ? 'loose' : `folder:${folder.id}`, duplicate: !copying && hasName(folder.dashboards, item.name) }));
  const selected = destinations.find(folder => folder.value === destination && !folder.duplicate);
  const canMove = destinations.some(folder => !folder.duplicate);

  useEffect(() => { (field.current ?? cancel.current)?.focus(); }, []);

  return <form className="create-form action-form" aria-label={verb + ' ' + item.name} onSubmit={async event => {
    event.preventDefault();
    if (!selected) return;
    const target = { folderId: item.folderId, id: item.id, destinationId: selected.id };
    if (await apply(copying ? { type: 'copy-dashboard', ...target, copyId: crypto.randomUUID() } : { type: 'move-dashboard', ...target })) onClose(copying);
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
        <button type="submit" className="create-submit" disabled={!selected}>{verb}</button>
      </>}
      <button ref={cancel} type="button" className="create-submit" onClick={() => onClose(true)}>Cancel</button>
    </div>
    {failed && <p className="form-error" role="alert">The destinations changed. Choose a destination and try again.</p>}
  </form>;
}

function DashboardList({ state, dashboards, apply, sectionButton, onOpenDashboards }: {
  state: Workspace; dashboards: LocatedDashboard[]; apply: ApplyAction; sectionButton: RefObject<HTMLButtonElement | null>;
  onOpenDashboards: (ids: string[]) => void;
}) {
  const selection = useMultiSelect();
  const [control, setControl] = useState<DashboardControl | null>(null);
  const [flagMenu, setFlagMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const closeMenu = useCallback(() => setControl(current => current?.action === 'menu' ? null : current), []);

  const scopeFor = (item: LocatedDashboard) => state.activeFolderId !== null && state.activeFolderId === item.folderId ? 'folder' : 'general';
  const ordered = [...dashboards].sort((a, b) => Number(dashboardIsPinned(b, scopeFor(b))) - Number(dashboardIsPinned(a, scopeFor(a))) ||
    (dashboardIsPinned(a, scopeFor(a)) ? dashboardPinOrder(a, scopeFor(a)) - dashboardPinOrder(b, scopeFor(b)) : 0));
  const picked = allDashboards(state).filter(item => selection.ids.has(item.id));
  const editable = picked.filter(item => !isFixedDashboard(item.id));
  const destinations = [{ id: null, name: 'No folder', dashboards: state.looseDashboards }, ...state.folders];
  const moveDestinations = destinations.filter(destination => editable.length > 0 && editable.every(item =>
    item.folderId !== destination.id && !hasName(destination.dashboards, item.name)) &&
    new Set(editable.map(item => item.name.toLowerCase())).size === editable.length);
  const bulkActions: BulkAction[] = [
    { label: 'Open', run: () => { onOpenDashboards(picked.map(item => item.id)); selection.exit(); } },
    { label: 'Copy to', destinations: destinations.map(item => ({ id: item.id, label: item.name })), run: id => {
      void apply({ type: 'batch-dashboards', actions: picked.map(item => ({
        type: 'copy-dashboard', id: item.id, folderId: item.folderId, destinationId: id ?? null, copyId: crypto.randomUUID(),
      })) }); selection.exit();
    } },
    { label: 'Move to', destinations: moveDestinations.map(item => ({ id: item.id, label: item.name })), run: id => {
      void apply({ type: 'batch-dashboards', actions: editable.map(item => ({
        type: 'move-dashboard', id: item.id, folderId: item.folderId, destinationId: id ?? null,
      })) }); selection.exit();
    } },
    ...(editable.length ? [{ label: 'Delete', confirm: true, run: () => {
      void apply({ type: 'batch-dashboards', actions: editable.map(item => ({ type: 'delete-dashboard', id: item.id, folderId: item.folderId })) });
      selection.exit();
    } }] : []),
  ];
  return <>
    {selection.active && <BulkActions count={picked.length} actions={bulkActions} onExit={selection.exit}
      share={JSON.stringify(picked.map(({ name, folderName, panels, preferences, theme }) => ({ name, folderName, panels, preferences, theme })), null, 2)} />}
    {ordered.map(item => {
    const current = state.activeDashboardId === item.id;
    const target = { folderId: item.folderId, id: item.id };
    const scope = scopeFor(item);
    const pinned = dashboardIsPinned(item, scope);
    const pinLabel = pinned ? `Unpin ${item.name} from the toolbar` : `Pin ${item.name} to the toolbar`;
    const active = control?.id === item.id ? control : null;
    const menuOpen = active?.action === 'menu';
    const flagOpen = flagMenu?.id === item.id;
    function closeEditor(returnToRow: boolean) {
      setControl(null);
      if (returnToRow && active?.anchor.isConnected) active.anchor.focus();
      else sectionButton.current?.focus();
    }

    return <Fragment key={item.id}>
      <div className="dashboard-row" {...contextMenuHandlers<HTMLDivElement>(({ anchor, point }) => {
        const button = anchor.querySelector<HTMLButtonElement>('.dashboard-more');
        if (button) setControl({ id: item.id, action: 'menu', anchor: button, point });
      })}>
        {selection.active && <SelectItem label={item.name} checked={selection.ids.has(item.id)} onChange={() => selection.toggle(item.id)} />}
        <button type="button" className="dashboard-link" title={item.folderName ? `${item.name} · ${item.folderName}` : item.name}
          aria-current={current ? 'page' : undefined} onClick={() => selection.active ? selection.toggle(item.id) : apply({ type: 'select-dashboard', id: item.id })}>{item.name}</button>
        <button type="button" className="market-flag-button dashboard-flag-button" data-flag={item.flag}
          aria-label={'Flag ' + item.name} aria-haspopup="menu" aria-expanded={flagOpen}
          onClick={event => setFlagMenu(flagOpen ? undefined : { id: item.id, anchor: event.currentTarget })}><FlagIcon /></button>
        <button type="button" className="pin-button dashboard-pin" aria-label={pinLabel} aria-pressed={pinned}
          title={`${pinLabel} (${scope === 'folder' ? 'folder' : 'all dashboards'})`} onClick={() => apply({ type: 'toggle-dashboard', ...target, scope })}><PinIcon /></button>
        <MoreActionsButton label={`Options for ${item.name}`} expanded={menuOpen}
          onClick={event => setControl(menuOpen ? null : { id: item.id, action: 'menu', anchor: event.currentTarget })} />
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
      {menuOpen && <DashboardMenu item={item} anchor={active.anchor} point={active.point} onClose={closeMenu} onAction={action => {
        if (action === 'select') {
          selection.start(item.id);
          closeMenu();
        } else if (action === 'separator') {
          closeMenu();
          void apply({ type: 'toggle-dashboard-separator', ...target });
          active.anchor.focus();
        } else setControl({ ...active, action });
      }} />}
      {active?.action === 'edit' && <NameForm noun="dashboard" item={item}
        items={state.folders.find(folder => folder.id === item.folderId)?.dashboards ?? state.looseDashboards}
        onSave={name => apply({ type: 'rename-dashboard', ...target, name })} onClose={() => closeEditor(true)} />}
      {(active?.action === 'move' || active?.action === 'copy') && <TransferDashboardForm key={active.action}
        item={item} state={state} apply={apply} action={active.action} onClose={closeEditor} />}
      {active?.action === 'delete' && <DeleteForm label={`Delete ${item.name}`} confirmLabel="Delete" onCancel={() => closeEditor(true)}
        onConfirm={async () => { await apply({ type: 'delete-dashboard', ...target }); closeEditor(false); }}>
        <p>Delete “{item.name}”?</p>
      </DeleteForm>}
      {item.separatorAfter && <div className="dashboard-separator" role="separator" />}
    </Fragment>;
    })}
  </>;
}

const visibleDashboardRows = 15;

export function DashboardSection({ state, folder, dashboards, searching, creating, apply, onToggleCreate, onFinishCreate, onLeaveFolder, onOpenDashboards }: {
  state: Workspace; folder: Folder | undefined; dashboards: LocatedDashboard[]; searching: boolean; creating: boolean; apply: ApplyAction;
  onOpenDashboards: (ids: string[]) => void;
  onToggleCreate: () => void; onFinishCreate: (saved: boolean) => void; onLeaveFolder: () => void;
}) {
  const plus = useRef<HTMLButtonElement>(null);
  return <section className="workspace-dashboard-section" aria-labelledby="dashboards-heading">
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
    <div key={folder?.id ?? 'root'} className="workspace-dashboard-list" data-overflow={dashboards.length > visibleDashboardRows || undefined}>
      <DashboardList state={state} dashboards={dashboards} apply={apply} sectionButton={plus} onOpenDashboards={onOpenDashboards} />
    </div>
    {!dashboards.length && <p className="empty-list">{searching ? 'No dashboards found.' : 'No dashboards yet.'}</p>}
  </section>;
}
