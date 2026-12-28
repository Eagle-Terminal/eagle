import { useEffect, useState } from 'react';
import { normalizeSearch } from '../../dashboard/SearchField.tsx';
import { Icon } from '../BuilderToolbar.tsx';
import type { Project } from '../scripts.ts';
import { CommunityList } from './CommunityList.tsx';
import { InstallDialog, InteractivePreview, LibraryPreview } from './LibraryPreview.tsx';
import { LibrarySidebar } from './LibrarySidebar.tsx';
import type { LibraryActions, LibraryView } from './libraryStore.ts';
import { initialFilters, searchPublications, searchSaved, type Filters, type Publication } from './publications.ts';
import '../builder.css';
import './public-library.css';

type Props = {
  projects: Project[];
  openBuilder?: () => void;
  openSaved: (item: Project) => void;
  openCopy: (item: Publication) => void;
  editOriginal?: (item: Publication) => void;
};
type Connected = { view: LibraryView; actions: LibraryActions };

export function PublicLibrary({ projects, openBuilder, openSaved, openCopy, editOriginal, view, actions }: Props & Connected) {
  const [linked] = useState(() => new URLSearchParams(window.location.search).get('publication'));
  const [filters, setFilters] = useState<Filters>(() => view.unavailable?.some(i => i.publicationId === linked)
    ? { ...initialFilters, view: 'Installed' } : initialFilters);
  const [selected, select] = useState(linked ?? view.items[0]?.id);
  const [expanded, setExpanded] = useState(false);
  const [reading, setReading] = useState(() => view.items.some(i => i.id === linked));
  const [removing, setRemoving] = useState<string>();
  const remove = actions.removeUnavailable;
  const hasUnavailable = !!remove && !!view.unavailable?.length;
  const unavailable = hasUnavailable && filters.view === 'Installed' && !filters.source
    ? (view.unavailable ?? []).filter(i => (!filters.type || i.type === filters.type) &&
      (!filters.section || i.section === filters.section) && normalizeSearch(i.name).includes(normalizeSearch(filters.query)))
    : [];
  const removal = unavailable.find(i => i.publicationId === removing);
  const installedIds = Object.keys(view.installed);
  const items = searchPublications(filters, view.favorites, installedIds, view.items);
  const saved = searchSaved(filters, projects, view.items);
  const privateItem = saved.find(row => row.id === selected) ?? (!items.length ? saved[0] : undefined);
  const unpublished = filters.view === 'My publications' && !view.items.some(row => row.owned);
  const empty = !view.items.length && !projects.length && !(filters.view === 'Installed' && hasUnavailable);
  const emptyMessage = filters.view === 'Saved' && !projects.length ? 'No saved scripts yet.'
    : filters.view === 'Favorites' && !view.favorites.length ? 'No favorites yet.'
    : filters.view === 'Installed' && !installedIds.length && !hasUnavailable ? 'No installations yet.'
    : unpublished ? 'No published scripts yet.' : empty ? 'No publications yet.' : 'No matching publications.';
  const item = privateItem || unavailable.some(i => i.publicationId === selected) ? undefined : items.find(row => row.id === selected) ?? items[0];

  useEffect(() => {
    if (!expanded) return;
    if (!item) { setExpanded(false); return; }
    function leave(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open], .action-menu')) setExpanded(false);
    }
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [expanded, item]);

  function change(patch: Partial<Filters>) {
    setFilters(current => ({ ...current, ...patch }));
    setReading(false);
  }
  function resetFilters() {
    setFilters(initialFilters);
    setReading(false);
    select(view.items[0]?.id);
  }
  return <section className="eb-builder el-library" aria-label="Public Library">
    <div className="eb-workbench el-workbench" data-expanded={expanded && !!item} data-reading={reading && !!item}>
      <div className="eb-start el-navigation">
        <LibrarySidebar view={filters.view} onView={view => change({ view, source: undefined })}/>
      </div>
      <div className="el-main">
        <div className="el-results">
          <CommunityList items={items} saved={saved} selected={privateItem?.id ?? item?.id} filters={filters} change={change} emptyMessage={emptyMessage}
            unavailable={unavailable} onRemove={setRemoving} loadCover={view.loadCover}
            onSelect={id => { select(id); setReading(true); }} onReset={empty ? undefined : resetFilters}/>
        </div>
        {privateItem ? <div className="el-preview-stack">
          <header className="grid-panel-header eb-head">
            <button type="button" className="el-back" aria-label="Back to publications" onClick={() => setReading(false)}><Icon name="back"/></button>
            <span>Saved · Private</span>
          </header>
          <div className="eb-toolbar el-actions">
            <h2>{privateItem.name}</h2>
            <button type="button" className="eb-save" aria-label="Open in Builder" onClick={() => openSaved(privateItem)}>Open in Builder</button>
          </div>
          <InteractivePreview key={privateItem.id} item={privateItem} projects={projects}/>
        </div> : item ? <LibraryPreview key={item.id + ':' + item.version} item={item} projects={projects}
          actions={actions} library={view} openCopy={openCopy} editOriginal={editOriginal}
          expanded={expanded} expand={() => setExpanded(!expanded)}
          back={() => { setExpanded(false); setReading(false); }}/> :
          <section className="grid-panel eb-pane" aria-label="Preview">
            <header className="grid-panel-header"><h2><span>Publication</span></h2></header>
            <div className="eb-placeholder">
              <Icon name="preview" size={24}/>
              <strong>{empty ? 'No publications yet' : unpublished ? 'No public scripts here' : 'No preview available'}</strong>
              <p>{empty ? 'Save a script in the Builder to see it here.' : unpublished ? 'Publish a script to share it with members.'
                : unavailable.length ? 'These publications are no longer available.' : 'Choose a different filter or search term.'}</p>
              {empty ? openBuilder && <button type="button" onClick={openBuilder}>Open Builder</button> :
                <button type="button" onClick={resetFilters}>Explore publications</button>}
            </div>
          </section>}
      </div>
    </div>
    {removal && remove && <InstallDialog item={removal} installed={removal}
      install={() => remove(removal.publicationId)} close={() => setRemoving(undefined)}/>}
  </section>;
}
