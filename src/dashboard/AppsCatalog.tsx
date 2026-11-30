import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import { ActionMenu, MoreActionsButton, SettingsIcon } from '../ActionMenu.tsx';
import { FlagIcon } from './MarketFlags.tsx';
import { SearchField, normalizeSearch } from './SearchField.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { MAX_NAME_LENGTH } from '../workspace.ts';
import { DashboardPreferenceMenu } from './DashboardPreferenceMenu.tsx';
import type { PreferenceMenu, SavePreference } from './DashboardPreferenceMenu.tsx';
import { DEFAULT_PREFERENCES } from './preferences.ts';
import { APP_SECTIONS, CATALOG_SECTIONS, catalogSectionApps } from './catalog.ts';
import type { AppSection, CatalogApp, CatalogEntry, CatalogInsertion, CatalogPreferences, CatalogSection } from './catalog.ts';

type CatalogPosition = { kind: string; section: CatalogSection };
type CatalogDropTarget = { section: CatalogSection; insertion?: CatalogInsertion };
type CatalogControl = CatalogPosition & { action: 'menu' | 'delete'; anchor: HTMLButtonElement };

export function AppsCatalog({ apps, preferences, layout = DEFAULT_PREFERENCES, onPreference, onAdd, onCreate, onDelete, onMove, onSetExpanded, onDragStart, onDragEnd, onClose }: {
  apps: CatalogApp[];
  preferences?: CatalogPreferences;
  layout?: typeof DEFAULT_PREFERENCES;
  onPreference?: SavePreference;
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
  const [settings, setSettings] = useState<{ anchor: HTMLButtonElement; mode: 'menu' | 'create' | PreferenceMenu } | null>(null);
  const [control, setControl] = useState<CatalogControl | null>(null);
  const closeMenu = useCallback(() => setControl(current => current?.action === 'menu' ? null : current), []);
  const search = useRef<HTMLInputElement>(null);
  const closeSettings = useCallback(() => setSettings(null), []);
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
    setSettings(null);
    if (section) {
      setQuery('');
      void onSetExpanded(section, true);
    }
    settings?.anchor.focus({ preventScroll: true });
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
    <SearchField id="apps-search" inputRef={search} placeholder="Search" value={query} onChange={value => {
      setQuery(value);
      setControl(null);
      setSearchClosed([]);
    }}>
      <button type="button" className="apps-settings-button" aria-label="Settings" title="Settings"
        aria-haspopup="menu" aria-expanded={Boolean(settings)}
        onClick={event => setSettings(settings ? null : { anchor: event.currentTarget, mode: 'menu' })}>
        <SettingsIcon />
      </button>
    </SearchField>
    {settings?.mode === 'menu' && <ActionMenu anchor={settings.anchor} alignEnd label="Add Apps settings" onClose={closeSettings}>
      <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => setSettings({ ...settings, mode: 'create' })}><AppsPreferenceIcon kind="create" />Create panel</button>
      {onPreference && <>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'joined' })}><AppsPreferenceIcon kind="joined" />Panels</button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'verticalScroll' })}><AppsPreferenceIcon kind="verticalScroll" />Page overflow</button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'widgets' })}><AppsPreferenceIcon kind="widgets" />Widgets</button>
      </>}
    </ActionMenu>}
    {settings && settings.mode !== 'menu' && settings.mode !== 'create' && onPreference &&
      <DashboardPreferenceMenu anchor={settings.anchor} mode={settings.mode} settings={layout} save={onPreference} onClose={closeSettings} />}
    {settings?.mode === 'create' && <CreateCatalogApp onCreate={onCreate} onFinish={finishCreate} />}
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
              const favorite = preferences?.favorites?.includes(app.kind) ?? false;
              const originalSection = preferences?.sections?.[app.kind] ?? app.section;
              return <Fragment key={app.kind}>
                <div className="dashboard-row"
                  data-catalog-insertion={target?.insertion?.kind === app.kind ? target.insertion.side : undefined}
                  onDragOver={event => previewDrop(event, section, rowInsertion(event, app.kind))}
                  onDrop={event => completeDrop(event, section, rowInsertion(event, app.kind))}>
                  <button type="button" className="dashboard-link apps-catalog-item" aria-disabled={layout.joined || undefined} draggable
                    onClick={() => onAdd(app)} onDragStart={event => {
                      setDragSource({ kind: app.kind, section });
                      setControl(null);
                      onDragStart(event, app);
                    }} onDragEnd={endDrag}>{app.name}</button>
                  <button type="button" className="market-flag-button dashboard-flag-button apps-favorite-flag"
                    aria-label={favorite ? 'Remove ' + app.name + ' from Favorites' : 'Add ' + app.name + ' to Favorites'}
                    aria-pressed={favorite} title={favorite ? 'Remove from Favorites' : 'Add to Favorites'}
                    onClick={() => void onMove(app.kind, favorite ? 'FAVORITES' : originalSection,
                      favorite ? originalSection : 'FAVORITES')}><FlagIcon /></button>
                  {app.kind.startsWith('custom:') && <MoreActionsButton label={`Options for ${app.name}`} expanded={menuOpen}
                    onClick={event => setControl(menuOpen ? null : { kind: app.kind, section, action: 'menu', anchor: event.currentTarget })} />}
                </div>
                {menuOpen && <ActionMenu anchor={active.anchor} alignEnd label={`Actions for ${app.name}`} onClose={closeMenu}>
                  <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => setControl({ ...active, action: 'delete' })}>
                    <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4" /></svg>
                    Delete
                  </button>
                </ActionMenu>}
                {active?.action === 'delete' && <DeleteForm label={`Delete ${app.name}`} confirmLabel="Delete"
                  onCancel={() => { setControl(null); active.anchor.focus(); }}
                  onConfirm={async () => { await onDelete(app.kind); setControl(null); search.current?.focus(); }}>
                  <p>Delete “{app.name}”?</p>
                  <p>The app will also be removed from the dashboards that use it.</p>
                </DeleteForm>}
              </Fragment>;
            })}
          </div>
        </section>;
      })}
      {term && !groups.some(group => group.categoryMatches || group.matches.length) && <p className="empty-list">No apps found.</p>}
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

  return <form className="create-form" aria-label="Create panel" onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onFinish();
    }
  }}>
    <div className="create-fields">
      <input ref={input} aria-label="App name" placeholder="App name" maxLength={MAX_NAME_LENGTH} required value={name}
        onChange={event => { setName(event.target.value); setError(false); }} />
      <select aria-label="App category" value={section} onChange={event => setSection(event.target.value as AppSection)}>
        {APP_SECTIONS.map(item => <option key={item}>{item}</option>)}
      </select>
      <button type="submit" className="create-submit" disabled={saving || !name.trim()}>Create</button>
    </div>
    {error && <p className="form-error" role="alert">An app with this name already exists.</p>}
  </form>;
}

const preferenceGlyphs = {
  create: 'M2.5 3h11v10h-11zM8 5v6m-3-3h6',
  joined: 'M2.5 3h11v10h-11zM7 3v10m0-5h6.5',
  verticalScroll: 'm5 5 3-3 3 3m-3-3v12m-3-3 3 3 3-3',
  widgets: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
};

function AppsPreferenceIcon({ kind }: { kind: keyof typeof preferenceGlyphs }) {
  return <svg className="apps-preference-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d={preferenceGlyphs[kind]} /></svg>;
}
