import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, FormEvent, KeyboardEvent, RefObject } from 'react';
import { dashboardIsPinned, hasDashboardName } from './workspace.ts';
import type { Action, Dashboard, Folder, LocatedDashboard, View } from './workspace.ts';

export function PinIcon() {
  return <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 3h8l-1 7 3 3v2H6v-2l3-3z" /><path className="pin-stem" d="M12 15v7" /></svg>;
}

type Operation = 'edit' | 'move' | 'delete';
type Icon = Operation | 'separator';
const iconPaths: Record<Icon, string> = {
  separator: 'M3 5h12M3 9h8M3 13h5m4-1h4m-2-2v4',
  edit: 'm3 11-1 4 4-1L15 5l-3-3zM10.5 3.5l3 3',
  move: 'M2 4h5l2 2h7v8H2zM6 10h6m-2-2 2 2-2 2',
  delete: 'M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4',
};

function MenuIcon({ name }: { name: Icon }) {
  return <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d={iconPaths[name]} /></svg>;
}

function Menu({ dashboard, anchor, onClose, onAction }: {
  dashboard: Dashboard; anchor: HTMLButtonElement; onClose: () => void; onAction: (action: Icon) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current!;
    const { width, height } = element.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(rect.right - width, innerWidth - width - 8))}px`;
    element.style.top = `${Math.max(8, rect.bottom + height + 8 <= innerHeight ? rect.bottom : rect.top - height)}px`;
    element.querySelector('button')?.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target) && !anchor.contains(event.target)) onClose();
    }
    function onScroll(event: Event) {
      if (event.target instanceof Node && event.target.contains(anchor)) onClose();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [anchor, onClose]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      anchor.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const index = buttons.findIndex(button => button === event.target);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
    buttons[next].focus();
  }

  return <div ref={ref} className="pin-menu dashboard-menu" role="menu" aria-label={`Ações de ${dashboard.name}`}
    onKeyDown={onKeyDown} onBlur={event => {
      const next = event.relatedTarget;
      if (next && !event.currentTarget.contains(next) && next !== anchor) onClose();
    }}>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => onAction('separator')}><MenuIcon name="separator" />{dashboard.separatorAfter ? 'Remover separador' : 'Adicionar separador'}</button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => onAction('edit')}><MenuIcon name="edit" />Editar</button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => onAction('move')}><MenuIcon name="move" />Mover para…</button>
    <button type="button" role="menuitem" tabIndex={-1} className="dashboard-delete-item" onClick={() => onAction('delete')}><MenuIcon name="delete" />Excluir</button>
  </div>;
}

function DashboardActionForm({ operation, item, folders, looseDashboards, dispatch, close }: {
  operation: Operation; item: LocatedDashboard; folders: Folder[]; looseDashboards: Dashboard[]; dispatch: Dispatch<Action>; close: (focus: 'row' | 'section') => void;
}) {
  const [name, setName] = useState(item.name);
  const [destination, setDestination] = useState('');
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const folder = folders.find(candidate => candidate.id === item.folderId);
  const siblings = folder?.dashboards ?? looseDashboards;
  const destinations = [{ id: null, name: 'Sem pasta', dashboards: looseDashboards }, ...folders]
    .filter(candidate => candidate.id !== item.folderId)
    .map(candidate => ({
      ...candidate,
      value: candidate.id === null ? 'loose' : `folder:${candidate.id}`,
      duplicate: hasDashboardName(candidate.dashboards, item.name),
    }));
  const canMove = destinations.some(candidate => !candidate.duplicate);

  useEffect(() => {
    const field = form.current?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select:not(:disabled), [data-cancel]');
    field?.focus();
    if (field instanceof HTMLInputElement) field.select();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = { folderId: item.folderId, id: item.id };
    if (operation === 'edit') {
      const trimmed = name.trim();
      if (!trimmed) { setError('Informe um nome.'); return; }
      if (hasDashboardName(siblings, trimmed, item.id)) { setError('Já existe um dashboard com esse nome.'); return; }
      dispatch({ type: 'rename-dashboard', ...target, name: trimmed });
      close('row');
      return;
    }
    if (operation === 'move') {
      const selected = destinations.find(candidate => candidate.value === destination);
      if (!selected || selected.duplicate) return;
      dispatch({ type: 'move-dashboard', ...target, destinationId: selected.id });
    } else {
      dispatch({ type: 'delete-dashboard', ...target });
    }
    close('section');
  }

  const label = { edit: 'Editar', move: 'Mover', delete: 'Excluir' }[operation];
  return <form ref={form} className="create-form dashboard-action-form" aria-label={`${label} ${item.name}`} onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); close('row'); }
  }}>
    {operation === 'delete' && <p>Excluir “{item.name}”?</p>}
    {operation === 'move' && !canMove && <p>{destinations.length ? 'Os destinos já têm um dashboard com esse nome.' : 'Crie um folder para mover este dashboard.'}</p>}
    <div className="create-fields">
      {operation === 'edit' && <input aria-label="Nome do dashboard" aria-invalid={!!error} maxLength={80} value={name} onChange={event => { setName(event.target.value); setError(''); }} />}
      {operation === 'move' && canMove && <select aria-label="Folder de destino" value={destination} onChange={event => setDestination(event.target.value)}>
        <option value="" disabled>Escolher destino</option>
        {destinations.map(candidate => <option key={candidate.value} value={candidate.value} disabled={candidate.duplicate}>{candidate.name}{candidate.duplicate ? ' (nome já existe)' : ''}</option>)}
      </select>}
      {(operation !== 'move' || canMove) && <button type="submit" className={`create-submit${operation === 'delete' ? ' dashboard-confirm-delete' : ''}`} disabled={operation === 'move' && !destination}>{operation === 'edit' ? 'Salvar' : label}</button>}
      <button type="button" className="create-submit" data-cancel onClick={() => close('row')}>Cancelar</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}

export function DashboardList({ activeFolderId, folders, looseDashboards, dashboards, view, dispatch, fallbackFocus }: {
  activeFolderId: string | null; folders: Folder[]; looseDashboards: Dashboard[]; dashboards: LocatedDashboard[]; view: View; dispatch: Dispatch<Action>; fallbackFocus: RefObject<HTMLButtonElement | null>;
}) {
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLButtonElement } | null>(null);
  const [editor, setEditor] = useState<{ id: string; operation: Operation; anchor: HTMLButtonElement } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  return dashboards.map(item => {
    const isCurrent = view.kind === 'dashboard' && view.id === item.id;
    const target = { folderId: item.folderId, id: item.id };
    const folderName = folders.find(folder => folder.id === item.folderId)?.name;
    const scope = activeFolderId !== null && activeFolderId === item.folderId ? 'folder' : 'general';
    const pinned = dashboardIsPinned(item, scope);
    const pinLabel = pinned ? `Desafixar ${item.name} da barra` : `Fixar ${item.name} na barra`;
    const menuOpen = menu?.id === item.id;
    return <Fragment key={item.id}>
      <div className={`dashboard-row${isCurrent ? ' is-current' : ''}`}>
        <button type="button" className="dashboard-link" title={folderName ? `${item.name} · ${folderName}` : item.name} aria-current={isCurrent ? 'page' : undefined} onClick={() => dispatch({ type: 'select-dashboard', id: item.id })}>{item.name}</button>
        <button type="button" className={`pin-button${pinned ? ' is-pinned' : ''}`} aria-label={pinLabel} aria-pressed={pinned} title={`${pinLabel} (${scope === 'folder' ? 'pasta' : 'lista geral'})`} onClick={() => dispatch({ type: 'toggle-dashboard', ...target, scope })}><PinIcon /></button>
        <button type="button" className="dashboard-more" aria-haspopup="menu" aria-expanded={menuOpen}
          aria-label={`Opções de ${item.name}`} title={`Opções de ${item.name}`} onClick={event => {
            setEditor(null);
            setMenu(menuOpen ? null : { id: item.id, anchor: event.currentTarget });
          }}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="3" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="13" cy="8" r="1.2" /></svg>
        </button>
      </div>
      {menuOpen && <Menu dashboard={item} anchor={menu.anchor} onClose={closeMenu} onAction={action => {
        closeMenu();
        if (action === 'separator') {
          dispatch({ type: 'toggle-dashboard-separator', ...target });
          menu.anchor.focus();
        } else setEditor({ id: item.id, operation: action, anchor: menu.anchor });
      }} />}
      {editor?.id === item.id && <DashboardActionForm operation={editor.operation} item={item} folders={folders} looseDashboards={looseDashboards} dispatch={dispatch} close={focus => {
        setEditor(null);
        if (focus === 'row' && editor.anchor.isConnected) editor.anchor.focus();
        else fallbackFocus.current?.focus();
      }} />}
      {item.separatorAfter && <div className="dashboard-separator" role="separator" />}
    </Fragment>;
  });
}
