import { useState } from 'react';
import { MAX_WINGS_PER_SIDE, WING_SIDES } from '../workspace.ts';
import type { DashboardPanel, WingSide } from '../workspace.ts';
import type { CatalogApp } from './catalog.ts';
import { WingIcon } from './WingRail.tsx';

const sideNames: Record<WingSide, string> = { left: 'Left', right: 'Right' };

/* Os apps mais usados em asa ficam no topo da lista: a asa é estreita, e são eles
   que a pessoa costuma querer ao lado do gráfico sem gastar espaço da página. */
const FIRST = ['notes', 'watchlist', 'fundamentals', 'alerts', 'reports'];

export function WingSettings({ wings, apps, onAdd, onRemove }: {
  wings: readonly DashboardPanel[];
  apps: readonly CatalogApp[];
  onAdd: (side: WingSide, kind: string) => void;
  onRemove: (panelId: string) => void;
}) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  const options = [...apps.filter(app => app.kind !== 'separator')]
    .sort((a, b) => {
      const rank = (kind: string) => { const index = FIRST.indexOf(kind); return index < 0 ? FIRST.length : index; };
      return rank(a.kind) - rank(b.kind) || a.name.localeCompare(b.name);
    });
  const appName = (kind: string) => apps.find(app => app.kind === kind)?.name ?? kind;

  return <div className="wing-settings">
    <p className="wing-settings-intro">Wings sit on the edge of this chart. Press one to open a small panel over the
      chart, press it again to close. Up to {MAX_WINGS_PER_SIDE} on each side.</p>
    {WING_SIDES.map(side => {
      const mine = wings.filter(panel => panel.wing?.side === side);
      const full = mine.length >= MAX_WINGS_PER_SIDE;
      const selected = choice[side] ?? options[0]?.kind ?? '';
      return <fieldset key={side} className="wing-settings-side">
        <legend><WingIcon />{sideNames[side]}</legend>
        {mine.length === 0 && <p className="wing-settings-empty">No wings on this side.</p>}
        {mine.map(panel => <div key={panel.id} className="wing-settings-row">
          <span>{appName(panel.kind)}</span>
          <button type="button" className="settings-button" onClick={() => onRemove(panel.id)}>Remove</button>
        </div>)}
        <div className="wing-settings-add">
          <label>Add<select value={selected} disabled={full}
            onChange={event => setChoice(current => ({ ...current, [side]: event.target.value }))}>
            {options.map(app => <option key={app.kind} value={app.kind}>{app.name}</option>)}
          </select></label>
          <button type="button" className="settings-button" disabled={full || !selected}
            title={full ? `Both wings on the ${sideNames[side].toLowerCase()} are taken` : undefined}
            onClick={() => onAdd(side, selected)}>Add wing</button>
        </div>
      </fieldset>;
    })}
  </div>;
}
