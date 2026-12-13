import { useEffect, useRef, useState } from 'react';
import { ActionMenu, MoreActionsButton } from '../ActionMenu.tsx';
import { DeleteForm } from '../WorkspaceForms.tsx';
import type { ApplyAction } from '../useWorkspace.ts';
import { AssetAlertForm } from './AssetAlertForm.tsx';
import type { MarketData } from './marketData.ts';
import { assetAlertIsExpired } from './assetAlerts.ts';
import type { AssetAlert, AssetAlertTrigger } from './assetAlerts.ts';

const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const label = (direction: AssetAlert['direction'], target: number) => (direction === 'above' ? 'Rise above ' : 'Fall below ') + amount.format(target);
type AlertMenu = { anchor: HTMLButtonElement; id: string; mode: 'actions' | 'edit' | 'delete' };

function AlertSymbol({ ticker, select }: { ticker: string; select?: (ticker: string) => void }) {
  return select
    ? <button type="button" className="asset-alerts-symbol" onClick={() => select(ticker)}>{ticker}</button>
    : <strong className="asset-alerts-symbol">{ticker}</strong>;
}

const NO_ASSET_ALERTS: AssetAlert[] = [];
const NO_ALERT_TRIGGERS: AssetAlertTrigger[] = [];

export function AlertsPanel({ alerts = NO_ASSET_ALERTS, history = NO_ALERT_TRIGGERS, data, selected, selectSymbol, apply }: {
  alerts?: AssetAlert[]; history?: AssetAlertTrigger[]; data: MarketData;
  selected: string | null; selectSymbol?: (ticker: string) => void; apply: ApplyAction;
}) {
  const [tab, setTab] = useState<'active' | 'triggered'>('active');
  const [add, setAdd] = useState<HTMLButtonElement>();
  const [menu, setMenu] = useState<AlertMenu>();
  const now = Date.now();
  const visible = alerts.filter(alert => !alert.completed).slice().reverse();
  const active = visible.filter(alert => alert.enabled !== false && !assetAlertIsExpired(alert, now)).length;
  const item = menu && visible.find(alert => alert.id === menu.id);

  return <section className="asset-alerts-panel" aria-label="Alerts">
    <div className="asset-alerts-toolbar" role="group" aria-label="Alert views">
      <button type="button" className="market-compact-button" aria-pressed={tab === 'active'} onClick={() => setTab('active')}>Active <span>{active}</span></button>
      <button type="button" className="market-compact-button" aria-pressed={tab === 'triggered'} onClick={() => setTab('triggered')}>Triggered <span>{history.length}</span></button>
      <button type="button" className="market-compact-button market-plus" aria-label="Create alert"
        aria-haspopup="dialog" aria-expanded={!!add} onClick={event => setAdd(add ? undefined : event.currentTarget)}>+</button>
    </div>
    <div className="asset-alerts-list" key={tab}>
      {tab === 'active' ? (visible.length ? visible.map(alert => {
        const expired = assetAlertIsExpired(alert, now);
        const following = !expired && alert.enabled !== false;
        return <div key={alert.id} className="asset-alerts-row" data-enabled={following}>
          <div className="asset-alerts-content">
            <AlertSymbol ticker={alert.symbol} select={selectSymbol} />
            <span title={label(alert.direction, alert.price)}>{label(alert.direction, alert.price)}</span>
            {alert.note && <small title={alert.note}>{alert.note}</small>}
          </div>
          <button type="button" className="asset-alert-switch" role="switch" aria-label={`Enable ${alert.symbol} alert`}
            aria-checked={following} title={expired ? 'Expired' : following ? 'Pause alert' : 'Resume alert'} disabled={expired}
            onClick={() => void apply({ type: 'set-asset-alert-enabled', id: alert.id, enabled: !following })}><span /></button>
          <MoreActionsButton label={'Options for ' + alert.symbol + ' alert'} expanded={menu?.id === alert.id}
            onClick={event => setMenu(menu?.id === alert.id ? undefined : { anchor: event.currentTarget, id: alert.id, mode: 'actions' })} />
        </div>;
      }) : <p className="empty-list">No active alerts.</p>) : (history.length ? [...history].reverse().map(trigger =>
        <div key={trigger.id} className="asset-alerts-row asset-triggered-row">
          <div className="asset-alerts-content">
            <AlertSymbol ticker={trigger.symbol} select={selectSymbol} />
            <span title={label(trigger.direction, trigger.target)}>{label(trigger.direction, trigger.target)}</span>
            <small>{date.format(trigger.at)} · {amount.format(trigger.price)}</small>
            {trigger.note && <small title={trigger.note}>{trigger.note}</small>}
          </div>
        </div>) : <p className="empty-list">No triggered alerts.</p>)}
    </div>
    <footer><span>Active {active}</span><span>Triggered {history.length}</span></footer>
    {add && <ActionMenu anchor={add} alignEnd dialog label="Create Alert" onClose={() => setAdd(undefined)}>
      <AssetAlertForm data={data} symbol={selected ?? undefined} apply={apply} onClose={() => { setTab('active'); setAdd(undefined); }} />
    </ActionMenu>}
    {menu && item && <ActionMenu key={menu.mode} anchor={menu.anchor} alignEnd dialog={menu.mode !== 'actions'}
      label={menu.mode === 'edit' ? 'Edit Alert' : menu.mode === 'delete' ? 'Delete alert' : 'Alert options'} onClose={() => setMenu(undefined)}>
      {menu.mode === 'actions' && <>
        <button type="button" role="menuitem" onClick={() => setMenu({ ...menu, mode: 'edit' })}>Edit</button>
        <button type="button" role="menuitem" className="menu-delete" onClick={() => setMenu({ ...menu, mode: 'delete' })}>Delete</button>
      </>}
      {menu.mode === 'edit' && <AssetAlertForm data={data} alert={item} apply={apply} onClose={() => setMenu(undefined)} />}
      {menu.mode === 'delete' && <DeleteForm label="Delete alert" confirmLabel="Delete" onCancel={() => setMenu(undefined)} onConfirm={async () => {
        if (await apply({ type: 'delete-asset-alert', id: item.id })) setMenu(undefined);
      }}><p>Delete the alert for {item.symbol}?</p></DeleteForm>}
    </ActionMenu>}
  </section>;
}

export function AssetAlertNotice({ history = NO_ALERT_TRIGGERS }: { history?: AssetAlertTrigger[] }) {
  const previous = useRef(history);
  const [trigger, setTrigger] = useState<AssetAlertTrigger>();
  useEffect(() => {
    const known = new Set(previous.current.map(item => item.id));
    const latest = history.filter(item => item.popUp && !known.has(item.id)).at(-1);
    if (latest) setTrigger(latest);
    previous.current = history;
  }, [history]);
  if (!trigger) return null;
  return <aside className="asset-alert-notice" role="status">
    <div><strong>{trigger.symbol} · {amount.format(trigger.price)}</strong><span>{label(trigger.direction, trigger.target)}</span>
      {trigger.note && <span>{trigger.note}</span>}
    </div>
    <button type="button" className="close-button" aria-label="Dismiss alert" onClick={() => setTrigger(undefined)}>×</button>
  </aside>;
}
