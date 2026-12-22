import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { ActionMenu, MoreActionsButton, SettingsIcon } from '../ActionMenu.tsx';
import { FlagIcon } from './MarketFlags.tsx';
import { SearchField, normalizeSearch } from './SearchField.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import { DashboardPreferenceMenu } from './DashboardPreferenceMenu.tsx';
import type { PreferenceMenu, SavePreference } from './DashboardPreferenceMenu.tsx';
import { playAppSound, prepareAppSounds } from './appSounds.ts';
import { DEFAULT_PREFERENCES } from './preferences.ts';
import { CATALOG_SECTIONS, catalogSectionApps, sectionLabel } from './catalog.ts';
import type { CatalogApp, CatalogInsertion, CatalogPreferences, CatalogSection } from './catalog.ts';

type CatalogPosition = { kind: string; section: CatalogSection };
type CatalogDropTarget = { section: CatalogSection; insertion?: CatalogInsertion };
type CatalogControl = CatalogPosition & { action: 'menu' | 'delete'; anchor: HTMLButtonElement };

export function AppsCatalog({ apps, preferences, layout = DEFAULT_PREFERENCES, onPreference, onAdd, onDelete, onMove, onSetExpanded, onDragStart, onDragEnd, onClose, onOpenAppPage, themeSettings, wingSettings, onAddSeparator, soundsEnabled = true }: {
  apps: CatalogApp[];
  preferences?: CatalogPreferences;
  layout?: typeof DEFAULT_PREFERENCES;
  onPreference?: SavePreference;
  onAdd: (app: CatalogApp) => Promise<boolean>;
  onDelete: (kind: string) => Promise<boolean>;
  onMove: (kind: string, from: CatalogSection, to: CatalogSection, insertion?: CatalogInsertion) => Promise<boolean>;
  onSetExpanded: (section: CatalogSection, expanded: boolean) => Promise<boolean>;
  onDragStart: (event: DragEvent<HTMLButtonElement>, app: CatalogApp) => void;
  onDragEnd: () => void;
  onClose: () => void;
  themeSettings: ReactNode;
  wingSettings: ReactNode;
  soundsEnabled?: boolean;
  onAddSeparator?: () => void;
  onOpenAppPage: (page: 'builder' | 'public-library') => void;
}) {
  const [query, setQuery] = useState('');
  const [addFailed, setAddFailed] = useState(false);
  const [searchClosed, setSearchClosed] = useState<CatalogSection[]>([]);
  const [dragSource, setDragSource] = useState<CatalogPosition | null>(null);
  const [dropTarget, setDropTarget] = useState<CatalogDropTarget | null>(null);
  const [settings, setSettings] = useState<{ anchor: HTMLButtonElement; mode: 'menu' | 'themes' | 'wings' | 'shortcuts' | PreferenceMenu } | null>(null);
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
    const matches = catalogSectionApps(apps, section, preferences).filter(app => app.kind !== 'separator' && matchesSearch(`${section} ${app.name}`));
    return { section, categoryMatches, matches };
  });

  useEffect(() => { search.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (soundsEnabled) prepareAppSounds();
  }, [soundsEnabled]);
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [onClose]);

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
      setAddFailed(false);
      setControl(null);
      setSearchClosed([]);
    }}>
      <button type="button" className="apps-settings-button" aria-label="Settings" title="Settings"
        aria-haspopup="menu" aria-expanded={Boolean(settings)}
        onClick={event => setSettings(settings ? null : { anchor: event.currentTarget, mode: 'menu' })}>
        <SettingsIcon />
      </button>
    </SearchField>
    {addFailed && <p className="apps-add-notice" role="status">No space for another panel. Resize a panel or enable page overflow.</p>}
    {settings?.mode === 'menu' && <ActionMenu anchor={settings.anchor} alignEnd label="Add Apps settings" onClose={closeSettings}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        closeSettings();
        onOpenAppPage('public-library');
      }}><AppsPreferenceIcon kind="library" />Public Library</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
        closeSettings();
        onOpenAppPage('builder');
      }}><AppsPreferenceIcon kind="builder" />Builder</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={!onAddSeparator} title={!onAddSeparator ? 'Place two panels next to each other' : undefined} onClick={() => {
        closeSettings();
        onAddSeparator?.();
      }}><AppsPreferenceIcon kind="separator" />Separator</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'wings' })}>
        <AppsPreferenceIcon kind="wings" />Wings
      </button>
      <hr className="action-menu-divider" />
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'themes' })}><AppsPreferenceIcon kind="themes" />Themes</button>
      {onPreference && <>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'joined' })}><AppsPreferenceIcon kind="joined" />Panels</button>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'verticalScroll' })}><AppsPreferenceIcon kind="verticalScroll" />Page overflow</button>
      </>}
      <hr className="action-menu-divider" />
      {onPreference && <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => setSettings({ ...settings, mode: 'widgets' })}><AppsPreferenceIcon kind="widgets" />Widgets</button>}
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => setSettings({ ...settings, mode: 'shortcuts' })}>
        <AppsPreferenceIcon kind="shortcuts" />Shortcuts
      </button>
    </ActionMenu>}
    {settings?.mode === 'themes' && <ActionMenu anchor={settings.anchor} alignEnd dialog label="Themes" onClose={closeSettings}>
      {themeSettings}
    </ActionMenu>}
    {settings?.mode === 'wings' && <ActionMenu anchor={settings.anchor} alignEnd dialog label="Wings" onClose={closeSettings}>
      {wingSettings}
    </ActionMenu>}
    {settings?.mode === 'shortcuts' && <ActionMenu anchor={settings.anchor} alignEnd dialog label="Shortcuts" onClose={closeSettings}>
      <table className="apps-shortcuts">
        <thead><tr><th scope="col">Action</th><th scope="col">Keyboard</th><th scope="col">Mouse</th></tr></thead>
        <tbody />
      </table>
    </ActionMenu>}
    {settings && settings.mode !== 'menu' && settings.mode !== 'themes' && settings.mode !== 'wings' && settings.mode !== 'shortcuts' && onPreference &&
      <DashboardPreferenceMenu anchor={settings.anchor} mode={settings.mode} settings={layout} save={onPreference} onClose={closeSettings} />}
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
              {sectionLabel(section)}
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
              const publication = app.kind.startsWith('custom:library-') && app.kind.slice('custom:library-'.length);
              const originalSection = preferences?.sections?.[app.kind] ?? app.section;
              return <Fragment key={app.kind}>
                <div className="dashboard-row"
                  onPointerEnter={event => {
                    if (soundsEnabled && !dragSource && event.pointerType === 'mouse') playAppSound('hover');
                  }}
                  data-catalog-insertion={target?.insertion?.kind === app.kind ? target.insertion.side : undefined}
                  onDragOver={event => previewDrop(event, section, rowInsertion(event, app.kind))}
                  onDrop={event => completeDrop(event, section, rowInsertion(event, app.kind))}>
                  <button type="button" className="dashboard-link apps-catalog-item" aria-disabled={layout.joined || undefined} draggable
                    onClick={() => {
                      if (layout.joined) return;
                      if (soundsEnabled) playAppSound('click');
                      void onAdd(app).then(added => setAddFailed(!added));
                    }} onDragStart={event => {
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
                  {publication ? <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
                    closeMenu();
                    const target = new URL(window.location.href);
                    target.searchParams.set('publication', publication);
                    window.history.replaceState(window.history.state, '', target);
                    onOpenAppPage('public-library');
                  }}><AppsPreferenceIcon kind="library" />Manage in Public Library</button> :
                  <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => setControl({ ...active, action: 'delete' })}>
                    <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4" /></svg>
                    Delete
                  </button>}
                </ActionMenu>}
                {active?.action === 'delete' && <DeleteForm label={`Delete ${app.name}`} confirmLabel="Delete"
                  onCancel={() => { setControl(null); active.anchor.focus(); }}
                  onConfirm={async () => { await onDelete(app.kind); setControl(null); search.current?.focus(); }}>
                  <p>Delete “{app.name}”?</p>
                  <p>The app will also be removed from the dashboards that use it.</p>
                  {app.engine === 'jsx' && <p>The private script stays in My Scripts. Save it again to restore the app.</p>}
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

const preferenceGlyphs = {
  separator: 'M2 8h12',
  themes: 'M8 14a6 6 0 1 1 0-12 6 6 0 0 1 0 12Zm0-12v12',
  library: 'M2 3h3v10H2zm4 0h3v10H6zm4 1 2.5-1 3 9-2.5 1z',
  builder: 'm5 4-4 4 4 4m6-8 4 4-4 4M9 2 7 14',
  joined: 'M2.5 3h11v10h-11zM7 3v10m0-5h6.5',
  verticalScroll: 'm5 5 3-3 3 3m-3-3v12m-3-3 3 3 3-3',
  widgets: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
  shortcuts: 'M1.5 4h13v8h-13zM4 6.5h.2m2.5 0h.2m2.5 0h.2m2.4 0h.2M5 9.5h6',
  wings: 'M2 2h2v12H2zm3 1c4 1 7 3 8.5 6H10c1 2 .8 3.5 0 4.5L8 12.5c0 1.5-1 2.5-3 3.5z',
};

function AppsPreferenceIcon({ kind }: { kind: keyof typeof preferenceGlyphs }) {
  return <svg className="apps-preference-icon" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d={preferenceGlyphs[kind]} /></svg>;
}
