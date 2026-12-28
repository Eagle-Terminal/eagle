import { LibraryIcon } from './LibraryIcon.tsx';
import { LibraryMenu } from './LibraryMenu.tsx';
import type { Filters } from './publications.ts';
import '../builder-start.css';

const views = [
  ['Explore', 'explore'], ['Saved', 'folder'], ['Favorites', 'star'], ['Installed', 'download'], ['My publications', 'layers'],
] as const;
const navigation = views.map(([value, icon]) => ({
  value, name: value, icon: <LibraryIcon name={icon} size={16}/>,
}));

export function LibrarySidebar({ view, onView }: {
  view: Filters['view']; onView: (view: Filters['view']) => void;
}) {
  return <>
    <aside className="grid-panel eb-library el-sidebar" aria-label="Library filters">
      <header className="grid-panel-header"><h2><span>Library</span></h2></header>
      <div className="eb-library-list">
        {navigation.map(item => <button type="button" className="eb-script-row" key={item.value}
          aria-pressed={view === item.value} onClick={() => onView(item.value)}>
          {item.icon}<span>{item.name}</span>
        </button>)}
      </div>
    </aside>
    <div className="el-compact-nav">
      <LibraryMenu label="Library" choices={navigation} value={view} onChange={onView}/>
    </div>
  </>;
}
