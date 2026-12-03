import { MoreActionsButton } from '../ActionMenu.tsx';
import { SearchField } from './SearchField.tsx';

type Shortcut = { name: string; selected?: boolean; open: () => void; disabled?: boolean; expanded?: boolean };

export function PickerHeader({ searchLabel, query, onSearch, optionsLabel, options, openOptions, favoriteLabel, shortcuts, actions = [] }: {
  searchLabel: string; query: string; onSearch: (query: string) => void; optionsLabel: string; options?: HTMLButtonElement;
  openOptions: (anchor?: HTMLButtonElement) => void; favoriteLabel: string; shortcuts: Shortcut[]; actions?: Shortcut[];
}) {
  return <div className="picker-header">
    <SearchField label={searchLabel} placeholder="Search" value={query} onChange={onSearch}>
      <MoreActionsButton label={optionsLabel} expanded={Boolean(options)}
        onClick={event => openOptions(options ? undefined : event.currentTarget)} />
    </SearchField>
    {(actions.length > 0 || shortcuts.length > 0) && <div className="folder-list picker-favorites" role="group" aria-label={favoriteLabel}>
      {[...actions, ...shortcuts].map(({ name, selected, open, disabled, expanded }, index) => <span className="folder-choice" key={(index < actions.length ? 'action:' : 'template:') + name}>
        {index > 0 && <span className="folder-dot" aria-hidden="true">•</span>}
        <button type="button" className={'folder-link' + (selected ? ' is-selected' : '')} aria-pressed={selected} aria-expanded={expanded} disabled={disabled} title={name} onClick={open}>{name}</button>
      </span>)}
    </div>}
  </div>;
}
