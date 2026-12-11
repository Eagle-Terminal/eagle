import { ActionMenu } from '../ActionMenu.tsx';
import { TOOLS } from './engine/index.ts';
import type { Chart } from './engine/index.ts';

export function DrawingList({ chart, anchor, close, edit }: {
  chart: Chart; anchor: HTMLElement; close: () => void; edit: (id: string) => void;
}) {
  const controller = chart.drawings;
  const drawings = controller.drawings();
  const removable = controller.lockAll ? [] : drawings.filter(drawing => !drawing.locked).map(drawing => drawing.id);
  return <ActionMenu anchor={anchor} label="Drawings on this chart" dialog alignEnd maxHeight={460} onClose={close}>
    <div className="chart-menu-body">
      <h3>Drawings on this chart</h3>
      {!drawings.length && <p className="chart-menu-empty">No drawings for this symbol.</p>}
      {drawings.map(drawing => {
        const name = drawing.text.trim() || TOOLS[drawing.type].name;
        const toggle = (field: 'hidden' | 'locked') => controller.update([drawing.id], item => { item[field] = !item[field]; });
        return <div key={drawing.id} className="chart-drawing-row">
          <label className="chart-drawing-name" title={name}>
            <input type="checkbox" aria-label={'Select ' + name} checked={drawing.selected} onChange={event => {
              const selected = controller.selected().map(item => item.id);
              controller.selectIds(event.target.checked ? [...selected, drawing.id] : selected.filter(id => id !== drawing.id));
            }} />
            {name}
          </label>
          <div className="chart-drawing-actions">
            <button type="button" aria-label={'Edit ' + name} disabled={drawing.locked || controller.lockAll} onClick={() => edit(drawing.id)}>Edit</button>
            <button type="button" aria-label={(drawing.hidden ? 'Show ' : 'Hide ') + name} onClick={() => toggle('hidden')}>{drawing.hidden ? 'Show' : 'Hide'}</button>
            <button type="button" aria-label={(drawing.locked ? 'Unlock ' : 'Lock ') + name} onClick={() => toggle('locked')}>{drawing.locked ? 'Unlock' : 'Lock'}</button>
            <button type="button" className="menu-delete" aria-label={'Remove ' + name} disabled={drawing.locked || controller.lockAll}
              onClick={() => controller.remove([drawing.id])}>Remove</button>
          </div>
        </div>;
      })}
      <div className="chart-drawing-actions chart-drawing-footer">
        <button type="button" disabled={!controller.canUndo} onClick={() => controller.undo()}>Undo</button>
        <button type="button" disabled={!controller.canRedo} onClick={() => controller.redo()}>Redo</button>
        <button type="button" className="menu-delete" disabled={!removable.length}
          onClick={() => controller.remove(removable)}>Clear all ({removable.length})</button>
        <button type="button" onClick={close}>Close</button>
      </div>
    </div>
  </ActionMenu>;
}
