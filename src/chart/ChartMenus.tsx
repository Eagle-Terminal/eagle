import { CHART_APPEARANCE_GROUPS, defaultDataBox, resetAppearanceTab } from './chartAppearance.ts';
import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { technicalDefinition } from './technicalCatalog.ts';
import { KmaFields, PeriodInput, RsFields, StudySettingField } from './StudyFields.tsx';
import { CHART_TYPES, DEFAULT_APPEARANCE, INDICATORS, TIMEFRAMES, indicatorLabel } from './chartSettings.ts';
import type { Appearance, ChartLibrary, ChartSettings, Indicator } from './chartSettings.ts';
import { TOOLS, TOOL_IDS } from './engine/index.ts';
import type { ToolId } from './engine/index.ts';

export type Shortcut = { key: string; label: string; short: string; activate: () => void };
type MenuAnchor = { anchor: HTMLElement; onClose: () => void };

function Favorite({ label, checked, onClick }: { label: string; checked: boolean; onClick: () => void }) {
  return <button type="button" className="chart-menu-star" aria-label={`${checked ? 'Unpin' : 'Pin'} ${label}`}
    title={checked ? 'Remove from toolbar' : 'Pin to toolbar'} aria-pressed={checked} onClick={onClick}>
    {checked ? '★' : '☆'}
  </button>;
}

function ShortcutRow({ item, favorite, toggle }: { item: Shortcut; favorite: boolean; toggle: () => void }) {
  return <div className="chart-menu-item">
    <button type="button" onClick={item.activate}>{item.label}</button>
    <Favorite label={item.label} checked={favorite} onClick={toggle} />
  </div>;
}

export type PickerSection = 'All' | 'Templates' | 'Indicators' | 'Chart Types' | 'Timeframes';
const SECTIONS: PickerSection[] = ['All', 'Templates', 'Indicators', 'Chart Types', 'Timeframes'];
const groups: Record<Exclude<PickerSection, 'All'>, string> = {
  Templates: 'template:', Indicators: 'indicator:', 'Chart Types': 'type:', Timeframes: 'timeframe:',
};

export function ChartPicker({ anchor, onClose, shortcuts, library, toggleFavorite, saveTemplate }: MenuAnchor & {
  shortcuts: Shortcut[]; library: ChartLibrary; toggleFavorite: (key: string) => void; saveTemplate: (name: string) => void;
}) {
  const [section, setSection] = useState<PickerSection>('All');
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const results = shortcuts.filter(item =>
    (section === 'All' || item.key.startsWith(groups[section])) &&
    `${item.label} ${item.short}`.toLowerCase().includes(query.trim().toLowerCase()));
  const nameTaken = library.templates.some(template => template.name.toLowerCase() === name.trim().toLowerCase());

  return <ActionMenu anchor={anchor} label="Chart tools" dialog onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head">
      <input type="search" aria-label="Search chart tools" placeholder="Search chart tools…" value={query} onChange={event => setQuery(event.target.value)} />
      <nav className="chart-menu-tabs" aria-label="Chart tool categories">
        {SECTIONS.map(tab => <button key={tab} type="button" aria-pressed={section === tab} onClick={() => setSection(tab)}>{tab}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body">
      {section === 'Templates' && <form className="chart-template-create" onSubmit={event => {
        event.preventDefault();
        if (!name.trim() || nameTaken) return;
        saveTemplate(name.trim());
        setName('');
      }}>
        <input aria-label="Template name" placeholder="Template name" maxLength={70} value={name} onChange={event => setName(event.target.value)} />
        <button type="submit" disabled={!name.trim() || nameTaken}>Save template</button>
      </form>}
      {section === 'Templates' && nameTaken && <p className="chart-menu-empty" role="status">A template already uses that name.</p>}
      {SECTIONS.filter(tab => tab !== 'All' && (section === 'All' || tab === section)).map(tab => {
        const items = results.filter(item => item.key.startsWith(groups[tab as Exclude<PickerSection, 'All'>]));
        if (!items.length) return null;
        return <section key={tab} aria-label={tab}>
          {section === 'All' && <h3>{tab}</h3>}
          {items.map(item => <ShortcutRow key={item.key} item={item} favorite={library.favorites.includes(item.key)}
            toggle={() => toggleFavorite(item.key)} />)}
        </section>;
      })}
      {!results.length && <p className="chart-menu-empty">{section === 'Templates' && !query ? 'No saved templates.' : 'No matching tools.'}</p>}
    </div>
  </ActionMenu>;
}

const SETTINGS_TABS = ['Chart', 'Display', 'Data Bar', 'Drawings'] as const;

export function ChartSettingsMenu({ anchor, onClose, settings, change, drawings, library, toggleFavorite, cursor }: MenuAnchor & {
  settings: ChartSettings; change: (update: (settings: ChartSettings) => ChartSettings) => void;
  drawings: Shortcut[]; library: ChartLibrary; toggleFavorite: (key: string) => void; cursor: () => void;
}) {
  const [tab, setTab] = useState<typeof SETTINGS_TABS[number]>('Chart');
  const [query, setQuery] = useState('');
  const [reset, setReset] = useState(false);
  const appearance = settings.appearance;
  const options = appearance.advanced ?? {};
  const dataBox = appearance.dataBox ?? defaultDataBox();
  const looking = query.trim().toLowerCase();
  const matches = (label: string, section: typeof tab) => looking ? label.toLowerCase().includes(looking) : tab === section;
  function resetTab() {
    if (tab === 'Drawings') return;
    const { grid, crosshair, up, down, scale, background, showLegend, showOhlc, showVolume } = DEFAULT_APPEARANCE;
    const defaults = tab === 'Chart' ? { grid, crosshair, up, down, scale } :
      tab === 'Display' ? { background, showLegend, dataBox: undefined } : { showOhlc, showVolume };
    change(current => ({ ...current, appearance: { ...current.appearance, ...defaults,
      advanced: resetAppearanceTab(current.appearance.advanced, tab) } }));
    setReset(false);
  }
  function setAppearance<K extends keyof Appearance>(key: K, value: Appearance[K]) {
    change(current => ({ ...current, appearance: { ...current.appearance, [key]: value } }));
  }
  function setDrawing<K extends keyof ChartSettings['drawings']>(key: K, value: ChartSettings['drawings'][K]) {
    change(current => ({ ...current, drawings: { ...current.drawings, [key]: value } }));
  }
  const check = (key: 'showLegend', label: string) =>
    <label key={key} className="chart-field">{label}<input type="checkbox" checked={appearance[key]} onChange={event => setAppearance(key, event.target.checked)} /></label>;
  return <ActionMenu anchor={anchor} label="Chart settings" dialog alignEnd onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head">
      <input type="search" aria-label="Search chart settings" placeholder="Search chart settings…" value={query} onChange={event => setQuery(event.target.value)} />
      <nav className="chart-menu-tabs" aria-label="Chart settings tabs">
        {SETTINGS_TABS.map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => { setTab(name); setQuery(''); setReset(false); }}>{name}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body">
      {(looking || tab === 'Chart') && <>
        {matches('Chart type', 'Chart') && <label className="chart-field">Chart type<select value={settings.type} onChange={event => {
          const type = CHART_TYPES.find(item => item.id === event.target.value);
          if (type) change(current => ({ ...current, type: type.id }));
        }}>{CHART_TYPES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        {matches('Timeframe', 'Chart') && <label className="chart-field">Timeframe<select value={settings.timeframe} onChange={event => {
          const timeframe = TIMEFRAMES.find(item => item.id === event.target.value);
          if (timeframe) change(current => ({ ...current, timeframe: timeframe.id }));
        }}>{TIMEFRAMES.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        {matches('Price scale', 'Chart') && <label className="chart-field">Price scale<select value={appearance.scale} onChange={event => setAppearance('scale', event.target.value as Appearance['scale'])}>
          <option value="linear">Linear</option><option value="log">Logarithmic</option><option value="percent">Percent</option>
        </select></label>}
        {([['up', 'Up color'], ['down', 'Down color']] as const).filter(([, label]) => matches(label, 'Chart')).map(([key, label]) =>
          <label key={key} className="chart-field">{label}<input type="color" value={appearance[key]} onChange={event => setAppearance(key, event.target.value)} /></label>)}
      </>}
      {(looking || tab === 'Display') && <>
        {matches('Background', 'Display') && <label className="chart-field">Background<input type="color" value={appearance.background} onChange={event => {
          const background = event.target.value;
          change(current => ({ ...current, appearance: { ...current.appearance, background,
            advanced: { ...current.appearance.advanced, theme: 'Custom' } } }));
        }} /></label>}
        {matches('Indicator legend', 'Display') && check('showLegend', 'Indicator legend')}
      </>}
      {CHART_APPEARANCE_GROUPS.filter(group => looking || group.tab === tab).map(group => {
        const fields = group.fields.filter(field => !looking || `${group.title} ${field.label}`.toLowerCase().includes(looking));
        if (!fields.length) return null;
        return <section key={group.title} aria-label={group.title}>
          <h3>{group.title}</h3>
          {fields.map(field => {
            const fallback = field.key === 'gridMode' && !appearance.grid ? 'none' :
              field.key === 'crosshairMode' && !appearance.crosshair ? 'hidden' :
              ['dataOpen', 'dataHigh', 'dataLow', 'dataClose'].includes(field.key) ? appearance.showOhlc :
              field.key === 'dataVolume' ? appearance.showVolume : undefined;
            return <StudySettingField key={field.key} field={field} value={options[field.key] ?? fallback}
              change={value => change(current => ({ ...current, appearance: { ...current.appearance,
                advanced: { ...current.appearance.advanced, [field.key]: value } } }))} />;
          })}
        </section>;
      })}
      {matches('Data box', 'Display') && options.dataBox === true && <section aria-label="Data box fields">
        <h3>Data Box</h3>
        {dataBox.map(({ field, show }, index) => <div className="chart-data-box-field" key={field}>
          <label><input type="checkbox" checked={show} onChange={event => {
            const checked = event.target.checked;
            setAppearance('dataBox', dataBox.map(item => item.field === field ? { field, show: checked } : item));
          }} />{field}</label>
          {([-1, 1] as const).map(direction => <button key={direction} type="button" disabled={!dataBox[index + direction]}
            aria-label={`Move ${field} ${direction === -1 ? 'up' : 'down'}`} onClick={() => {
              const next = [...dataBox];
              const destination = index + direction;
              [next[index], next[destination]] = [next[destination], next[index]];
              setAppearance('dataBox', next);
            }}>{direction === -1 ? '↑' : '↓'}</button>)}
        </div>)}
        <button type="button" onClick={() => setAppearance('dataBox', defaultDataBox())}>Restore Data Box defaults</button>
      </section>}
      {(tab === 'Drawings' || looking) && <>
        {matches('Magnet', 'Drawings') && <label className="chart-field">Magnet<select value={settings.drawings.magnet} onChange={event =>
          setDrawing('magnet', event.target.value as ChartSettings['drawings']['magnet'])}>
          <option value="off">Off</option><option value="weak">Weak</option><option value="strong">Strong</option>
        </select></label>}
        {([['quickDraw', 'Quick draw'], ['lockAll', 'Lock drawings'], ['hideAll', 'Hide drawings'], ['hideAnnotations', 'Hide annotations']] as const).filter(([, label]) => !looking || label.toLowerCase().includes(looking)).map(([key, label]) =>
          <label key={key} className="chart-field">{label}<input type="checkbox" checked={settings.drawings[key] ?? false}
            onChange={event => setDrawing(key, event.target.checked)} /></label>)}
        <section className="chart-drawing-tools" aria-label="Drawing tools">
          {!looking && <><h3>Tools</h3><button type="button" onClick={cursor}>Cursor</button></>}
          {drawings.filter(item => !looking || item.label.toLowerCase().includes(looking)).map(item => <ShortcutRow key={item.key} item={item} favorite={library.favorites.includes(item.key)}
            toggle={() => toggleFavorite(item.key)} />)}
        </section>
      </>}
      {!looking && tab !== 'Drawings' && (reset ? <div role="group" aria-label="Confirm reset">
        <p className="chart-menu-empty">Restore the default {tab.toLowerCase()} settings?</p>
        <button type="button" onClick={resetTab}>Confirm reset</button>
        <button type="button" onClick={() => setReset(false)}>Cancel</button>
      </div> : <button type="button" onClick={() => setReset(true)}>Reset {tab} to defaults</button>)}
    </div>
  </ActionMenu>;
}

export function IndicatorMenu({ anchor, onClose, indicator, change, remove }: MenuAnchor & {
  indicator: Indicator; change: (changes: Partial<Indicator>) => void; remove: () => void;
}) {
  const study = technicalDefinition(indicator.kind);
  const singleAverage = indicator.kind === 'sma' || indicator.kind === 'ema';
  return <ActionMenu anchor={anchor} label={`${indicatorLabel(indicator)} settings`} dialog onClose={onClose} maxHeight={460}>
    <div className="chart-menu-body">
      <h3>{INDICATORS.find(item => item.id === indicator.kind)?.name}</h3>
      {singleAverage && <label className="chart-field">Period
        <PeriodInput period={indicator.period} onChange={period => change({ period })} />
      </label>}
      {indicator.kind !== 'kma' && <label className="chart-field">{indicator.rs ? 'Above MA 1' : 'Color'}
        <input type="color" value={indicator.color} onChange={event => change({ color: event.target.value })} />
      </label>}
      {indicator.kind !== 'volume' && <label className="chart-field">Line width<select value={indicator.width} onChange={event => change({ width: Number(event.target.value) })}>
        {[1, 2, 3, 4, 5].map(width => <option key={width}>{width}</option>)}
      </select></label>}
      {indicator.kind === 'volume' && <label className="chart-field">Color by bar
        <input type="checkbox" checked={indicator.colorByBar} onChange={event => change({ colorByBar: event.target.checked })} />
      </label>}
      {singleAverage && <label className="chart-field">Behind Price
        <input type="checkbox" checked={indicator.behindPrice} onChange={event => change({ behindPrice: event.target.checked })} />
      </label>}
      {study?.intradayOnly && <p className="chart-menu-empty">Available on the 5-minute chart.</p>}
      {study?.fields.map(field => <StudySettingField key={field.key} field={field}
        value={indicator.study?.[field.key]} change={value => change({ study: { ...indicator.study, [field.key]: value } })} />)}
      {indicator.kma && <KmaFields settings={indicator.kma} change={kma => change({ kma })} />}
      {indicator.rs && <RsFields settings={indicator.rs} change={rs => change({ rs })} />}
      <button type="button" className="menu-delete" onClick={remove}>Remove indicator</button>
    </div>
  </ActionMenu>;
}

const drawingShort: Record<ToolId, string> = {
  trendline: '╱', extendedLine: '↗', ray: '→', infoLine: 'IL', horizontalLine: '─', horizontalRay: '↦', verticalLine: '│',
  crossLine: '+', parallelChannel: '∥', flatTopBottom: 'FT', fibChannel: 'FC', fibRetracement: 'FR', rectangle: '□',
  arrow: '➜', text: 'T', measure: '↔', priceRange: 'PR', dateRange: 'DR',
};

export function drawingShortcuts(select: (tool: ToolId) => void): Shortcut[] {
  return TOOL_IDS.map(id => ({ key: 'drawing:' + id, label: TOOLS[id].name, short: drawingShort[id], activate: () => select(id) }));
}
