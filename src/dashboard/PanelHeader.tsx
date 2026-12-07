import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { FlagIcon, FlagPalette, PinIcon } from './MarketFlags.tsx';
import { WATCH_FLAGS } from './marketData.ts';
import type { WatchFlag } from './marketData.ts';
import { MAX_NAME_LENGTH, PANEL_SIZES } from '../workspace.ts';
import type { PanelSize } from '../workspace.ts';
import type { ChartHeaderControls } from '../chart/ChartPanel.tsx';
import type { PanelPopupMode } from './usePanelPopups.ts';

const popupOptions = [
  { mode: 'floating', label: 'Float on dashboard' },
  { mode: 'window', label: 'Open in separate window' },
] as const;

const sizeLabels: Record<PanelSize, string> = { small: 'Small', normal: 'Normal', large: 'Large' };

type PanelMove = {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  'aria-disabled': boolean;
};

export function PanelHeader({ title, appName, move, onRename, onDelete, settingsAction, size, onSize, sidebarSize, onPopup, onDock, chartTools, color, onColor, shareText }: {
  title: string;
  appName: string;
  onPopup: (mode: PanelPopupMode, anchor: HTMLElement) => boolean;
  onDock?: () => void;
  color?: WatchFlag;
  onColor?: (color: WatchFlag) => void;
  move?: PanelMove;
  onRename?: (title: string) => void;
  onDelete?: () => void;
  settingsAction?: ReactNode;
  chartTools?: ChartHeaderControls;
  size: PanelSize;
  onSize?: (size: PanelSize) => void;
  sidebarSize?: { size: PanelSize; setSize: (size: PanelSize) => void };
  shareText?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [popupAnchor, setPopupAnchor] = useState<HTMLButtonElement | null>(null);
  const [sizeAnchor, setSizeAnchor] = useState<HTMLButtonElement | null>(null);
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLButtonElement | null>(null);
  const [colorAnchor, setColorAnchor] = useState<HTMLButtonElement | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [share, setShare] = useState<{ anchor: HTMLButtonElement; text: string }>();

  function sizeOptions(current: PanelSize, setSize: (size: PanelSize) => void) {
    return PANEL_SIZES.map(next => <button key={next} type="button" role="menuitemradio" tabIndex={-1}
      aria-checked={current === next} onClick={() => {
        setSize(next);
        setSizeAnchor(null);
        sizeAnchor?.focus({ preventScroll: true });
      }}>{sidebarSize && next === 'normal' ? 'Medium' : sizeLabels[next]}</button>);
  }

  return <>
    <header className="grid-panel-header" onPointerDown={event => {
      const ViewElement = event.currentTarget.ownerDocument.defaultView?.Element ?? Element;
      if (event.target instanceof ViewElement && !event.target.closest('h2, .grid-panel-header-tools, .panel-link-color, .panel-dock, .chart-head-button')) move?.onPointerDown(event);
    }}>
      {chartTools ? chartTools.shortcuts : onRename && <h2><span>{title}</span></h2>}
      {move && <button type="button" className="grid-panel-move" aria-label={`Move ${title}`}
        aria-disabled={move['aria-disabled']} onKeyDown={move.onKeyDown} />}
      {onDock && !chartTools && <button type="button" className="panel-dock" aria-label={'Return ' + title + ' to dashboard'}
        title="Return to dashboard" onClick={onDock}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M9 3H3v12h12V9m0-6L8 10m0-4v4h4" /></svg>
      </button>}
      <div className="grid-panel-header-tools">
        <MoreActionsButton label={`Options for ${title}`} expanded={anchor !== null}
          onClick={event => {
            setPopupBlocked(false);
            setAnchor(anchor ? null : event.currentTarget);
          }} />
        {color && onColor && <button type="button" className="panel-link-color" data-flag={color}
          aria-haspopup="menu" aria-expanded={colorAnchor !== null} aria-label={`Link color: ${WATCH_FLAGS[color].label}`}
          title={`Link color: ${WATCH_FLAGS[color].label}`} onClick={event => setColorAnchor(colorAnchor ? null : event.currentTarget)}>
          <FlagIcon />
        </button>}
      </div>
    </header>
    {anchor && <ActionMenu anchor={anchor} alignEnd label={`Actions for ${title}`} onClose={() => setAnchor(null)}>
      {chartTools && chartTools.actions.length > 0 && <>
        {chartTools.actions.map(action => <div key={action.key} className="chart-action-row">
          <button type="button" role="menuitem" tabIndex={-1} className="chart-action-open" onClick={() => {
            setAnchor(null);
            action.open(anchor);
          }}><span className="chart-menu-icon" aria-hidden="true">{action.icon}</span>{action.label}</button>
          <button type="button" className="pin-button chart-action-pin" aria-pressed={action.pinned}
            aria-label={`${action.pinned ? 'Unpin' : 'Pin'} ${action.label}`}
            title={action.pinned ? 'Remove from toolbar' : 'Pin to toolbar'}
            onClick={() => action.togglePin()}><PinIcon /></button>
        </div>)}
        <div className="action-menu-separator" role="separator" />
      </>}
      <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" onClick={() => { setPopupAnchor(anchor); setAnchor(null); }}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M9 3h6v6m0-6-7 7m5 1v4H3V5h4" /></svg>
        Pop up
      </button>
      {(chartTools || onRename) && <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="dialog" onClick={() => {
        setAnchor(null);
        if (chartTools) chartTools.open('settings', anchor);
        else setSettingsAnchor(anchor);
      }}><svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M3 9h12M3 13h12M6 3v4m6 0v4m-5 0v4" /></svg>
        Settings
      </button>}
      {chartTools && onDock && <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => { setAnchor(null); onDock(); }}>Return to dashboard</button>}
      {onSize && <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setSizeAnchor(anchor); setAnchor(null); }}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 8V3h5m2 0h5v5m0 2v5h-5m-2 0H3v-5M3 3l4 4m8 8-4-4" /></svg>
        Size
      </button>}
      {shareText !== undefined && <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="dialog" onClick={() => {
        setShare({ anchor, text: shareText });
        setAnchor(null);
      }}>Share to X</button>}
      {onDelete && <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={onDelete}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4" /></svg>
        Delete
      </button>}
    </ActionMenu>}
    {share && <ActionMenu anchor={share.anchor} alignEnd dialog label="Share to X" onClose={() => setShare(undefined)}>
      <div className="market-watch-editor">
        <textarea aria-label="Post text" rows={3} maxLength={280} value={share.text}
          onChange={event => setShare({ ...share, text: event.currentTarget.value })} />
        <a className="panel-share-link" href={`https://x.com/intent/tweet?${new URLSearchParams({ text: share.text })}`}
          target="_blank" rel="noopener noreferrer">Open composer on X</a>
      </div>
    </ActionMenu>}
    {popupAnchor && <ActionMenu anchor={popupAnchor} alignEnd label={`Pop up ${title}`} onClose={() => setPopupAnchor(null)}>
      {popupOptions.map(({ mode, label }) => <button key={mode} type="button" role="menuitem" tabIndex={-1} onClick={() => {
        setPopupAnchor(null);
        setPopupBlocked(!onPopup(mode, popupAnchor));
      }}>{label}</button>)}
    </ActionMenu>}
    {sizeAnchor && onSize && <ActionMenu anchor={sizeAnchor} alignEnd label={`Size of ${title}`} onClose={() => setSizeAnchor(null)}>
      {sidebarSize ? <>
        <div className="panel-size-group" role="group" aria-label="Folders and watchlists">
          <span>Folders and watchlists</span>
          {sizeOptions(sidebarSize.size, sidebarSize.setSize)}
        </div>
        <div className="panel-size-group" role="group" aria-label="Watchlist table">
          <span>Watchlist table</span>
          {sizeOptions(size, onSize)}
        </div>
      </> : sizeOptions(size, onSize)}
    </ActionMenu>}
    {onRename && settingsAnchor && <PanelSettings title={title} appName={appName} onSave={onRename} action={settingsAction} onClose={() => {
      setSettingsAnchor(null);
      settingsAnchor.focus({ preventScroll: true });
    }} />}
    {colorAnchor && color && onColor && <ActionMenu anchor={colorAnchor} alignEnd label={`Link color for ${title}`} onClose={() => setColorAnchor(null)}>
      <div className="panel-color-palette">
        <FlagPalette value={color} onSelect={flag => { onColor(flag); setColorAnchor(null); }} />
      </div>
    </ActionMenu>}
    {popupBlocked && <p className="panel-popup-warning" role="alert">Pop-up blocked by the browser.</p>}
  </>;
}

function PanelSettings({ title, appName, onSave, onClose, action }: {
  title: string;
  appName: string;
  onSave: (title: string) => void;
  onClose: () => void;
  action?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(title);
  const headingId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.open = true;
    }
    input.current?.focus();
  }, []);

  function dismiss() {
    const element = dialog.current;
    if (element?.open) {
      if (typeof element.close === 'function') element.close();
      else element.open = false;
    }
    onClose();
  }

  return <dialog ref={dialog} className="panel-settings" aria-labelledby={headingId}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    <form className="create-form" aria-label="Settings" onSubmit={event => {
      event.preventDefault();
      const value = name.trim();
      onSave(value === appName ? '' : value);
      dismiss();
    }} onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }
    }}>
      <h2 id={headingId}>Settings</h2>
      <div className="create-fields">
        <input ref={input} aria-label="Panel name" placeholder={appName} maxLength={MAX_NAME_LENGTH} value={name}
          onChange={event => setName(event.target.value)} />
        <button type="submit" className="create-submit">Save</button>
        <button type="button" className="create-submit" onClick={dismiss}>Cancel</button>
      </div>
      {action && <div className="panel-settings-action">{action}</div>}
    </form>
  </dialog>;
}
