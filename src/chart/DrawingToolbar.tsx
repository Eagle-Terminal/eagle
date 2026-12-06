import { useRef, useState } from 'react';
import type { FormEvent, PointerEvent } from 'react';
import { ActionMenu, MoreActionsButton, SettingsIcon } from '../ActionMenu.tsx';
import type { DrawingTemplate } from './drawingStorage.ts';
import type { Drawing, ToolId } from './engine/index.ts';

const textControls = { text: true };
const stroke = { width: true, style: true };
const labeledStroke = { ...stroke, ...textControls };
const extendedStroke = { ...labeledStroke, extend: true };
type Controls = { text?: boolean; width?: boolean; style?: boolean; extend?: boolean };
const capabilities: Record<ToolId, Controls> = {
  trendline: extendedStroke, extendedLine: extendedStroke, ray: extendedStroke, infoLine: extendedStroke, arrow: extendedStroke,
  horizontalLine: labeledStroke, horizontalRay: labeledStroke, verticalLine: labeledStroke, crossLine: stroke,
  parallelChannel: { width: true }, flatTopBottom: stroke, fibChannel: { width: true }, fibRetracement: { width: true },
  rectangle: { ...stroke, extend: true }, text: textControls, measure: {}, priceRange: stroke, dateRange: stroke,
};
const fillTools = new Set<ToolId>(['rectangle', 'flatTopBottom', 'parallelChannel', 'priceRange', 'dateRange']);
const fibonacci = (type: ToolId) => type === 'fibRetracement' || type === 'fibChannel';

type Props = {
  drawings: Drawing[];
  lockAll: boolean;
  update: (patch: (drawing: Drawing) => void, remember?: boolean) => void;
  settings: () => void;
  lock: () => void;
  hide: () => void;
  duplicate: () => void;
  reorder: (direction: 'front' | 'back') => void;
  remove: () => void;
  templates: DrawingTemplate[];
  saveTemplate: (name: string) => void;
  applyTemplate: (template: DrawingTemplate) => void;
  reset: () => void;
};

function Color({ label, value, disabled, change }: {
  label: string; value: string; disabled: boolean; change: (value: string) => void;
}) {
  return <label className="drawing-toolbar-color" title={label}>
    {label === 'Text color' && <span aria-hidden="true">A</span>}
    <input type="color" aria-label={label} value={value.slice(0, 7)} disabled={disabled}
      onChange={event => change(event.currentTarget.value + value.slice(7))} />
  </label>;
}

function setDrawingColor(drawing: Drawing, value: string) {
  const { type, style } = drawing;
  style.lineColor = value;
  if (fibonacci(type) || type === 'parallelChannel') style.levels = style.levels.map(level => ({ ...level, color: value }));
  if (fillTools.has(type)) style.fillColor = value.slice(0, 7) + (style.fillColor.slice(7) || '1a');
}

export function DrawingToolbar({ drawings, lockAll, update, settings, lock, hide, duplicate, reorder, remove,
  templates, saveTemplate, applyTemplate, reset }: Props) {
  const [position, setPosition] = useState({ x: 50, y: 0 });
  const drag = useRef<{ pointer: number; x: number; y: number; fromX: number; fromY: number } | null>(null);
  const [menu, setMenu] = useState<{ kind: 'more' | 'templates'; anchor: HTMLButtonElement }>();
  const [name, setName] = useState('');
  const toolbar = useRef<HTMLDivElement>(null);
  const [drawing] = drawings;
  if (!drawing) return null;

  const multi = drawings.length > 1;
  const disabled = lockAll || drawings.every(item => item.locked);
  const caps: Controls = multi ? textControls : capabilities[drawing.type];
  const { style } = drawing;
  const widthField = fibonacci(drawing.type) ? 'levelLineWidth' : 'lineWidth';
  const toggleMenu = (kind: 'more' | 'templates', anchor: HTMLButtonElement) => {
    setName('');
    setMenu(menu?.kind === kind ? undefined : { kind, anchor });
  };
  const act = (action: () => void) => {
    setMenu(undefined);
    action();
  };
  function move(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    const bar = toolbar.current;
    const bounds = bar?.parentElement?.getBoundingClientRect();
    if (!start || event.pointerId !== start.pointer || !bar || !bounds) return;
    const rect = bar.getBoundingClientRect();
    const clamp = (value: number) => Math.min(100, Math.max(0, value));
    setPosition({
      x: clamp(start.fromX + (event.clientX - start.x) * 100 / Math.max(1, bounds.width - rect.width)),
      y: clamp(start.fromY + (event.clientY - start.y) * 100 / Math.max(1, bounds.height - rect.height)),
    });
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (value) act(() => saveTemplate(value));
  }
  return <div className="drawing-toolbar-area">
    <div ref={toolbar} className="drawing-toolbar" role="toolbar" aria-label="Drawing toolbar"
      style={{ left: position.x + '%', top: position.y + '%', transform: `translate(-${position.x}%, -${position.y}%)` }}>
      <button type="button" className="drawing-toolbar-grip" aria-label="Drag to reposition drawing toolbar"
        title="Drag to reposition drawing toolbar" onPointerDown={event => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, fromX: position.x, fromY: position.y };
        }} onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <svg viewBox="0 0 12 16" width="12" height="16" aria-hidden="true">
          {[4, 8, 12].map(y => <g key={y}><circle cx="4" cy={y} r="1" /><circle cx="8" cy={y} r="1" /></g>)}
        </svg>
      </button>
      {multi && <span className="drawing-toolbar-count">{drawings.length} selected</span>}
      {(multi || drawing.type !== 'measure') && <Color label="Drawing color" value={style.lineColor} disabled={disabled}
        change={color => update(item => setDrawingColor(item, color), true)} />}
      {caps.text && <>
        <Color label="Text color" value={style.textColor} disabled={disabled}
          change={color => update(item => { item.style.textColor = color; }, true)} />
        <select aria-label="Font size" title="Font size" value={style.fontSize} disabled={disabled}
          onChange={event => { const value = Number(event.currentTarget.value); update(item => { item.style.fontSize = value; }, true); }}>
          {[...new Set([10, 12, 14, 16, 20, 24, style.fontSize])].sort((a, b) => a - b).map(size => <option key={size} value={size}>{size}px</option>)}
        </select>
      </>}
      {caps.width && <select aria-label="Line width" title="Line width" value={style[widthField]} disabled={disabled}
        onChange={event => { const value = Number(event.currentTarget.value); update(item => { item.style[widthField] = value; }, true); }}>
        {[...new Set([1, 1.5, 2, 3, 4, 5, style[widthField]])].sort((a, b) => a - b).map(width => <option key={width} value={width}>{width}px</option>)}
      </select>}
      {caps.style && <select aria-label="Line style" title="Line style" value={style.lineStyle} disabled={disabled}
        onChange={event => { const value = event.currentTarget.value as Drawing['style']['lineStyle']; update(item => { item.style.lineStyle = value; }, true); }}>
        <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
      </select>}
      {caps.extend && (['extendLeft', 'extendRight'] as const).map((field, index) => {
        const label = index ? 'Extend right' : 'Extend left';
        return <button key={field} type="button" aria-label={label} title={label} disabled={disabled}
          aria-pressed={style[field]} onClick={() => update(item => { item.style[field] = !item.style[field]; })}>{index ? '→' : '←'}</button>;
      })}
      {!multi && <>
        <button type="button" aria-label="Settings" title="Drawing settings" disabled={disabled} onClick={settings}><SettingsIcon /></button>
        <button type="button" aria-label="Templates" title="Drawing templates" aria-haspopup="dialog"
          aria-expanded={menu?.kind === 'templates'} onClick={event => toggleMenu('templates', event.currentTarget)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 3.5h11v9h-11zM2.5 6.5h11m-7 0v6" /></svg>
        </button>
        <button type="button" aria-label={drawing.locked ? 'Unlock drawing' : 'Lock drawing'} title={drawing.locked ? 'Unlock drawing' : 'Lock drawing'}
          aria-pressed={drawing.locked} disabled={lockAll} onClick={lock}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d={drawing.locked ? 'M5 7V5a3 3 0 0 1 6 0v2' : 'M5 7V5a3 3 0 0 1 5.5-1.6'} /><rect x="3.5" y="7" width="9" height="6.5" rx="1" />
          </svg>
        </button>
        <MoreActionsButton label="Drawing actions" expanded={menu?.kind === 'more'} onClick={event => toggleMenu('more', event.currentTarget)} />
      </>}
      <button type="button" aria-label="Delete drawing" title="Delete drawing" disabled={disabled} className="menu-delete" onClick={remove}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V2.8h4v1.7M4 4.5l.8 9h6.4l.8-9M7 6.8v4.4m2-4.4v4.4" /></svg>
      </button>
    </div>
    {menu?.kind === 'more' && <ActionMenu anchor={menu.anchor} label="Drawing actions" onClose={() => setMenu(undefined)}>
      <button type="button" role="menuitem" disabled={disabled} onClick={() => act(duplicate)}>Duplicate</button>
      <button type="button" role="menuitem" onClick={() => act(hide)}>Hide</button>
      <button type="button" role="menuitem" disabled={disabled} onClick={() => act(() => reorder('front'))}>Bring to front</button>
      <button type="button" role="menuitem" disabled={disabled} onClick={() => act(() => reorder('back'))}>Send to back</button>
    </ActionMenu>}
    {menu?.kind === 'templates' && <ActionMenu anchor={menu.anchor} label="Drawing templates" dialog onClose={() => setMenu(undefined)}>
      <div className="chart-menu-body">
        <h3>Drawing templates</h3>
        {templates.map(template => <button key={template.name} type="button" disabled={disabled}
          onClick={() => act(() => applyTemplate(template))}>{template.name}</button>)}
        <form className="chart-template-create" onSubmit={save}>
          <input aria-label="Drawing template name" value={name} onChange={event => setName(event.currentTarget.value)} maxLength={70} />
          <button type="submit" disabled={!name.trim()}>Save as template</button>
        </form>
        <button type="button" disabled={disabled} onClick={() => act(reset)}>Reset to default</button>
      </div>
    </ActionMenu>}
  </div>;
}
