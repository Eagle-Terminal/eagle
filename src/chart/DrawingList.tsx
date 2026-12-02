import { ActionMenu } from '../ActionMenu.tsx';
import { TOOLS } from './engine/index.ts';
import type { Chart } from './engine/index.ts';

export function DrawingList({ chart, anchor, close, edit }: {
  chart: Chart; anchor: HTMLElement; close: () => void; edit: (id: string) => void;
}) {
  const controller = chart.drawings;
  const drawings = controller.drawings();
  return <ActionMenu anchor={anchor} label="Drawings on this chart" dialog alignEnd maxHeight={460} onClose={close}>
    <div className="chart-menu-body">
      <h3>Drawings on this chart</h3>
      {!drawings.length && <p className="chart-menu-empty">No drawings for this symbol.</p>}
      {drawings.map(drawing => {
        const name = drawing.text.trim() || TOOLS[drawing.type].name;
        const toggle = (field: 'hidden' | 'locked') => controller.update([drawing.id], item => { item[field] = !item[field]; });
        return <div key={drawing.id} className="chart-drawing-row">
          <button type="button" className="chart-drawing-name" title={name} aria-pressed={drawing.selected}
            onClick={() => controller.selectIds(drawing.selected ? [] : [drawing.id])}>{name}</button>
          <div className="chart-drawing-actions">
            <button type="button" aria-label={'Edit ' + name} disabled={drawing.locked || controller.lockAll} onClick={() => edit(drawing.id)}>Edit</button>
            <button type="button" aria-label={(drawing.hidden ? 'Show ' : 'Hide ') + name} onClick={() => toggle('hidden')}>{drawing.hidden ? 'Show' : 'Hide'}</button>
            <button type="button" aria-label={(drawing.locked ? 'Unlock ' : 'Lock ') + name} onClick={() => toggle('locked')}>{drawing.locked ? 'Unlock' : 'Lock'}</button>
            <button type="button" className="menu-delete" aria-label={'Remove ' + name} disabled={drawing.locked || controller.lockAll}
              onClick={() => controller.remove([drawing.id])}>Remove</button>
          </div>
        </div>;
      })}
    </div>
  </ActionMenu>;
}
