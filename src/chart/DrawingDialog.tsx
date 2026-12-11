import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TIMEFRAMES } from './chartSettings.ts';
import { TOOLS } from './engine/index.ts';
import type { Drawing, DrawingOptions, DrawingStyle, HAlign, LabelPosition, Level, LineStyle, PrimitiveView, Stroke, ToolId, VAlign } from './engine/index.ts';

const ALL_TIMEFRAMES = TIMEFRAMES.map(({ id }) => id);
const FONT_SIZES = [10, 12, 14, 16, 20, 24];
type DialogTab = 'Style' | 'Text' | 'Coordinates' | 'Visibility';

function tabsOf(type: ToolId): DialogTab[] {
  if (type === 'text') return ['Text', 'Coordinates', 'Visibility'];
  if (type === 'crossLine' || type === 'fibRetracement' || type === 'measure') return ['Style', 'Coordinates', 'Visibility'];
  return ['Style', 'Text', 'Coordinates', 'Visibility'];
}

interface Props {
  drawing: Drawing
  update: (fn: (d: Drawing) => void) => void
  view: PrimitiveView
  applyDefaults: () => void
  saveDefaults: () => void
  loadDefaults: (() => void) | null
  clearDefaults: () => void
  onClose: () => void
}

const EXTENDS: [string, string][] = [
  ['none', "Don't extend"],
  ['left', 'Extend left'],
  ['right', 'Extend right'],
  ['both', 'Extend both'],
]
const POSITIONS: [LabelPosition, string][] = [
  ['topLeft', 'Top Left'],
  ['topCenter', 'Top Center'],
  ['topRight', 'Top Right'],
  ['bottomLeft', 'Bottom Left'],
  ['bottomCenter', 'Bottom Center'],
  ['bottomRight', 'Bottom Right'],
]

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="drawing-settings__row">
      <span className="drawing-settings__label">{label}</span>
      <span className="drawing-settings__ctl">{children}</span>
    </div>
  )
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="drawing-settings__row">
      <span className="drawing-settings__label">{label}</span>
      <button type="button" role="switch" aria-label={label} aria-checked={on} className={`drawing-settings__switch${on ? ' drawing-settings__switch--on' : ''}`} onClick={() => onChange(!on)}>
        {on ? 'On' : 'Off'}
      </button>
    </div>
  )
}

function Select<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <select className="drawing-settings__select" aria-label={label} value={String(value)} onChange={(e) => onChange((options.find(([v]) => String(v) === e.target.value)?.[0] ?? value))}>
      {options.map(([v, t]) => (
        <option key={String(v)} value={String(v)}>
          {t}
        </option>
      ))}
    </select>
  )
}

function ColorButton({ label, color, onColor, width, onWidth, lineStyle, onLineStyle }: {
  label: string; color: string; onColor: (value: string) => void;
  width?: number; onWidth?: (value: number) => void; lineStyle?: LineStyle; onLineStyle?: (value: LineStyle) => void;
}) {
  const alpha = color.length === 9 ? color.slice(7, 9) : '';
  return <span className="drawing-settings__ctl">
    <input type="color" aria-label={label} value={color.slice(0, 7)} onChange={event => onColor(event.target.value + alpha)} />
    {alpha && <DrawingNumber label={label + ' opacity (%)'} value={Math.round(parseInt(alpha, 16) / 255 * 100)} min={0} max={100}
      onChange={value => onColor(color.slice(0, 7) + Math.round(value / 100 * 255).toString(16).padStart(2, '0'))} />}
    {width !== undefined && onWidth && <DrawingNumber label={label + ' width'} value={width} min={1} max={8} onChange={onWidth} />}
    {lineStyle && onLineStyle && <Select label={label + ' style'} value={lineStyle}
      options={ [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']] } onChange={onLineStyle} />}
  </span>;
}

function DrawingNumber({ label, value, min, max, step = 1, onChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange: (value: number) => void;
}) {
  return <input key={value} type="number" aria-label={label} className="drawing-settings__num" min={min} max={max} step={step} defaultValue={value}
    onBlur={event => {
      const next = event.currentTarget.valueAsNumber;
      if (Number.isFinite(next) && next >= (min ?? -Infinity) && next <= (max ?? Infinity) && next !== value) onChange(next);
      else event.currentTarget.value = String(value);
    }}
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />;
}

export function DrawingDialog({ drawing: d, update, view, applyDefaults, saveDefaults, loadDefaults, clearDefaults, onClose }: Props) {
  const tabs = tabsOf(d.type)
  const [tab, setTab] = useState<DialogTab>(tabs[0])
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (element && typeof element.showModal === 'function') element.showModal()
    else if (element) element.open = true
  }, [])
  const s = d.style
  const o = d.options
  const setS = <K extends keyof DrawingStyle>(k: K, v: DrawingStyle[K]) => update((x) => (x.style[k] = v))
  const setO = <K extends keyof DrawingOptions>(k: K, v: DrawingOptions[K]) => update((x) => (x.options[k] = v))
  const line = (label = 'Line') => (
    <Row label={label}>
      <ColorButton
        label={label + " color"}
        color={s.lineColor}
        onColor={(c) => setS('lineColor', c)}
        width={s.lineWidth}
        onWidth={(w) => setS('lineWidth', w)}
        lineStyle={s.lineStyle}
        onLineStyle={(st) => setS('lineStyle', st)}
      />
    </Row>
  )
  const extend = (
    <Row label="Extend">
      <Select
        label="Extend"
        value={s.extendLeft && s.extendRight ? 'both' : s.extendLeft ? 'left' : s.extendRight ? 'right' : 'none'}
        options={EXTENDS}
        onChange={(v) => update((x) => ((x.style.extendLeft = v === 'left' || v === 'both'), (x.style.extendRight = v === 'right' || v === 'both')))}
      />
    </Row>
  )
  const fill = (
    <>
      <Switch label="Background" on={s.fillEnabled} onChange={(v) => setS('fillEnabled', v)} />
      <Row label="Fill Color">
        <ColorButton label="Fill Color color" color={s.fillColor} onColor={(c) => setS('fillColor', c)} />
      </Row>
    </>
  )
  const stroke = (label: string, key: 'middleLine' | 'trendLine') => {
    const st: Stroke = s[key]
    const set = (patch: Partial<Stroke>) => update((x) => (x.style[key] = { ...x.style[key], ...patch }))
    return (
      <div className="drawing-settings__row">
        <span className="drawing-settings__label">{label}</span>
        <span className="drawing-settings__ctl">
          <input type="checkbox" aria-label={`${label} visible`} checked={st.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <ColorButton label={`${label} color`} color={st.color} onColor={(c) => set({ color: c })} width={st.width} onWidth={(w) => set({ width: w })} lineStyle={st.style} onLineStyle={(x) => set({ style: x })} />
        </span>
      </div>
    )
  }
  const levels = (title: string, withText: boolean) => (
    <div className="drawing-settings__levels">
      <div className="drawing-settings__section">{title}</div>
      {s.levels.map((l: Level, i) => {
        const set = (patch: Partial<Level>) => update((x) => (x.style.levels = x.style.levels.map((y, j) => (j === i ? { ...y, ...patch } : y))))
        return (
          <div className="drawing-settings__level" key={i}>
            <input type="checkbox" checked={l.enabled} aria-label={`${title} level ${l.value} enabled`} onChange={(e) => set({ enabled: e.target.checked })} />
            <DrawingNumber step={0.001} label={`${title} level ${i + 1} value`} value={l.value} onChange={value => set({ value })} />
            <ColorButton label={`${title} level ${i + 1} color`} color={l.color} onColor={(c) => set({ color: c })} />
            {withText && <input className="drawing-settings__text" aria-label={`${title} level text`} placeholder="Text" value={l.text ?? ''} onChange={(e) => set({ text: e.target.value })} />}
          </div>
        )
      })}
    </div>
  )
  const fibCommon = (
    <>
      <Row label="Level Lines">
        <Select label="Level line width" value={s.levelLineWidth} options={[1, 2, 3, 4].map((w) => [w, `${w}px`] as [number, string])} onChange={(w) => setS('levelLineWidth', w)} />
        <Select label="Level line style" value={s.levelLineStyle} options={[['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]} onChange={(v) => setS('levelLineStyle', v as LineStyle)} />
      </Row>
      <Switch label="Single Color" on={s.singleColor} onChange={(v) => setS('singleColor', v)} />
      <Row label="Line Color">
        <ColorButton label="Line Color color" color={s.lineColor} onColor={(c) => setS('lineColor', c)} />
      </Row>
    </>
  )
  const labelOpts = (coef: string) => (
    <>
      <Switch label={coef} on={o.showLevels} onChange={(v) => setO('showLevels', v)} />
      <Switch label="Prices" on={o.showPrices} onChange={(v) => setO('showPrices', v)} />
      <Switch label="Percents" on={o.showPercents} onChange={(v) => setO('showPercents', v)} />
      <Switch label="Text" on={o.showLevelText} onChange={(v) => setO('showLevelText', v)} />
      <Row label="Horizontal">
        <Select label="Horizontal" value={o.labelH} options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} onChange={(v) => setO('labelH', v as HAlign)} />
      </Row>
      <Row label="Vertical">
        <Select label="Vertical" value={o.labelV} options={[['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]} onChange={(v) => setO('labelV', v as VAlign)} />
      </Row>
      <Row label="Font Size">
        <DrawingNumber label="Font Size" value={s.fontSize} min={8} max={72} onChange={v => setS('fontSize', v)} />
      </Row>
    </>
  )

  const style = () => {
    switch (d.type) {
      case 'trendline':
      case 'extendedLine':
      case 'ray':
      case 'infoLine':
      case 'arrow':
        return (
          <>
            {line()}
            {extend}
            <Row label="Left End">
              <Select label="Left End" value={s.leftEnd} options={[['none', 'None'], ['arrow', 'Arrow']]} onChange={(v) => setS('leftEnd', v as 'none' | 'arrow')} />
            </Row>
            <Row label="Right End">
              <Select label="Right End" value={s.rightEnd} options={[['none', 'None'], ['arrow', 'Arrow']]} onChange={(v) => setS('rightEnd', v as 'none' | 'arrow')} />
            </Row>
            <Row label="Position">
              <Select label="Position" value={o.statsPosition} options={POSITIONS} onChange={(v) => setO('statsPosition', v)} />
            </Row>
            <div className="drawing-settings__section">Stats</div>
            <Switch label="Middle Point" on={o.showMiddlePoint} onChange={(v) => setO('showMiddlePoint', v)} />
            <Switch label="Price Labels" on={o.showPriceLabels} onChange={(v) => setO('showPriceLabels', v)} />
            <Switch label="Price Range" on={o.showPriceRange} onChange={(v) => setO('showPriceRange', v)} />
            <Switch label="Percent Change" on={o.showPercentPriceRange} onChange={(v) => setO('showPercentPriceRange', v)} />
            <Switch label="Bars" on={o.showBarsRange} onChange={(v) => setO('showBarsRange', v)} />
            <Switch label="Date/Time" on={o.showDateTimeRange} onChange={(v) => setO('showDateTimeRange', v)} />
            <Switch label="Distance" on={o.showDistance} onChange={(v) => setO('showDistance', v)} />
            <Switch label="Angle" on={o.showAngle} onChange={(v) => setO('showAngle', v)} />
            <Switch label="Always Show Stats" on={o.alwaysShowStats} onChange={(v) => setO('alwaysShowStats', v)} />
          </>
        )
      case 'horizontalLine':
      case 'horizontalRay':
        return (
          <>
            {line()}
            <Switch label="Price Label" on={o.showPriceLabel} onChange={(v) => setO('showPriceLabel', v)} />
          </>
        )
      case 'verticalLine':
        return (
          <>
            {line()}
            <Switch label="Time Label" on={o.showTimeLabel} onChange={(v) => setO('showTimeLabel', v)} />
          </>
        )
      case 'crossLine':
        return (
          <>
            {line()}
            <Switch label="Price Label" on={o.showPriceLabel} onChange={(v) => setO('showPriceLabel', v)} />
            <Switch label="Time Label" on={o.showTimeLabel} onChange={(v) => setO('showTimeLabel', v)} />
          </>
        )
      case 'parallelChannel':
        return (
          <>
            {levels('Channel Levels', false)}
            {extend}
            {fill}
          </>
        )
      case 'flatTopBottom':
        return (
          <>
            {line()}
            {extend}
            {fill}
          </>
        )
      case 'fibChannel':
        return (
          <>
            {levels('Channel Levels', true)}
            {fibCommon}
            {extend}
            {fill}
            <Row label="Fill Opacity">
              <DrawingNumber label="Fill Opacity" step={0.05} min={0} max={1} value={s.fillOpacity} onChange={v => setS('fillOpacity', v)} />
            </Row>
            {labelOpts('Coefficients')}
          </>
        )
      case 'fibRetracement':
        return (
          <>
            {stroke('Trend Line', 'trendLine')}
            {levels('Fibonacci Levels', true)}
            {fibCommon}
            {labelOpts('Levels')}
            <Switch label="Fill" on={s.fillEnabled} onChange={(v) => setS('fillEnabled', v)} />
            <Row label="Fill Opacity">
              <DrawingNumber label="Fill Opacity" step={0.05} min={0} max={1} value={s.fillOpacity} onChange={v => setS('fillOpacity', v)} />
            </Row>
            <Switch label="Extend Lines" on={o.extendLines} onChange={(v) => setO('extendLines', v)} />
            <Switch label="Extend Left" on={s.extendLeft} onChange={(v) => setS('extendLeft', v)} />
            <Switch label="Reverse" on={o.reverse} onChange={(v) => setO('reverse', v)} />
          </>
        )
      case 'rectangle':
        return (
          <>
            {line('Border')}
            <Switch label="Fill" on={s.fillEnabled} onChange={(v) => setS('fillEnabled', v)} />
            <Row label="Fill Color">
              <ColorButton label="Fill Color color" color={s.fillColor} onColor={(c) => setS('fillColor', c)} />
            </Row>
            {extend}
            {stroke('Middle Line', 'middleLine')}
          </>
        )
      case 'measure':
        return <Switch label="Trend Line" on={s.trendLine.enabled} onChange={(v) => update((x) => (x.style.trendLine = { ...x.style.trendLine, enabled: v }))} />
      case 'priceRange':
      case 'dateRange':
        return (
          <>
            {line()}
            {fill}
            {d.type === 'priceRange' && extend}
            <div className="drawing-settings__section">INFO</div>
            {d.type === 'priceRange' ? (
              <>
                <Switch label="Price range" on={o.showPriceRange} onChange={(v) => setO('showPriceRange', v)} />
                <Switch label="Percent change" on={o.showPercentPriceRange} onChange={(v) => setO('showPercentPriceRange', v)} />
                <Switch label="Change in pips" on={o.showPips} onChange={(v) => setO('showPips', v)} />
              </>
            ) : (
              <>
                <Switch label="Bars range" on={o.showBarsRange} onChange={(v) => setO('showBarsRange', v)} />
                <Switch label="Date/Time range" on={o.showDateTimeRange} onChange={(v) => setO('showDateTimeRange', v)} />
                <Switch label="Volume" on={o.showVolume} onChange={(v) => setO('showVolume', v)} />
              </>
            )}
            <Switch label="Middle arrow" on={o.middleArrow} onChange={(v) => setO('middleArrow', v)} />
            <Row label="Label position">
              <Select label="Label position" value={o.labelPosition} options={POSITIONS.filter(([p]) => p.endsWith('Center'))} onChange={(v) => setO('labelPosition', v)} />
            </Row>
            <Switch label="Label background" on={o.labelBackground} onChange={(v) => setO('labelBackground', v)} />
          </>
        )
      default:
        return null
    }
  }

  const fontRow = (
    <div className="drawing-settings__fontrow">
      <ColorButton label={d.type === 'text' ? 'Color' : 'Text Color'} color={s.textColor} onColor={(c) => setS('textColor', c)} />
      <Select label="Font Size" value={s.fontSize} options={FONT_SIZES.map((f) => [f, String(f)] as [number, string])} onChange={(f) => setS('fontSize', f)} />
      <button type="button" className={`drawing-settings__toggle${s.bold ? ' drawing-settings__toggle--on' : ''}`} aria-label="Bold" aria-pressed={s.bold} onClick={() => setS('bold', !s.bold)}>
        B
      </button>
      <button type="button" className={`drawing-settings__toggle${s.italic ? ' drawing-settings__toggle--on' : ''}`} aria-label="Italic" aria-pressed={s.italic} onClick={() => setS('italic', !s.italic)}>
        I
      </button>
      <button type="button" className={`drawing-settings__toggle${s.underline ? ' drawing-settings__toggle--on' : ''}`} aria-label="Underline" aria-pressed={s.underline} onClick={() => setS('underline', !s.underline)}>
        U
      </button>
    </div>
  )
  const textArea = <textarea className="drawing-settings__textarea" aria-label="Drawing text" value={d.text} onChange={(e) => update((x) => (x.text = e.target.value))}  />

  const textTab = () =>
    d.type === 'text' ? (
      <>
        {fontRow}
        <div className="drawing-settings__section">Text</div>
        {textArea}
        <Switch label="Background" on={s.backgroundEnabled} onChange={(v) => setS('backgroundEnabled', v)} />
        <Row label="Background Color">
          <ColorButton label="Background Color color" color={s.backgroundColor} onColor={(c) => setS('backgroundColor', c)} />
        </Row>
        <Switch label="Border" on={s.borderEnabled} onChange={(v) => setS('borderEnabled', v)} />
        <Row label="Border Color">
          <ColorButton label="Border Color color" color={s.borderColor} onColor={(c) => setS('borderColor', c)} />
        </Row>
        <Switch label="Text wrap" on={s.wrap} onChange={(v) => setS('wrap', v)} />
        <Row label="Text wrap width">
          <DrawingNumber label="Text wrap width" min={20} max={1600} value={s.wrapWidth} onChange={v => setS('wrapWidth', v)} />
        </Row>
      </>
    ) : (
      <>
        {fontRow}
        <Row label="Vertical">
          <Select label="Vertical" value={s.textAlignV} options={[['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]} onChange={(v) => setS('textAlignV', v as VAlign)} />
        </Row>
        <Row label="Horizontal">
          <Select label="Horizontal" value={s.textAlignH} options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} onChange={(v) => setS('textAlignH', v as HAlign)} />
        </Row>
        {textArea}
      </>
    )

  const coords = () => {
    const names = d.type === 'flatTopBottom' ? ['Angle Start', 'Angle End', 'Flat Level'] : d.anchors.map((_, i) => '#' + (i + 1))
    return d.anchors.map((p, i) => (
      <div className="drawing-settings__point" key={i}>
        <div className="drawing-settings__section">{names[i]} (price, bar)</div>
        <Row label="Price">
          <DrawingNumber label={`${names[i]} price`} step={0.01} value={Number(p.price.toFixed(view.digits))}
            onChange={price => update(drawing => { drawing.anchors[i].price = price; })} />
        </Row>
        <Row label="Bar#">
          <DrawingNumber label={`${names[i]} bar`} min={0} value={view.timeToIndex(p.time)}
            onChange={bar => update(drawing => { const time = view.indexToTime(Math.round(bar)); if (Number.isFinite(time) && time !== 0) drawing.anchors[i].time = time; })} />
        </Row>
      </div>
    ))
  }

  const visibility = () => {
    const on: string[] = o.visibleOn ?? ALL_TIMEFRAMES
    const set = (list: string[]) => setO('visibleOn', list.length === ALL_TIMEFRAMES.length ? null : list)
    return (
      <>
        <div className="drawing-settings__section">Visible on Timeframes</div>
        <label className="drawing-settings__check">
          <input type="checkbox" checked={o.visibleOn === null} onChange={(e) => set(e.target.checked ? ALL_TIMEFRAMES : [])} /> All Timeframes
        </label>
        <div className="drawing-settings__tfs">
          {ALL_TIMEFRAMES.map((tf) => (
            <label key={tf} className="drawing-settings__check">
              <input type="checkbox" checked={on.includes(tf)} onChange={(e) => set(e.target.checked ? [...on, tf] : on.filter((x) => x !== tf))} /> {tf}
            </label>
          ))}
        </div>
      </>
    )
  }

  return <dialog ref={dialog} className="panel-settings drawing-settings" aria-label="Drawing settings"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); onClose(); } }}>
    <h2>{TOOLS[d.type].name}</h2>
    <div className="chart-menu-tabs" role="tablist" aria-label="Drawing settings tabs">
      {tabs.map(name => <button key={name} type="button" role="tab" aria-selected={name === tab}
        onClick={() => setTab(name)}>{name}</button>)}
    </div>
    <div className="drawing-settings__body" role="tabpanel" aria-label={tab}>
      {tab === 'Style' && style()}
      {tab === 'Text' && textTab()}
      {tab === 'Coordinates' && coords()}
      {tab === 'Visibility' && visibility()}
    </div>
    <div className="drawing-settings__foot">
      <button type="button" onClick={applyDefaults}>Reset to factory</button>
      <button type="button" onClick={saveDefaults}>Save as default</button>
      <button type="button" disabled={!loadDefaults} onClick={loadDefaults ?? undefined}>Load saved default</button>
      <button type="button" disabled={!loadDefaults} onClick={clearDefaults}>Clear saved default</button>
      <button type="button" onClick={onClose}>Close</button>
    </div>
  </dialog>;
}
