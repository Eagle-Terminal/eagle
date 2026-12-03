import { ActionMenu } from '../ActionMenu.tsx';
import { createContext, useContext, useId, useState } from 'react';
import { DEFAULT_FLAG_FAVORITES, WATCH_FLAG_IDS, WATCH_FLAGS } from './marketData.ts';
import type { WatchFlag } from './marketData.ts';

export function PinIcon() {
  return <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 3h8l-1 7 3 3v2H6v-2l3-3z" /><path className="pin-stem" d="M12 15v7" /></svg>;
}

export function FlagIcon() {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 14V2m0 1h9l-2 3 2 3H3" /></svg>;
}

export function FolderIcon() {
  return <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M1.5 4h5l1.5 2h6.5v7h-13z" /></svg>;
}

export function FolderColor({ name, color, onChange, colorTitle, onColorTitle }: {
  name: string; color?: WatchFlag; onChange: (color?: WatchFlag) => void;
  colorTitle?: boolean; onColorTitle?: (value: boolean) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  return <>
    <button type="button" className="folder-color-button" aria-label={'Color for ' + name} title={'Color for ' + name}
      aria-haspopup="menu" aria-expanded={Boolean(anchor)} data-flag={color} onClick={event => {
        setAnchor(anchor ? undefined : event.currentTarget);
      }}><FolderIcon /></button>
    {anchor && <ActionMenu anchor={anchor} label="Folder colors" onClose={() => setAnchor(undefined)}>
      <FlagPalette icon={FolderIcon} value={color} onSelect={value => { onChange(value); setAnchor(undefined); }} />
      {onColorTitle && <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={colorTitle === true}
        onClick={() => onColorTitle(!colorTitle)}>Apply color to title</button>}
      {color && <button type="button" role="menuitem" onClick={() => { onChange(); setAnchor(undefined); }}>Clear color</button>}
    </ActionMenu>}
  </>;
}

export const FlagPalettePreferences = createContext<{
  favorites?: readonly WatchFlag[];
  toggleFavorite: (flag: WatchFlag) => void;
}>({ toggleFavorite: () => {} });

export function FlagPalette({ value, onSelect, icon: Icon = FlagIcon }: { value?: WatchFlag; onSelect: (flag: WatchFlag) => void; icon?: typeof FlagIcon }) {
  const { favorites = DEFAULT_FLAG_FAVORITES, toggleFavorite } = useContext(FlagPalettePreferences);
  const [expanded, setExpanded] = useState(false);
  const optionsId = useId();

  function swatch(flag: WatchFlag) {
    const { label } = WATCH_FLAGS[flag];
    return <button key={flag} type="button" role="menuitemradio" aria-label={label} aria-checked={value === flag}
      title={label} data-flag={flag} tabIndex={-1} onClick={() => onSelect(flag)}><Icon /></button>;
  }

  return <div className="market-flag-palette">
    <div className="market-flag-quick">
      {favorites.slice(0, -1).map(swatch)}
      <span className="market-flag-quick-end">
        {!!favorites.length && swatch(favorites[favorites.length - 1])}
        <button type="button" role="menuitem" tabIndex={-1} className="market-flag-more"
          aria-label="More flag colors" title="More flag colors" aria-controls={optionsId} aria-expanded={expanded}
          onClick={() => setExpanded(open => !open)}>+</button>
      </span>
    </div>
    <div id={optionsId} className="market-flag-options" role="group" aria-label="All flag colors" hidden={!expanded}>
      {expanded && WATCH_FLAG_IDS.map(flag => {
        const { label } = WATCH_FLAGS[flag];
        const favorite = favorites.includes(flag);
        const favoriteLabel = (favorite ? 'Remove ' : 'Add ') + label + (favorite ? ' from favorites' : ' to favorites');
        return <div key={flag} className="market-flag-option">
          <button type="button" role="menuitemradio" aria-label={'Use ' + label} aria-checked={value === flag}
            tabIndex={-1} onClick={() => onSelect(flag)}>
            <span data-flag={flag}><Icon /></span>{label}
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={favorite} aria-label={favoriteLabel}
            title={favoriteLabel} tabIndex={-1} className="market-flag-star" onClick={() => toggleFavorite(flag)}>
            {favorite ? '★' : '☆'}
          </button>
        </div>;
      })}
    </div>
  </div>;
}
