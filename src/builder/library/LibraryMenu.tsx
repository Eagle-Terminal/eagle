import { useState, type ReactNode } from 'react';
import { ActionMenu } from '../../ActionMenu.tsx';
import { Icon } from '../BuilderToolbar.tsx';

type Choice<T> = { value: T; name: string; caption?: string; icon?: ReactNode };

export function LibraryMenu<T>({ label, choices, value, onChange, alignEnd }: {
  label: string;
  choices: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  alignEnd?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const current = choices.find(item => item.value === value);
  const caption = current?.caption ?? current?.name ?? label;
  return <>
    <button className="market-compact-button el-menu-button" type="button"
      aria-label={label} aria-description={current?.name} title={caption}
      aria-expanded={!!anchor} aria-haspopup="menu" onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>
      <span>{caption}</span><Icon name="down" size={12}/>
    </button>
    {anchor && <ActionMenu label={label + ' options'} anchor={anchor} alignEnd={alignEnd} onClose={() => setAnchor(undefined)}>
      {choices.map(item => <button key={item.name} role="menuitemradio" type="button" tabIndex={-1}
        aria-checked={item.value === value} onClick={() => {
          onChange(item.value);
          setAnchor(undefined);
          anchor.focus({ preventScroll: true });
        }}>{item.icon}{item.name}</button>)}
    </ActionMenu>}
  </>;
}
