import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';
import { FlagIcon, FlagPalette, PinIcon } from './MarketFlags.tsx';
import { WatchActionIcon } from './WatchActionIcon.tsx';
import type { PanelSetting } from './PanelSettings.ts';
import { WATCH_FLAGS } from './marketData.ts';
import type { WatchFlag } from './marketData.ts';
import type { ChartHeaderControls } from '../chart/ChartPanel.tsx';
import { PANEL_SIZES } from '../workspace.ts';
import type { PanelSize } from '../workspace.ts';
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

export function PanelHeader({ title, move, onDelete, headerActions, settingsAction, menuActions, chartSettings, size, onSize, sidebarSize, onPopup, onDock, chartTools, color, onColor, dataSource }: {
  menuActions?: readonly PanelSetting[];
  chartSettings?: readonly PanelSetting[];
  title: string;
  onPopup?: (mode: PanelPopupMode, anchor: HTMLElement) => boolean;
  onDock?: () => void;
  move?: PanelMove;
  onDelete?: () => void;
  headerActions?: ReactNode;
  dataSource?: ReactNode;
  chartTools?: ChartHeaderControls;
  color?: WatchFlag;
  onColor?: (color: WatchFlag) => void;
  settingsAction?: ReactNode;
  size: PanelSize;
  onSize?: (size: PanelSize) => void;
  sidebarSize?: { size: PanelSize; setSize: (size: PanelSize) => void };
}) {
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const anchor = menu?.anchor;
  const [popupAnchor, setPopupAnchor] = useState<HTMLButtonElement | null>(null);
  const [sizeAnchor, setSizeAnchor] = useState<HTMLButtonElement | null>(null);
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLButtonElement | null>(null);
  const [colorAnchor, setColorAnchor] = useState<HTMLButtonElement | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const chooseChart = (chartSettings?.length ?? 0) > 1;

  function sizeOptions(current: PanelSize, setSize: (size: PanelSize) => void) {
    return PANEL_SIZES.map(next => <button key={next} type="button" role="menuitemradio" tabIndex={-1}
      aria-checked={current === next} onClick={() => {
        setSize(next);
        setSizeAnchor(null);
        sizeAnchor?.focus({ preventScroll: true });
      }}>{sidebarSize && next === 'normal' ? 'Medium' : sizeLabels[next]}</button>);
  }

  const more = <MoreActionsButton label={`Options for ${title}`} expanded={!!anchor}
    onClick={event => {
      setPopupBlocked(false);
      setMenu(menu && !menu.point ? null : { anchor: event.currentTarget });
    }} />;

  return <>
    <header className="grid-panel-header" onContextMenu={chartTools ? event => {
      const button = event.currentTarget.querySelector<HTMLButtonElement>('.dashboard-more');
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      setPopupBlocked(false);
      setMenu({ anchor: button, point: { x: event.clientX, y: event.clientY } });
    } : undefined} onPointerDown={event => {
      const ViewElement = event.currentTarget.ownerDocument.defaultView?.Element ?? Element;
      if (event.target instanceof ViewElement && !event.target.closest('h2, .dashboard-more, .panel-dock, .panel-header-actions, .panel-link-color, .chart-head-button, .chart-static-tools')) move?.onPointerDown(event);
    }}>
      {chartTools?.shortcuts ?? <h2><span>{title}</span></h2>}
      {dataSource}
      {chartTools?.timeControls}
      {move && <button type="button" className="grid-panel-move" aria-label={`Move ${title}`}
        aria-disabled={move['aria-disabled']} onKeyDown={move.onKeyDown} />}
      {onDock && !chartTools && <button type="button" className="panel-dock" aria-label={'Return ' + title + ' to dashboard'}
        title="Return to dashboard" onClick={onDock}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M9 3H3v12h12V9m0-6L8 10m0-4v4h4" /></svg>
      </button>}
      {headerActions && <div className="panel-header-actions">{headerActions}</div>}
      {color && onColor ? <div className="grid-panel-header-tools">
        {more}
        <button type="button" className="panel-link-color" data-flag={color}
          aria-haspopup="menu" aria-expanded={colorAnchor !== null} aria-label={`Link color: ${WATCH_FLAGS[color].label}`}
          title={`Link color: ${WATCH_FLAGS[color].label}`} onClick={event => setColorAnchor(colorAnchor ? null : event.currentTarget)}>
          <FlagIcon />
        </button>
      </div> : more}
    </header>
    {anchor && <ActionMenu anchor={anchor} point={menu?.point} alignEnd label={`Actions for ${title}`} onClose={() => setMenu(null)}>
      {menuActions?.map(item => <button key={item.id} type="button" role="menuitem" tabIndex={-1}
        onClick={() => { setMenu(null); item.open(anchor); }}>{item.label}</button>)}
      {chartTools && chartTools.actions.length > 0 && <>
        {chartTools.actions.map(action => <div key={action.key} className="chart-action-row">
          <button type="button" role="menuitem" tabIndex={-1} className="chart-action-open" onClick={() => {
            setMenu(null);
            action.open(anchor);
          }}><span className="chart-menu-icon" aria-hidden="true">{action.icon}</span>{action.label}</button>
          <button type="button" className="pin-button chart-action-pin" aria-pressed={action.pinned}
            aria-label={`${action.pinned ? 'Unpin' : 'Pin'} ${action.label}`}
            title={action.pinned ? 'Remove from toolbar' : 'Pin to toolbar'}
            onClick={() => action.togglePin()}><PinIcon /></button>
        </div>)}
        <div className="action-menu-separator" role="separator" />
      </>}
      {onPopup && <button type="button" role="menuitem" tabIndex={-1} aria-haspopup="menu" onClick={() => { setPopupAnchor(anchor); setMenu(null); }}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M9 3h6v6m0-6-7 7m5 1v4H3V5h4" /></svg>
        Pop up
      </button>}
      {(chartTools || settingsAction || !!chartSettings?.length) && <button type="button" role="menuitem" tabIndex={-1}
        aria-haspopup={chooseChart ? 'menu' : undefined} onClick={() => {
          setMenu(null);
          if (chartTools) chartTools.open('settings', anchor);
          else if (chartSettings?.length === 1) chartSettings[0].open(anchor);
          else setSettingsAnchor(anchor);
        }}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M3 9h12M3 13h12M6 3v4m6 0v4m-5 0v4" /></svg>
        Settings
        {chooseChart && <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" style={{ marginLeft: 'auto' }}>
          <path d="m6 4 4 4-4 4" /></svg>}
      </button>}
      {chartTools && onDock && <button type="button" role="menuitem" tabIndex={-1}
        onClick={() => { setMenu(null); onDock(); }}>Return to dashboard</button>}
      {onSize && <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setSizeAnchor(anchor); setMenu(null); }}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 8V3h5m2 0h5v5m0 2v5h-5m-2 0H3v-5M3 3l4 4m8 8-4-4" /></svg>
        Size
      </button>}
      {onDelete && <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={onDelete}>
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4" /></svg>
        Delete
      </button>}
    </ActionMenu>}
    {onPopup && popupAnchor && <ActionMenu anchor={popupAnchor} alignEnd label={`Pop up ${title}`} onClose={() => setPopupAnchor(null)}>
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
    {settingsAnchor && !!chartSettings?.length && <ActionMenu anchor={settingsAnchor} alignEnd dismissOnAnchor
      label={`Choose chart for ${title}`} onClose={() => setSettingsAnchor(null)}>
      {chartSettings.map(item => <button key={item.id} type="button" role="menuitem" tabIndex={-1}
        onClick={() => { setSettingsAnchor(null); item.open(settingsAnchor); }}>
        <WatchActionIcon kind="charts" /><span style={{ overflowWrap: 'anywhere' }}>{item.label}</span>
      </button>)}
    </ActionMenu>}
    {settingsAnchor && sidebarSize && <ActionMenu anchor={settingsAnchor} alignEnd label={title + ' settings'} onClose={() => setSettingsAnchor(null)}>{settingsAction}</ActionMenu>}
    {settingsAnchor && !sidebarSize && settingsAction && <PanelSettings onClose={() => {
      setSettingsAnchor(null);
      settingsAnchor.focus({ preventScroll: true });
    }}>{settingsAction}</PanelSettings>}
    {colorAnchor && color && onColor && <ActionMenu anchor={colorAnchor} alignEnd label={`Link color for ${title}`} onClose={() => setColorAnchor(null)}>
      <div className="panel-color-palette">
        <FlagPalette value={color} onSelect={flag => { onColor(flag); setColorAnchor(null); }} />
      </div>
    </ActionMenu>}
    {popupBlocked && <p className="panel-popup-warning" role="alert">Pop-up blocked by the browser.</p>}
  </>;
}

function PanelSettings({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    if (typeof element.showModal === 'function') element.showModal();
    else element.open = true;
  }, []);

  return <dialog ref={dialog} className="panel-settings" aria-label="Settings"
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="panel-settings-content">
      <header>
        <h2>Settings</h2>
        <button type="button" className="market-compact-button" aria-label="Close settings" onClick={onClose}>×</button>
      </header>
      {children}
    </div>
  </dialog>;
}
