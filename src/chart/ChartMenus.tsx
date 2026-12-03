import { isIntraday } from './timeframes.ts';
import { historyPilot } from './historyPilot.ts';
import { CHART_APPEARANCE_GROUPS, defaultDataBox, resetAppearanceTab, resolveDataBox, watermarkPlacements } from './chartAppearance.ts';
import { useRef, useState } from 'react';
import { PinIcon } from '../dashboard/MarketFlags.tsx';
import { ActionMenu } from '../ActionMenu.tsx';
import { StudySettingField } from './StudyFields.tsx';
import { DEFAULT_DATA_BAR } from './chartDataBar.ts';
import { DataBarSettings } from './DataBarSettings.tsx';
import { SYNC_FIELDS } from './chartSync.ts';
import type { ChartSyncKey, ChartSyncSettings } from './chartSync.ts';
import { CHART_TYPES, DEFAULT_APPEARANCE, INDICATORS, indicatorLabel, TIMEFRAMES } from './chartSettings.ts';
import type { Appearance, ChartLibrary, ChartSettings, ChartTemplate, ChartTemplateOptions } from './chartSettings.ts';
import { ChartTemplates } from './ChartTemplates.tsx';
import { technicalDefinition } from './technicalCatalog.ts';
import { isBarChart, isCandleChart } from './priceSeries.ts';
import { TOOLS, TOOL_IDS } from './engine/index.ts';
import type { ToolId } from './engine/index.ts';

export type Shortcut = { key: string; label: string; short: string; activate: () => void };
type MenuAnchor = { anchor: HTMLElement; onClose: () => void };

function Favorite({ label, checked, onClick }: { label: string; checked: boolean; onClick: () => void }) {
  return <button type="button" className="pin-button chart-menu-pin" aria-label={`${checked ? 'Unpin' : 'Pin'} ${label}`}
    title={checked ? 'Remove from toolbar' : 'Pin to toolbar'} aria-pressed={checked} onClick={onClick}>
    <PinIcon />
  </button>;
}

function ShortcutRow({ item, favorite, active, toggle }: { item: Shortcut; favorite: boolean; active?: boolean; toggle: () => void }) {
  return <div className="chart-menu-item">
    <button type="button" data-chart-choice aria-current={active || undefined} onClick={item.activate}>{item.label}</button>
    <Favorite label={item.label} checked={favorite} onClick={toggle} />
  </div>;
}

export type PickerSection = 'All' | 'Templates' | 'Indicators' | 'Chart Types' | 'Timeframes' | 'Drawings';
const SECTIONS: PickerSection[] = ['All', 'Indicators', 'Templates', 'Drawings', 'Chart Types', 'Timeframes'];
const groups: Record<Exclude<PickerSection, 'All'>, string> = {
  Templates: 'template:', Indicators: 'indicator:', 'Chart Types': 'type:', Timeframes: 'timeframe:', Drawings: 'drawing:',
};

const indicatorGroups = {
  Lab: ['adr', 'evol', 'udVolume', 'kma', 'priceLabels', 'offHigh', 'atrMultiple', 'rsline', 'candlePatterns', 'breakouts'],
  Trend: ['sma', 'ema', 'wma', 'vwma', 'dema', 'tema', 'hma', 'alma', 'guppy', 'supertrend', 'sar', 'yearhl', 'ichimoku', 'standardPivots', 'openingRange'],
  Momentum: ['rsi', 'macd', 'stochastic', 'stochRsi', 'cci', 'dmi', 'tsi', 'roc', 'connorsRsi', 'williamsR'],
  Volatility: ['bb', 'bbWidth', 'bbPercent', 'keltner', 'atr', 'donchian'],
  Volume: ['vwap', 'avwap', 'volume', 'visibleProfile', 'sessionProfile', 'obv', 'cmf', 'chaikin', 'fixedProfile'],
  Reference: ['levels', 'baseCount'],
} as const;

export function ChartPicker({ anchor, onClose, shortcuts, library, toggleFavorite, active, templates, settings,
  symbol, removeIndicator, changeDrawings, cursor, manageDrawings }: MenuAnchor & {
  shortcuts: Shortcut[]; library: ChartLibrary; toggleFavorite: (key: string) => void; active: (item: Shortcut) => boolean | undefined;
  templates: { save: (options: ChartTemplateOptions) => void; update: (id: string, options: ChartTemplateOptions) => void;
    overwrite: (id: string) => void; remove: (id: string) => void; apply: (template: ChartTemplate) => void };
  settings: ChartSettings; symbol: string | null; removeIndicator: (id: string) => void;
  changeDrawings: (value: Partial<ChartSettings['drawings']>) => void; cursor: () => void; manageDrawings: () => void;
}) {
  const [section, setSection] = useState<PickerSection>('All');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [highlighted, setHighlighted] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const search = query.trim().toLowerCase();
  const matches = (label: string) => search.split(/\s+/).every(word => label.toLowerCase().includes(word));
  const termFor = (item: Shortcut) => item.key.startsWith('indicator:') ?
    Object.entries(indicatorGroups).find(([, members]) => members.some(id => 'indicator:' + id === item.key))?.[0] ?? '' : '';
  const results = shortcuts.filter(item =>
    (section === 'All' || item.key.startsWith(groups[section])) &&
    matches(`${item.label} ${item.short} ${termFor(item)}`));
  const drawingOptions = settings.drawings;
  const render = (item: Shortcut) => <ShortcutRow key={item.key} item={item} favorite={library.favorites.includes(item.key)}
    active={active(item)} toggle={() => toggleFavorite(item.key)} />;
  const applied = settings.indicators.filter(item => INDICATORS.some(entry => entry.id === item.kind) && matches(indicatorLabel(item)));
  const paneIndicator = (kind: string) => kind === 'rsline' || kind === 'volume' || technicalDefinition(kind)?.placement === 'panel';
  const jumpWithKey = (key: string) => {
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('[data-chart-choice]');
    if (!buttons?.length) return;
    if (key === 'Enter') { buttons[Math.max(0, highlighted)]?.click(); return; }
    const next = key === 'ArrowDown' ? Math.min(highlighted + 1, buttons.length - 1) :
      highlighted < 0 ? buttons.length - 1 : Math.max(0, highlighted - 1);
    for (const button of buttons) delete button.dataset.highlighted;
    buttons[next].dataset.highlighted = 'true';
    buttons[next].scrollIntoView?.({ block: 'nearest' });
    setHighlighted(next);
  };

  return <ActionMenu anchor={anchor} label="Chart tools" dialog alignEnd onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head">
      <div className="chart-settings-search">
        <input type="search" aria-label="Search chart tools" placeholder="Search chart tools…" value={query} onChange={event => {
          setQuery(event.currentTarget.value); setHighlighted(-1); list.current?.querySelector('[data-highlighted]')?.removeAttribute('data-highlighted');
        }} onKeyDown={event => {
          if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
          event.preventDefault();
          jumpWithKey(event.key);
        }} />
        <button type="button" aria-label="Close chart tools" onClick={onClose}>×</button>
      </div>
      <nav className="chart-menu-tabs" aria-label="Chart tool categories">
        {SECTIONS.map(tab => <button key={tab} type="button" aria-pressed={section === tab} onClick={() => {
          setHighlighted(-1); list.current?.querySelector('[data-highlighted]')?.removeAttribute('data-highlighted'); setSection(tab);
        }}>{tab}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body" ref={list}>
      {section === 'Templates' && <ChartTemplates templates={library.templates} favorites={library.favorites} query={query}
        symbol={symbol} settings={settings} {...templates} pin={key => {
          const item = shortcuts.find(item => item.key === key)!;
          return <Favorite label={item.label} checked={library.favorites.includes(key)} onClick={() => toggleFavorite(key)} />;
        }} />}
      {section === 'Drawings' && !query.trim() && <>
        <label className="chart-field">Magnet<select value={drawingOptions.magnet} onChange={event =>
          changeDrawings({ magnet: event.target.value as ChartSettings['drawings']['magnet'] })}>
          <option value="off">Off</option><option value="weak">Weak</option><option value="strong">Strong</option>
        </select></label>
        {([['quickDraw', 'Quick draw'], ['lockAll', 'Lock drawings'], ['hideAll', 'Hide drawings'], ['hideAnnotations', 'Hide annotations']] as const).map(([key, label]) =>
          <label key={key} className="chart-field">{label}<input type="checkbox" checked={drawingOptions[key] ?? false}
            onChange={event => changeDrawings({ [key]: event.target.checked })} /></label>)}
        <button type="button" onClick={cursor}>Cursor</button>
        <button type="button" onClick={manageDrawings}>Drawings on this chart</button>
      </>}
      {SECTIONS.filter(tab => tab !== 'All' && (section === 'All' || tab === section)).map(tab => {
        if (section === 'Templates') return null;
        const items = results.filter(item => item.key.startsWith(groups[tab as Exclude<PickerSection, 'All'>]));
        if (!items.length && (tab !== 'Indicators' || !applied.length)) return null;
        return <section key={tab} aria-label={tab}>
          {section === 'All' && <h3>{tab}</h3>}
          {tab === 'Indicators' ? <>
            {['Main chart', 'Subpanels'].map((label, index) => {
              const rows = applied.filter(item => paneIndicator(item.kind) === Boolean(index));
              return rows.length > 0 && <section key={label} aria-label={label}>
                <h3>{label}</h3>
                {rows.map(item => <div className="chart-applied-indicator" key={item.id}>
                  <span>{indicatorLabel(item)}</span>
                  <button type="button" aria-label={'Remove ' + indicatorLabel(item)} onClick={() => removeIndicator(item.id)}>Remove</button>
                </div>)}
              </section>;
            })}
            {items.some(item => library.favorites.includes(item.key)) && <section aria-label="Pinned indicators">
              <h3>Pinned indicators</h3>{items.filter(item => library.favorites.includes(item.key)).map(render)}
            </section>}
            {[...Object.keys(indicatorGroups), 'Other'].map(group => {
              const entries = items.filter(item => (termFor(item) || 'Other') === group);
              const open = !!search || !collapsed.includes(group);
              return entries.length > 0 && <section key={group} aria-label={group}>
                <button type="button" className="chart-picker-group" aria-expanded={open} onClick={() =>
                  setCollapsed(current => current.includes(group) ? current.filter(item => item !== group) : [...current, group])}>{group}</button>
                {open && entries.map(render)}
              </section>;
            })}
          </> : <div className={tab === 'Timeframes' || tab === 'Chart Types' ? 'chart-picker-grid' : undefined}>{items.map(render)}</div>}
        </section>;
      })}
      {section !== 'Templates' && !results.length && !(section === 'Indicators' && applied.length) && <p className="chart-menu-empty">No matching tools.</p>}
    </div>
  </ActionMenu>;
}

const SETTINGS_TABS = ['Chart', 'Display', 'Data Bar'] as const;

export function ChartSettingsMenu({ anchor, onClose, settings, change, applyToDashboard, syncSettings, setSync }: MenuAnchor & {
  settings: ChartSettings; change: (update: (settings: ChartSettings) => ChartSettings) => void;
  applyToDashboard?: () => void;
  syncSettings?: ChartSyncSettings; setSync?: (key: ChartSyncKey, enabled: boolean) => void;
}) {
  const [tab, setTab] = useState<typeof SETTINGS_TABS[number]>('Chart');
  const [query, setQuery] = useState('');
  const [reset, setReset] = useState(false);
  const appearance = settings.appearance;
  const options = appearance.advanced ?? {};
  const dataBox = resolveDataBox(appearance.dataBox);
  const looking = tab === 'Data Bar' ? '' : query.trim().toLowerCase();
  const matches = (label: string, section: typeof tab) => looking ? label.toLowerCase().includes(looking) : tab === section;
  function resetTab() {
    const { grid, crosshair, up, down, scale, background, showLegend, showOhlc, showVolume } = DEFAULT_APPEARANCE;
    if (tab === 'Data Bar') return;
    const defaults = tab === 'Chart' ? { grid, crosshair, up, down, scale } :
      tab === 'Display' ? { background, showLegend, dataBox: undefined } : { showOhlc, showVolume };
    change(current => ({ ...current, appearance: { ...current.appearance, ...defaults,
      advanced: resetAppearanceTab(current.appearance.advanced, tab) } }));
    setReset(false);
  }
  function setAppearance<K extends keyof Appearance>(key: K, value: Appearance[K]) {
    change(current => ({ ...current, appearance: { ...current.appearance, [key]: value } }));
  }
  const check = (key: 'showLegend', label: string) =>
    <label key={key} className="chart-field">{label}<input type="checkbox" checked={appearance[key]} onChange={event => setAppearance(key, event.target.checked)} /></label>;
  return <ActionMenu anchor={anchor} label="Chart settings" dialog alignEnd onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head">
      <div className="chart-settings-search">
        <input type="search" aria-label={tab === 'Data Bar' ? 'Search data points' : 'Search chart settings'}
          placeholder={tab === 'Data Bar' ? 'Search data points…' : 'Search chart settings…'}
          value={query} onChange={event => setQuery(event.target.value)} />
        <button type="button" aria-label="Close settings" onClick={onClose}>×</button>
      </div>
      <nav className="chart-menu-tabs" aria-label="Chart settings tabs">
        {SETTINGS_TABS.map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => { setTab(name); setQuery(''); setReset(false); }}>{name}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body">
      {tab === 'Data Bar' && <DataBarSettings bar={appearance.dataBar ?? DEFAULT_DATA_BAR} query={query}
        update={patch => change(current => ({ ...current, appearance: {
          ...current.appearance, dataBar: patch(current.appearance.dataBar ?? DEFAULT_DATA_BAR),
        } }))} />}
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
        {isCandleChart(settings.type) &&
          ([['up', 'Up color'], ['down', 'Down color']] as const).filter(([, label]) => matches(label, 'Chart')).map(([key, label]) =>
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
        const candles = isCandleChart(settings.type);
        const gridMode = options.gridMode ?? (appearance.grid ? 'grid' : 'none');
        const fields = group.fields.filter(field => {
          if (group.title === 'Candle styling' && !candles && (!isBarChart(settings.type) && settings.type !== 'columns' || field.key !== 'previousClose')) return false;
          if (group.title === 'Bar styling' && !isBarChart(settings.type) && settings.type !== 'columns') return false;
          if (group.title === 'Line styling' && (candles || isBarChart(settings.type) || settings.type === 'columns')) return false;
          if (group.title === 'Sessions' && !isIntraday(settings.timeframe)) return false;
          if (group.title === 'Sessions' && historyPilot && field.key !== 'sessionBreaks') return false;
          if (group.title === 'Calendar grid' && gridMode !== 'calendar') return false;
          if ((field.key === 'horizontalStyle' || field.key === 'verticalStyle') && gridMode === 'calendar') return false;
          return !looking || `${group.title} ${field.label}`.toLowerCase().includes(looking);
        });
        if (!fields.length) return null;
        return <section key={group.title} aria-label={group.title}>
          <h3>{group.title}</h3>
          {group.title === 'Watermark' && matches('Watermark placement', 'Display') && <label className="chart-field">Watermark placement
            <select value={Object.entries(watermarkPlacements).find(([, placement]) => placement.x === options.watermarkX &&
              placement.y === options.watermarkY && placement.alignment === options.watermarkAlign)?.[0] ?? ''}
              onChange={event => {
                const placement = watermarkPlacements[event.currentTarget.value as keyof typeof watermarkPlacements];
                if (placement) change(current => ({ ...current, appearance: { ...current.appearance, advanced: {
                  ...current.appearance.advanced, watermarkX: placement.x, watermarkY: placement.y, watermarkAlign: placement.alignment,
                } } }));
              }}>
              <option value="" disabled>Custom position</option>
              {Object.keys(watermarkPlacements).map(name => <option key={name}>{name}</option>)}
            </select>
          </label>}
          {fields.map(field => {
            const fallback = field.key === 'barUp' || field.key === 'priceStrokeColor' ? appearance.up : field.key === 'barDown' ? appearance.down :
              field.key === 'gridMode' && !appearance.grid ? 'none' :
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
      {setSync && <section aria-label="Sync in dashboard" hidden={!matches('Sync in dashboard', 'Display') &&
        !SYNC_FIELDS.some(([, label]) => matches(label, 'Display'))}>
        <h3>Sync in dashboard</h3>
        <p className="chart-menu-empty">Charts on this dashboard already share the selected symbol.</p>
        {SYNC_FIELDS.filter(([, label]) => matches('Sync in dashboard', 'Display') || matches(label, 'Display')).map(([key, label]) =>
          <label className="chart-field" key={key}>{label}<input type="checkbox" checked={syncSettings?.[key] === true}
            onChange={event => setSync(key, event.currentTarget.checked)} /></label>)}
      </section>}
      {tab !== 'Data Bar' && !looking && applyToDashboard && <button type="button" onClick={applyToDashboard}>Apply appearance to all charts on this dashboard</button>}
      {tab !== 'Data Bar' && !looking && (reset ? <div role="group" aria-label="Confirm reset">
        <p className="chart-menu-empty">Restore the default {tab.toLowerCase()} settings?</p>
        <button type="button" onClick={resetTab}>Confirm reset</button>
        <button type="button" onClick={() => setReset(false)}>Cancel</button>
      </div> : <button type="button" onClick={() => setReset(true)}>Reset {tab} to defaults</button>)}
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
