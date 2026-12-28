import { useLayoutEffect, useRef } from 'react';
import { sectionLabel } from '../../dashboard/catalog.ts';
import { SearchField } from '../../dashboard/SearchField.tsx';
import { Icon } from '../BuilderToolbar.tsx';
import { kinds, type Project } from '../scripts.ts';
import { LibraryIcon } from './LibraryIcon.tsx';
import type { LibraryView, UnavailableInstallation } from './libraryStore.ts';
import { PublicationThumbnail } from './PublicationThumbnail.tsx';
import type { Filters, Publication } from './publications.ts';
import '../builder-start.css';
import './community-list.css';

type Props = {
  loadCover?: LibraryView['loadCover'];
  items: readonly Publication[];
  saved: readonly Project[];
  selected?: string;
  emptyMessage: string;
  filters: Filters;
  change: (patch: Partial<Filters>) => void;
  onSelect: (id: string) => void;
  onReset?: () => void;
  unavailable: readonly UnavailableInstallation[];
  onRemove: (id: string) => void;
};

const count = new Intl.NumberFormat('en-US');
const typeLabels = { Panel: 'Apps', Indicator: 'Indicators', Metric: 'Metrics' };

export function CommunityList({ items, saved, selected, filters, emptyMessage, change, onSelect, onReset, unavailable, onRemove, loadCover }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const index = [...saved, ...items].findIndex(item => item.id === selected);
  useLayoutEffect(() => {
    const row = current.current;
    const container = list.current;
    if (!row || !container) return;
    // Keep the selected publication visible without scrolling the workspace.
    const top = row.offsetTop;
    if (top < container.scrollTop) container.scrollTop = top;
    else if (top + row.offsetHeight > container.scrollTop + container.clientHeight) {
      container.scrollTop = top + row.offsetHeight - container.clientHeight;
    }
  }, [selected, index]);

  return <section className="grid-panel el-community" aria-label="Community">
    <header className="grid-panel-header">
      <h2><span>{filters.view === 'Saved' ? 'Saved' : 'Community'}</span></h2>
      <small aria-live="polite">
        {filters.view !== 'Saved' && count.format(items.length) + (items.length === 1 ? ' publication' : ' publications')}
        {filters.view === 'Saved' ? count.format(saved.length) : saved.length > 0 && ' · ' + count.format(saved.length) + ' saved'}
      </small>
    </header>
    <SearchField label="Search publications" placeholder="Search scripts or authors" value={filters.query}
      onChange={query => change({ query })}>
      <svg className="el-search-icon" aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <circle cx="6.5" cy="6.5" r="4.75"/><path d="m10 10 4 4"/>
      </svg>
    </SearchField>
    <div className="el-community-filters" role="group" aria-label="Filter publications">
      {kinds.map(type => <button key={type} type="button" aria-pressed={filters.type === type}
        onClick={() => change({ type: filters.type === type ? undefined : type })}>
        {typeLabels[type]}
      </button>)}
    </div>
    <div className="eb-library-list el-publications" ref={list}>
      {saved.map(item =>
        <button type="button" className="eb-script-row" key={'saved:' + item.id} ref={selected === item.id ? current : undefined}
          aria-pressed={selected === item.id} aria-label={'Preview ' + item.name} onClick={() => onSelect(item.id)}>
          <span className="el-thumbnail" style={{ display: 'grid', placeItems: 'center' }}><Icon name={item.type} size={22}/></span>
          <span className="el-description">
            <strong title={item.name}>{item.name}</strong>
            <small>Saved · Private</small>
            <small>{item.type} · {sectionLabel(item.section)}</small>
          </span>
          <span className="el-stats"><LibraryIcon name="lock"/></span>
        </button>)}
      {items.map(item =>
        <button type="button" className="eb-script-row" key={item.id} ref={selected === item.id ? current : undefined}
          aria-pressed={selected === item.id}
          aria-label={'Preview ' + item.name}
          aria-description={`${item.type} by ${item.author}, ${item.protected ? 'protected' : 'open'} source, ${item.installs} installs, ${item.stars} favorites`}
          onClick={() => onSelect(item.id)}>
          <PublicationThumbnail item={item} loadCover={loadCover}/>
          <span className="el-description">
            <strong title={item.name}>{item.name}</strong>
            <small>{item.localOnly ? 'Local only · ' : 'by '}{item.author}</small>
            <small>{item.type} · {sectionLabel(item.section)}</small>
          </span>
          <span className="el-stats">
            <small title={item.protected ? 'Protected source' : 'Open source'}>
              {item.protected ? <LibraryIcon name="lock"/> : <Icon name="code" size={14}/>}
            </small>
            <small title="Installs"><LibraryIcon name="download" size={13}/>{count.format(item.installs)}</small>
            <small title="Favorites"><LibraryIcon name="star" size={13}/>{count.format(item.stars)}</small>
          </span>
        </button>)}
      {unavailable.map(item => <div key={item.publicationId} className="eb-library-note">
        <strong>{item.name}</strong> · Publication unavailable
        <button type="button" aria-label={'Remove ' + item.name} onClick={() => onRemove(item.publicationId)}>Remove</button>
      </div>)}
      {!items.length && !saved.length && !unavailable.length && <div className="eb-library-note">{emptyMessage}
        {onReset && <button type="button" onClick={onReset}>Reset filters</button>}
      </div>}
    </div>
  </section>;
}
