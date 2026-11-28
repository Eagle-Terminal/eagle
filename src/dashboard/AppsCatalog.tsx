import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { MAX_NAME_LENGTH } from '../workspace.ts';
import { APP_SECTIONS, CATALOG_SECTIONS, catalogSectionApps } from './catalog.ts';
import type { AppSection, CatalogApp, CatalogEntry, CatalogInsertion, CatalogPreferences, CatalogSection } from './catalog.ts';

type CatalogPosition = { kind: string; section: CatalogSection };
type CatalogDropTarget = { section: CatalogSection; insertion?: CatalogInsertion };
type CatalogControl = CatalogPosition & { action: 'menu' | 'delete'; anchor: HTMLButtonElement };

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase();
}

export function AppsCatalog({ apps, preferences, onAdd, onCreate, onDelete, onMove, onSetExpanded, onDragStart, onDragEnd, onClose }: {
  apps: CatalogApp[];
  preferences?: CatalogPreferences;
  onAdd: (app: CatalogApp) => void;
  onCreate: (app: CatalogEntry) => Promise<boolean>;
  onDelete: (kind: string) => Promise<boolean>;
  onMove: (kind: string, from: CatalogSection, to: CatalogSection, insertion?: CatalogInsertion) => Promise<boolean>;
  onSetExpanded: (section: CatalogSection, expanded: boolean) => Promise<boolean>;
  onDragStart: (event: DragEvent<HTMLButtonElement>, app: CatalogApp) => void;
  onDragEnd: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [searchClosed, setSearchClosed] = useState<CatalogSection[]>([]);
  const [dragSource, setDragSource] = useState<CatalogPosition | null>(null);
  const [dropTarget, setDropTarget] = useState<CatalogDropTarget | null>(null);
  const [creating, setCreating] = useState(false);
  const [control, setControl] = useState<CatalogControl | null>(null);
  const closeMenu = useCallback(() => setControl(current => current?.action === 'menu' ? null : current), []);
  const search = useRef<HTMLInputElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const term = normalizeSearch(query);
  const words = term ? term.split(/\s+/) : [];
  const matchesSearch = (label: string) => {
    const normalized = normalizeSearch(label);
    return words.every(word => normalized.includes(word));
  };
  const groups = CATALOG_SECTIONS.map(section => {
    const categoryMatches = matchesSearch(section);
    const matches = catalogSectionApps(apps, section, preferences).filter(app => matchesSearch(`${section} ${app.name}`));
    return { section, categoryMatches, matches };
  });

  useEffect(() => { search.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [onClose]);

  function finishCreate(section?: AppSection) {
    setCreating(false);
    if (section) {
      setQuery('');
      void onSetExpanded(section, true);
    }
    createButton.current?.focus();
  }

  function canDrop(section: CatalogSection, insertion?: CatalogInsertion) {
    if (!dragSource || insertion?.kind === dragSource.kind) return false;
    if (dragSource.section === section) return insertion !== undefined;
    return section !== 'FAVORITES' || !preferences?.favorites?.includes(dragSource.kind);
  }

  function rowInsertion(event: DragEvent<HTMLDivElement>, kind: string): CatalogInsertion {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    return { kind, side: event.clientY < top + height / 2 ? 'before' : 'after' };
  }

  function previewDrop(event: DragEvent, section: CatalogSection, insertion?: CatalogInsertion) {
    event.stopPropagation();
    if (!canDrop(section, insertion)) {
      if (dropTarget) setDropTarget(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = section === 'FAVORITES' && dragSource?.section !== section ? 'copy' : 'move';
    if (dropTarget?.section !== section || dropTarget?.insertion?.kind !== insertion?.kind || dropTarget?.insertion?.side !== insertion?.side) {
      setDropTarget({ section, insertion });
    }
  }

  function completeDrop(event: DragEvent, section: CatalogSection, insertion?: CatalogInsertion) {
    event.stopPropagation();
    if (!dragSource || !canDrop(section, insertion)) return;
    event.preventDefault();
    void onMove(dragSource.kind, dragSource.section, section, insertion);
    endDrag();
  }

  function endDrag() {
    setDragSource(null);
    setDropTarget(null);
    onDragEnd();
  }

  return <aside id="apps-catalog" className="workspace-dropdown apps-catalog" role="dialog" aria-label="Add Apps">
    <div className="search-row">
      <label htmlFor="apps-search">Search</label>
      <input ref={search} id="apps-search" type="search" autoComplete="off" value={query} onChange={event => {
        setQuery(event.target.value);
        setControl(null);
        setSearchClosed([]);
      }} />
    </div>
    <div className="dropdown-content apps-catalog-sections">
      {groups.map(({ section, categoryMatches, matches }, index) => {
        const open = term ? !searchClosed.includes(section) : !preferences?.closed?.includes(section);
        const itemsId = `apps-section-${index}`;
        if (term && !dragSource && !categoryMatches && matches.length === 0) return null;
        const target = dropTarget?.section === section ? dropTarget : null;
        return <section key={section} data-drop-target={target && !target.insertion ? true : undefined}
          onDragOver={event => previewDrop(event, section)}
          onDragLeave={event => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setDropTarget(current => current?.section === section ? null : current);
          }}
          onDrop={event => completeDrop(event, section)}>
          <h2 className="section-heading apps-section-heading">
            <button type="button" aria-expanded={open} aria-controls={itemsId}
              onClick={() => {
                setControl(null);
                if (term) setSearchClosed(current => open ? [...current, section] : current.filter(item => item !== section));
                void onSetExpanded(section, !open);
              }}>
              {section}
              <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                <path d="m3.6 3.75 2.4 4.1 2.4-4.1" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
              </svg>
            </button>
          </h2>
          <div id={itemsId} hidden={!open}>
            {open && matches.map(app => {
              const active = control?.kind === app.kind && control.section === section ? control : null;
              const menuOpen = active?.action === 'menu';
              return <Fragment key={app.kind}>
                <div className="dashboard-row"
                  data-catalog-insertion={target?.insertion?.kind === app.kind ? target.insertion.side : undefined}
                  onDragOver={event => previewDrop(event, section, rowInsertion(event, app.kind))}
                  onDrop={event => completeDrop(event, section, rowInsertion(event, app.kind))}>
                  <button type="button" className="dashboard-link apps-catalog-item" draggable
                    onClick={() => onAdd(app)} onDragStart={event => {
                      setDragSource({ kind: app.kind, section });
                      setControl(null);
                      onDragStart(event, app);
                    }} onDragEnd={endDrag}>{app.name}</button>
                  {app.kind.startsWith('custom:') && <MoreActionsButton label={`Opções de ${app.name}`} expanded={menuOpen}
                    onClick={event => setControl(menuOpen ? null : { kind: app.kind, section, action: 'menu', anchor: event.currentTarget })} />}
                </div>
                {menuOpen && <ActionMenu anchor={active.anchor} alignEnd label={`Ações de ${app.name}`} onClose={closeMenu}>
                  <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => setControl({ ...active, action: 'delete' })}>
                    <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4" /></svg>
                    Excluir
                  </button>
                </ActionMenu>}
                {active?.action === 'delete' && <DeleteForm label={`Excluir ${app.name}`} confirmLabel="Excluir"
                  onCancel={() => { setControl(null); active.anchor.focus(); }}
                  onConfirm={async () => { await onDelete(app.kind); setControl(null); search.current?.focus(); }}>
                  <p>Excluir “{app.name}”?</p>
                  <p>A aba também será removida dos dashboards em que foi adicionada.</p>
                </DeleteForm>}
              </Fragment>;
            })}
          </div>
        </section>;
      })}
      {term && !groups.some(group => group.categoryMatches || group.matches.length) && <p className="empty-list">Nenhuma aba encontrada.</p>}
    </div>
    <div className="apps-catalog-footer">
      {creating && <CreateCatalogApp onCreate={onCreate} onFinish={finishCreate} />}
      <button ref={createButton} type="button" className="section-heading apps-create-button" aria-expanded={creating}
        onClick={() => setCreating(value => !value)}>＋ Criar caixa</button>
    </div>
  </aside>;
}

function CreateCatalogApp({ onCreate, onFinish }: {
  onCreate: (app: CatalogEntry) => Promise<boolean>;
  onFinish: (section?: AppSection) => void;
}) {
  const [section, setSection] = useState<AppSection>('CORE');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (saving || !value) return;
    setSaving(true);
    const saved = await onCreate({ kind: `custom:${crypto.randomUUID()}`, name: value, section });
    if (saved && input.current?.isConnected) onFinish(section);
    else {
      setSaving(false);
      setError(!saved);
    }
  }

  return <form className="create-form" aria-label="Criar caixa" onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onFinish();
    }
  }}>
    <div className="create-fields">
      <input ref={input} aria-label="Nome da aba" placeholder="Nome da aba" maxLength={MAX_NAME_LENGTH} required value={name}
        onChange={event => { setName(event.target.value); setError(false); }} />
      <select aria-label="Seção da aba" value={section} onChange={event => setSection(event.target.value as AppSection)}>
        {APP_SECTIONS.map(item => <option key={item}>{item}</option>)}
      </select>
      <button type="submit" className="create-submit" disabled={saving || !name.trim()}>Criar</button>
    </div>
    {error && <p className="form-error" role="alert">Já existe uma aba com esse nome.</p>}
  </form>;
}
