import { useState } from 'react';
import type { DashboardPanel, WingSide } from '../workspace.ts';
import type { CatalogApp } from './catalog.ts';
import { WingIcon } from './WingRail.tsx';

const sideNames: Record<WingSide, string> = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' };

/* Os apps mais usados em asa ficam no topo da lista: a asa é estreita, e são eles
   que a pessoa costuma querer ao lado do gráfico sem gastar espaço da página. */
const FIRST = ['notes', 'watchlist', 'fundamentals', 'alerts', 'reports'];

/* Uma lista só, sem escolher lado: a asa nasce na esquerda e a pessoa arrasta para a
   borda que quiser. A lista mostra onde cada uma está parada agora. */
export function WingSettings({ wings, apps, onAdd, onRemove }: {
  wings: readonly DashboardPanel[];
  apps: readonly CatalogApp[];
  onAdd: (kind: string) => void;
  onRemove: (panelId: string) => void;
}) {
  const [choice, setChoice] = useState('');
  const options = [...apps.filter(app => app.kind !== 'separator')]
    .sort((a, b) => {
      const rank = (kind: string) => { const index = FIRST.indexOf(kind); return index < 0 ? FIRST.length : index; };
      return rank(a.kind) - rank(b.kind) || a.name.localeCompare(b.name);
    });
  const appName = (kind: string) => apps.find(app => app.kind === kind)?.name ?? kind;
  const selected = choice || options[0]?.kind || '';

  return <div className="wing-settings">
    <p className="wing-settings-intro">Wings sit on the edge of this chart. Press one to open a small panel over the
      chart, press it again to close. Drag a wing to any edge, as many as you like.</p>
    {wings.length === 0 && <p className="wing-settings-empty">No wings on this chart yet.</p>}
    {wings.length > 0 && <ul className="wing-settings-list">
      {wings.map(panel => <li key={panel.id} className="wing-settings-row">
        <span className="wing-settings-name"><WingIcon />{appName(panel.kind)}</span>
        <span className="wing-settings-where">{sideNames[panel.wing!.side]}</span>
        <button type="button" className="settings-button" onClick={() => onRemove(panel.id)}>Remove</button>
      </li>)}
    </ul>}
    <div className="wing-settings-add">
      <label>Add<select value={selected} onChange={event => setChoice(event.target.value)}>
        {options.map(app => <option key={app.kind} value={app.kind}>{app.name}</option>)}
      </select></label>
      <button type="button" className="settings-button" disabled={!selected}
        onClick={() => onAdd(selected)}>Add wing</button>
    </div>
  </div>;
}
