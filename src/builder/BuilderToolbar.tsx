import { useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { extensions, kinds } from './scripts.ts';
import type { Kind } from './scripts.ts';
import './builder-toolbar.css';

const icons = {
  find: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  minimap: 'M3 4h18v16H3zM15 4v16M6 8h6M6 12h4M6 16h6M17 7h2M17 10h2M17 13h2',
  back: 'm10 5-7 7 7 7M3 12h18',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM9 12h6m-6 4h6',
  right: 'm9 6 6 6-6 6',
  new: 'M12 5v14M5 12h14',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  play: 'M6 4v16l13-8Z',
  save: 'M4 3h13l4 4v14H3V3Zm3 0v7h9V3M7 21v-7h10v7',
  down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6',
  close: 'M6 6l12 12M6 18 18 6',
  closeOthers: 'M8 5h8v14H8ZM1 9l5 6m0-6-5 6M18 9l5 6m0-6-5 6',
  closeRight: 'M3 5h8v14H3Zm12 3 7 8m0-8-7 8',
  wrap: 'M3 5h18M3 11h13a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 18h5',
  font: 'M4 20 11 4h2l7 16M7 14h10',
  pin: 'M8 3h8l-1 8 3 3v2H6v-2l3-3-1-8M12 16v6',
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  reset: 'M3 11a9 9 0 1 1 3 8M3 4v7h7',
  undo: 'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3',
  restore: 'M4 9h5V4m6 0v5h5M9 20v-5H4m11 5v-5h5',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  preview: 'M2 4h20v14H2zM9 21h6m-3 0v-3',
  terminal: 'm4 5 7 7-7 7m9-1h7',
  copy: 'M8 8h12v13H8zM4 16H3V3h12v1',
  check: 'm4 12 5 5L20 6',
  warning: 'M12 3 2 21H22ZM12 9V14M12 17V18',
  info: 'M12 3a9 9 0 1 1-.01 0M12 11V17M12 7V8',
  error: 'M12 3a9 9 0 1 0 .01 0M9 9l6 6m0-6-6 6',
  Panel: 'M3 4h18v16H3zM3 9h18m-11 0v11',
  Indicator: 'M3 18l6-8 5 4 7-10',
  Metric: 'M4 14h10m-9 7c7 0 4-18 10-18h2m-3 12 6 6m0-6-6 6',
};
export function Icon({ name, size = 15 }: { name: keyof typeof icons; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill={name === 'play' ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}

type Menu = 'New' | 'Editor options';
export type ViewSettings = { fontSize: number; wrap: boolean; minimap: boolean };
type Props = {
  children: React.ReactNode; visual: boolean; auto: boolean; toggleAuto: () => void;
  onNew: (type: Kind) => void;
  onSave: () => void; onRun: () => void; onSdk: () => void; sdk: boolean; checking: boolean;
  settings: ViewSettings; onView: (change: Partial<ViewSettings>) => void; onReset: () => void;
};

function navigateFiles(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
  const tabs = (event.target as Element).closest('.eb-tabs');
  if (!tabs || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const buttons = [...tabs.querySelectorAll<HTMLButtonElement>('.eb-tab > button:first-child')];
  const from = buttons.indexOf(event.target as HTMLButtonElement);
  if (from < 0) return;
  const offset = event.key === 'ArrowLeft' ? -1 : 1;
  const to = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
    (from + offset + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[to].focus();
  buttons[to].click();
}

function scrollFiles(event: React.WheelEvent<HTMLDivElement>) {
  if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
  const tabs = (event.target as Element).closest<HTMLElement>('.eb-tabs');
  if (!tabs || tabs.scrollWidth <= tabs.clientWidth) return;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? tabs.clientWidth : 1;
  tabs.scrollLeft += event.deltaY * unit;
}

export function BuilderToolbar({ children, visual, auto, toggleAuto, onNew, onSave, onRun, checking, onSdk, sdk, settings, onView, onReset }: Props) {
  const [menu, setMenu] = useState<{ label: Menu; anchor: HTMLButtonElement }>();
  function trigger(label: Menu) {
    return { 'aria-label': label, 'aria-haspopup': 'menu' as const, 'aria-expanded': menu?.label === label,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        setMenu(menu?.label === label ? undefined : { label, anchor: event.currentTarget });
      } };
  }
  function select(action: () => void) {
    setMenu(undefined);
    menu?.anchor.focus();
    action();
  }
  return <div className="eb-toolbar" onKeyDown={navigateFiles} onWheel={scrollFiles}>
    {children}
    <button className="eb-new" title="New script" {...trigger('New')}><Icon name="new" size={16}/></button>
    <div className="eb-spacer"/>
    {!visual && <button className="eb-run" onClick={onRun} title="Run (Ctrl+Enter)" aria-label="Run" disabled={checking}>
      <Icon name="play" size={12}/><span>Run</span></button>}
    <button className="eb-save" onClick={onSave} title="Save (Ctrl+S)" aria-label="Save"><Icon name="save" size={14}/><span>Save</span></button>
    <MoreActionsButton label="Editor options" expanded={menu?.label === 'Editor options'} onClick={trigger('Editor options').onClick} />
    {menu && <ActionMenu key={menu.label} label={menu.label + ' menu'} alignEnd={menu.label !== 'New'} anchor={menu.anchor} onClose={() => setMenu(undefined)}
      maxHeight={420}>
      {menu.label === 'New' && kinds.map(kind => <button key={kind} role="menuitem" onClick={() => select(() => onNew(kind))}>
        <Icon name={kind} size={12}/>{kind}<small>.{extensions[kind]}</small>
      </button>)}
      {menu.label === 'Editor options' && <>
        {!visual && <>
          <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={auto} onClick={toggleAuto}>
            <Icon name="play" size={12}/>Auto Run
          </button>
          <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={settings.wrap} onClick={() => onView({wrap: !settings.wrap})}>
            <Icon name="wrap" size={12}/>Word wrap
          </button>
          <button type="button" role="menuitemcheckbox" tabIndex={-1} aria-checked={settings.minimap} onClick={() => onView({minimap: !settings.minimap})}>
            <Icon name="minimap" size={12}/>Minimap
          </button>
          <div className="eb-font"><Icon name="font" size={12}/>Font size
            <button type="button" role="menuitem" tabIndex={-1} aria-label="Decrease font size" disabled={settings.fontSize <= 10} onClick={() => onView({fontSize: settings.fontSize - 1})}>−</button>
            <span>{settings.fontSize}</span>
            <button type="button" role="menuitem" tabIndex={-1} aria-label="Increase font size" disabled={settings.fontSize >= 22} onClick={() => onView({fontSize: settings.fontSize + 1})}>+</button>
          </div>
        </>}
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => select(onReset)}><Icon name="reset" size={12}/>Reset layout</button>
        <div className="action-menu-divider" role="separator"/>
        <button type="button" role="menuitem" tabIndex={-1} onClick={() => select(onSdk)}><Icon name="book" size={12}/>{sdk ? 'Back to preview' : 'SDK guide'}</button>
      </>}
    </ActionMenu>}
  </div>;
}
