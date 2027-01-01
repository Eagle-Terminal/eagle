import { isIntraday, parseTimeframe, timeframeInfo } from './timeframes.ts';
import type { Timeframe } from './timeframes.ts';
import { appearanceGroupApply, appearanceGroupTypes, CHART_APPEARANCE_GROUPS, defaultDataBox, resetAppearanceTab, resolveDataBox, watermarkPlacements } from './chartAppearance.ts';
import type { ApplySection } from './chartAppearance.ts';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { PinIcon } from '../dashboard/MarketFlags.tsx';
import { ActionMenu } from '../ActionMenu.tsx';
import { StudySettingField, Switch } from './StudyFields.tsx';
import { ColorField } from './ColorPicker.tsx';
import { FieldMenu } from './FieldPopover.tsx';
import { EVENT_KINDS } from './chartAppearance.ts';
import { EVENT_KEYS } from './chartInfo.ts';
import { DEFAULT_DATA_BAR } from './chartDataBar.ts';
import { MAX_STATIC_MARGIN } from './staticChart.ts';
import { DataBarSettings } from './DataBarSettings.tsx';
import type { Fundamentals } from '../metrics/metricSections.ts';
import { SYNC_FIELDS } from './chartSync.ts';
import type { ChartSyncKey, ChartSyncSettings } from './chartSync.ts';
import { DEFAULT_APPEARANCE, availableIndicator, indicatorLabel } from './chartSettings.ts';
import type { Appearance, ChartLibrary, ChartSettings, ChartTemplate, ChartTemplateOptions } from './chartSettings.ts';
import { ChartTemplates } from './ChartTemplates.tsx';
import { DrawingTree } from './DrawingTree.tsx';
import type { DrawingTreeActions } from './DrawingTree.tsx';
import { technicalDefinition } from './technicalCatalog.ts';
import { TOOLS, TOOL_IDS } from './engine/index.ts';
import type { ToolId } from './engine/index.ts';
import { DRAWING_ICONS } from './chartIcons.tsx';

export type Shortcut = { key: string; label: string; short: string; barShort?: string; icon?: ReactNode; activate: (anchor?: HTMLButtonElement) => void;
  /** The pointer rests on it: what `activate` will need may load now. */
  prepare?: () => void };
type MenuAnchor = { anchor: HTMLElement; point?: { x: number; y: number }; onClose: () => void };

function Favorite({ label, checked, onClick }: { label: string; checked: boolean; onClick: () => void }) {
  return <button type="button" className="pin-button chart-menu-pin" aria-label={`${checked ? 'Unpin' : 'Pin'} ${label}`}
    title={checked ? 'Remove from toolbar' : 'Pin to toolbar'} aria-pressed={checked} onClick={onClick}>
    <PinIcon />
  </button>;
}

function TimeframeRow({ item, active, favorite, custom, onToggleFavorite, onEdit, onDelete }: {
  item: Shortcut; active: boolean; favorite: boolean; custom: boolean;
  onToggleFavorite: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  return <div className="chart-menu-item">
    <button type="button" data-chart-choice aria-current={active || undefined} onClick={() => item.activate()}>{item.short}</button>
    <Favorite label={item.label} checked={favorite} onClick={onToggleFavorite} />
    {custom && <button type="button" className="chart-timeframe-more" aria-haspopup="menu" aria-expanded={menu !== null}
      aria-label={`Options for ${item.label}`} onClick={event => setMenu(menu ? null : event.currentTarget)}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <circle cx="3" cy="8" r="1.3" /><circle cx="8" cy="8" r="1.3" /><circle cx="13" cy="8" r="1.3" />
      </svg>
    </button>}
    {custom && menu && <ActionMenu anchor={menu} alignEnd label={`Options for ${item.label}`} onClose={() => setMenu(null)}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setMenu(null); onEdit(); }}>Edit</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setMenu(null); onDelete(); }}>Delete</button>
    </ActionMenu>}
  </div>;
}

function ShortcutRow({ item, favorite, active, toggle }: { item: Shortcut; favorite: boolean; active?: boolean; toggle: () => void }) {
  return <div className="chart-menu-item">
    <button type="button" data-chart-choice aria-current={active || undefined} onClick={() => item.activate()}>
      {item.icon && <span className="chart-menu-icon" aria-hidden="true">{item.icon}</span>}{item.label}</button>
    <Favorite label={item.label} checked={favorite} onClick={toggle} />
  </div>;
}

export const CHART_TOOL_SECTIONS = ['Indicators', 'Templates', 'Drawings', 'Chart Types', 'Timeframes', 'Drawings tree'] as const;
export type PickerSection = typeof CHART_TOOL_SECTIONS[number];
const groups: Record<PickerSection, string> = {
  Templates: 'template:', Indicators: 'indicator:', 'Chart Types': 'type:', Timeframes: 'timeframe:', Drawings: 'drawing:',
  'Drawings tree': 'drawingTemplate:',
};

const drawingGroups: { name: string; tools: readonly ToolId[] }[] = [
  { name: 'Lines', tools: ['trendline', 'extendedLine', 'ray', 'infoLine', 'horizontalLine', 'horizontalRay', 'verticalLine', 'crossLine'] },
  { name: 'Channels', tools: ['parallelChannel', 'flatTopBottom'] },
  { name: 'Fibonacci', tools: ['fibChannel', 'fibRetracement'] },
  { name: 'Shapes and text', tools: ['rectangle', 'arrow', 'text'] },
  { name: 'Measurements', tools: ['measure', 'priceRange', 'dateRange'] },
];

const indicatorGroups = {
  Lab: ['adr', 'evol', 'udVolume', 'kma', 'priceLabels', 'offHigh', 'atrMultiple', 'rsline', 'candlePatterns', 'breakouts'],
  Trend: ['sma', 'ema', 'wma', 'vwma', 'dema', 'tema', 'hma', 'alma', 'guppy', 'supertrend', 'sar', 'yearhl', 'ichimoku', 'standardPivots', 'openingRange'],
  Momentum: ['rsi', 'macd', 'stochastic', 'stochRsi', 'cci', 'dmi', 'tsi', 'roc', 'connorsRsi', 'williamsR'],
  Volatility: ['bb', 'bbWidth', 'bbPercent', 'keltner', 'atr', 'donchian'],
  Volume: ['vwap', 'avwap', 'volume', 'visibleProfile', 'sessionProfile', 'obv', 'cmf', 'chaikin', 'fixedProfile'],
  Reference: ['levels', 'baseCount'],
} as const;

export function ChartPicker({ anchor, point, onClose, shortcuts, library, toggleFavorite, favorited, active, templates, settings,
  symbol, deleteTimeframe, openIndicator, openPublicLibrary, changeDrawings, cursor, tree, initialSection = 'Indicators', builderResults }: MenuAnchor & {
  builderResults?: ReadonlyMap<string, { overlay?: boolean }>;
  shortcuts: Shortcut[]; library: ChartLibrary; toggleFavorite: (key: string) => void; favorited: (key: string) => boolean;
  active: (item: Shortcut) => boolean | undefined;
  templates: { save: (options: ChartTemplateOptions) => void; update: (id: string, options: ChartTemplateOptions) => void;
    overwrite: (id: string) => void; remove: (id: string) => void; apply: (template: ChartTemplate) => void };
  settings: ChartSettings; symbol: string | null; deleteTimeframe: (id: Timeframe) => void;
  openIndicator: (id: string) => void;
  openPublicLibrary?: () => void;
  changeDrawings: (value: Partial<ChartSettings['drawings']>) => void; cursor: () => void;
  tree: DrawingTreeActions; initialSection?: PickerSection;
}) {
  const [section, setSection] = useState<PickerSection>(initialSection);
  const [customTimeframe, setCustomTimeframe] = useState('');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [highlighted, setHighlighted] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const search = query.trim().toLowerCase();
  const matches = (label: string) => search.split(/\s+/).every(word => label.toLowerCase().includes(word));
  const termFor = (item: Shortcut) => {
    if (item.key.startsWith('indicator:builder:')) return 'Saved indicators';
    if (item.key.startsWith('indicator:')) {
      return Object.entries(indicatorGroups).find(([, members]) => members.some(id => 'indicator:' + id === item.key))?.[0] ?? '';
    }
    return drawingGroups.find(group => group.tools.some(tool => item.key === 'drawing:' + tool))?.name ?? '';
  };
  const results = shortcuts.filter(item => {
    if (!item.key.startsWith(groups[section])) return false;
    const aliases = item.key.startsWith('indicator:builder:') ? 'Builder Pine My indicators' : '';
    return matches(`${item.label} ${item.short} ${termFor(item)} ${aliases}`);
  });
  const drawingOptions = settings.drawings;
  const timeframeParsed = query.trim() ? parseTimeframe(query) : null;
  const timeframeDraft = timeframeParsed && !shortcuts.some(item => item.key === 'timeframe:' + timeframeParsed) ? timeframeParsed : null;
  const render = (item: Shortcut) => <ShortcutRow key={item.key} item={item} favorite={favorited(item.key)}
    active={active(item)} toggle={() => toggleFavorite(item.key)} />;
  const applied = settings.indicators.filter(item => availableIndicator(item.kind) && matches(indicatorLabel(item)));
  const paneIndicator = ({ id, kind }: ChartSettings['indicators'][number]) => kind === 'builder'
    ? builderResults?.get(id)?.overlay === false
    : kind === 'rsline' || kind === 'volume' || technicalDefinition(kind)?.placement === 'panel';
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

  return <ActionMenu anchor={anchor} point={point} dismissOnAnchor={!!point} label="Chart tools" dialog alignEnd onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head">
      <div className="chart-settings-search">
        <input type="search" aria-label="Search chart tools" placeholder="Search" value={query} onChange={event => {
          setQuery(event.currentTarget.value); setHighlighted(-1); list.current?.querySelector('[data-highlighted]')?.removeAttribute('data-highlighted');
        }} onKeyDown={event => {
          if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
          event.preventDefault();
          jumpWithKey(event.key);
        }} />
      </div>
      <nav className="chart-menu-tabs" aria-label="Chart tool categories">
        {CHART_TOOL_SECTIONS.map((tab, index) => <Fragment key={tab}>
          {index === 1 && <span className="chart-menu-tab-divider" aria-hidden="true" />}
          <button type="button" aria-pressed={section === tab} onClick={() => {
            setHighlighted(-1); list.current?.querySelector('[data-highlighted]')?.removeAttribute('data-highlighted'); setSection(tab);
          }}>{tab}</button>
        </Fragment>)}
      </nav>
    </div>}>
    <div className="chart-menu-body" ref={list}>
      {section === 'Templates' && <ChartTemplates templates={library.templates} favorites={library.favorites} query={query}
        symbol={symbol} settings={settings} {...templates} pin={key => {
          const item = shortcuts.find(item => item.key === key)!;
          return <Favorite label={item.label} checked={favorited(key)} onClick={() => toggleFavorite(key)} />;
        }} />}
      {section === 'Drawings' && !query.trim() && <>
        <h3>Drawing controls</h3>
        <label className="chart-field">Magnet<select value={drawingOptions.magnet} onChange={event =>
          changeDrawings({ magnet: event.target.value as ChartSettings['drawings']['magnet'] })}>
          <option value="off">Off</option><option value="weak">Weak</option><option value="strong">Strong</option>
        </select></label>
        {([['quickDraw', 'Quick draw'], ['lockAll', 'Lock drawings'], ['hideAll', 'Hide drawings'], ['hideAnnotations', 'Hide annotations']] as const).map(([key, label]) =>
          <label key={key} className="chart-field">{label}<input type="checkbox" checked={drawingOptions[key] ?? false}
            onChange={event => changeDrawings({ [key]: event.target.checked })} /></label>)}
        <button type="button" onClick={cursor}>Cursor</button>
        <button type="button" onClick={tree.manage}>Drawings on this chart</button>
      </>}
      {section === 'Drawings tree' && <DrawingTree query={query} library={library} actions={tree} favorite={favorited} toggle={toggleFavorite} />}
      {section === 'Indicators' && openPublicLibrary && (!search || 'public library'.includes(search)) &&
        <button type="button" className="chart-picker-group" onClick={openPublicLibrary}>Public Library</button>}
      {section !== 'Templates' && section !== 'Drawings tree' && (() => {
        const items = results.filter(item => item.key.startsWith(groups[section]));
        if (!items.length && (section !== 'Indicators' || !applied.length) && !(section === 'Timeframes' && timeframeDraft)) return null;
        return <section aria-label={section}>
          {section === 'Indicators' ? <>
            {items.some(item => item.key.startsWith('indicator:builder:')) && <section aria-label="Saved indicators">
              <h3>Saved indicators</h3>
              {items.filter(item => item.key.startsWith('indicator:builder:')).map(render)}
            </section>}
            {['Main chart', 'Subpanels'].map((label, index) => {
              const rows = applied.filter(item => paneIndicator(item) === Boolean(index));
              return rows.length > 0 && <section key={label} aria-label={label}>
                <h3>{label}</h3>
                {rows.map(item => <div className="chart-applied-indicator" key={item.id}>
                  <button type="button" aria-haspopup="dialog" title={`${indicatorLabel(item)} settings`}
                    onClick={() => openIndicator(item.id)}>{indicatorLabel(item)}</button>
                </div>)}
              </section>;
            })}
            {items.some(item => favorited(item.key)) && <section aria-label="Pinned indicators">
              <h3>Pinned indicators</h3>{items.filter(item => favorited(item.key)).map(render)}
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
          </> : section === 'Timeframes' ? <>
            {!query.trim() && <div className="chart-menu-item chart-timeframe-add">
              <input type="text" aria-label="Add a timeframe" placeholder="Custom" value={customTimeframe}
                readOnly aria-disabled="true" title="Custom timeframes are unavailable"
                onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
              <button type="button" className="chart-timeframe-enter" aria-label="Add timeframe"
                aria-disabled="true" title="Custom timeframes are unavailable">Create</button>
            </div>}
            {timeframeDraft && <div className="chart-menu-item chart-timeframe-add">
              <button type="button" data-chart-choice className="chart-timeframe-enter"
                aria-label={`Add ${timeframeInfo(timeframeDraft).short}`}
                aria-disabled="true" title="Custom timeframes are unavailable">Create {timeframeInfo(timeframeDraft).short}</button>
            </div>}
            <div className="timeframe-columns">
              {[true, false].map(intra => <div className="timeframe-column" key={intra ? 'intraday' : 'daily'}>
                {items.filter(item => {
                  const id = item.key.slice('timeframe:'.length);
                  return (id.endsWith('m') || id.endsWith('h')) === intra;
                }).map(item => {
                  const id = item.key.slice('timeframe:'.length) as Timeframe;
                  return <TimeframeRow key={item.key} item={item} active={active(item) ?? false}
                    favorite={favorited(item.key)} onToggleFavorite={() => toggleFavorite(item.key)}
                    custom={(library.customTimeframes ?? []).includes(id)}
                    onEdit={() => { setCustomTimeframe(id); deleteTimeframe(id); }}
                    onDelete={() => deleteTimeframe(id)} />;
                })}
              </div>)}
            </div>
          </> : section === 'Drawings' ? drawingGroups.map(group => {
            const rows = items.filter(item => group.tools.some(tool => 'drawing:' + tool === item.key));
            return rows.length ? <section key={group.name} aria-label={group.name}><h3>{group.name}</h3>{rows.map(render)}</section> : null;
          })
          : <div className={section === 'Chart Types' ? 'chart-picker-grid' : undefined}>{items.map(render)}</div>}
        </section>;
      })()}
      {section !== 'Templates' && section !== 'Drawings tree' && !results.length && !(section === 'Indicators' && applied.length) && <p className="chart-menu-empty">No matching tools.</p>}
    </div>
  </ActionMenu>;
}

const SETTINGS_TABS = ['Chart', 'Display', 'Data Bar', 'Wings'] as const;

export function ChartSettingsMenu({ anchor, point, onClose, settings, change, applyToDashboard, syncSettings, setSync, continuous = false,
  symbol = null, fundamentals, localValues, wingSettings }: MenuAnchor & {
  symbol?: string | null; fundamentals?: Fundamentals; localValues?: ReadonlySet<string>;
  settings: ChartSettings; change: (update: (settings: ChartSettings) => ChartSettings) => void;
  /** A crypto chart: one 24h session, so no Regular or Extended choice. */
  continuous?: boolean;
  applyToDashboard?: (section?: ApplySection) => void;
  syncSettings?: ChartSyncSettings; setSync?: (key: ChartSyncKey, enabled: boolean) => void;
  /** As asas são painéis da página, então quem as monta é a página; aqui elas só ganham uma aba. */
  wingSettings?: ReactNode;
}) {
  const [tab, setTab] = useState<typeof SETTINGS_TABS[number]>('Chart');
  const [query, setQuery] = useState('');
  const [reset, setReset] = useState(false);
  const [closed, setClosed] = useState<string[]>([]);
  const [target, setTarget] = useState<string | null>(null);
  const appearance = settings.appearance;
  const options = appearance.advanced ?? {};
  const dataBox = resolveDataBox(appearance.dataBox);
  const looking = tab === 'Data Bar' || tab === 'Wings' ? '' : query.trim().toLowerCase();
  const matches = (label: string, section: typeof tab) => looking ? label.toLowerCase().includes(looking) : tab === section;
  const showStaticMargin = settings.staticMode && matches('Right margin (bars) Static', 'Chart');
  function resetTab() {
    const { grid, crosshair, up, down, scale, background, showLegend, showOhlc, showVolume } = DEFAULT_APPEARANCE;
    if (tab === 'Data Bar' || tab === 'Wings') return;
    const defaults = tab === 'Chart' ? { grid, crosshair, up, down, scale, background } :
      tab === 'Display' ? { showLegend, dataBox: undefined } : { showOhlc, showVolume };
    change(current => ({ ...current, appearance: { ...current.appearance, ...defaults,
      advanced: resetAppearanceTab(current.appearance.advanced, tab) } }));
    setReset(false);
  }
  function setAppearance<K extends keyof Appearance>(key: K, value: Appearance[K]) {
    change(current => ({ ...current, appearance: { ...current.appearance, [key]: value } }));
  }
  const check = (key: 'showLegend', label: string) =>
    <label key={key} className="chart-field">{label}<Switch label={label} on={appearance[key]} change={on => setAppearance(key, on)} /></label>;
  const intraday = isIntraday(settings.timeframe);
  // Regular and Extended apply only to the stocks and funds, on the intraday timeframes.
  const sessions = intraday && !continuous;
  const supportedField = (key: string) => (key !== 'sessionBreaks' || intraday) && key !== 'extendedLabels' &&
    !(settings.staticMode && key === 'rightMargin');
  // A busca mostra uma lista de "campo . secao" e pula ate ele, como no Lab.
  const results = !looking ? [] : CHART_APPEARANCE_GROUPS.flatMap(group => {
    const only = appearanceGroupTypes(group);
    if (only && !only.includes(settings.type) || group.title === 'Extended hours' && !sessions) return [];
    return group.fields.filter(field => supportedField(field.key) && `${group.title} ${field.label}`.toLowerCase().includes(looking))
      .map(field => ({ key: field.key, label: field.label, section: group.title, tab: group.tab }));
  });
  function goTo(result: { key: string; section: string; tab: typeof tab }) {
    setTab(result.tab);
    setQuery('');
    setClosed(current => current.filter(title => title !== result.section));
    setTarget(result.key);
  }
  useEffect(() => {
    if (!target) return;
    const row = document.querySelector(`[data-setting-key="${target}"]`);
    row?.scrollIntoView({ block: 'center' });
  }, [target]);
  // A ordem do corpo segue o Lab: Data Box logo depois de Display/Events, Sync (Layout) antes da marca d'agua.
  const AFTER_DATA_BOX = ['Localization', 'Watermark', 'Indicator legend', 'OHLC legend'];
  const AFTER_SYNC = ['Watermark', 'Indicator legend', 'OHLC legend'];
  const gridMode = options.gridMode ?? (appearance.grid ? 'grid' : 'none');
  const colorField = (key: 'up' | 'down', label: string) => <label key={key} className="chart-field">{label}
    <ColorField label={label} value={appearance[key]} change={value => setAppearance(key, value)} /></label>;
  // Controles que nao moram em `advanced` e entram na secao a que pertencem no Lab.
  function sectionExtras(title: string): ReactNode[] {
    const extras: ReactNode[] = [];
    if (title === 'Candle styling' && looking) {
      if (matches('Up color', 'Chart')) extras.push(colorField('up', 'Up color'));
      if (matches('Down color', 'Chart')) extras.push(colorField('down', 'Down color'));
    }
    if (title === 'Chart styles' && matches('Background', 'Chart')) extras.push(
      <label key="background" className="chart-field">Background<ColorField label="Background" value={appearance.background}
        change={background => change(current => ({ ...current, appearance: { ...current.appearance, background,
          advanced: { ...current.appearance.advanced, theme: 'Custom' } } }))} /></label>);
    if (title === 'Indicator legend' && matches('Indicator legend', 'Display')) extras.push(check('showLegend', 'Indicator legend'));
    if (title === 'Scales' && matches('Price scale', 'Chart')) extras.push(
      <label key="scale" className="chart-field">Price scale
        <select value={appearance.scale} onChange={event => setAppearance('scale', event.target.value as Appearance['scale'])}>
          <option value="linear">Linear</option><option value="log">Logarithmic</option><option value="percent">Percent</option>
        </select></label>);
    return extras;
  }
  function placementRow() {
    return <label key="placement" className="chart-field">Placement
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
        </select></label>;
  }
  // Cores que o Lab mostra na propria linha do que elas pintam, em vez de uma linha so para cada.
  const COMPANIONS: Record<string, readonly string[]> = {
    body: ['up', 'down'], border: ['borderUp', 'borderDown'], wick: ['wickUp', 'wickDown'],
    barUp: ['barDown'], columnUp: ['columnDown'], scaleFont: ['scaleColor'], gridMode: ['gridColor'],
    crosshairMode: ['crosshairColor'], shadeExtended: ['preMarket', 'postMarket'],
    calendarVerticalOpacity: ['calendarVerticalColor'], calendarHorizontalOpacity: ['calendarHorizontalColor'],
    calendarQuarterOpacity: ['calendarQuarterColor'],
  };
  const merged = new Set(Object.values(COMPANIONS).flat());
  const EVENT_ROW = EVENT_KINDS.map(kind => EVENT_KEYS[kind]);
  const everyField = CHART_APPEARANCE_GROUPS.flatMap(group => group.fields);
  function companions(key: string) {
    const list = COMPANIONS[key];
    if (!list) return undefined;
    return list.map(companion => {
      if (companion === 'up' || companion === 'down') return colorSwatch(companion, companion === 'up' ? 'Up color' : 'Down color');
      const field = everyField.find(item => item.key === companion);
      if (!field || field.type !== 'color') return null;
      return <ColorField key={companion} label={field.label} value={String(options[companion] ?? field.initial)}
        change={value => change(current => ({ ...current, appearance: { ...current.appearance,
          advanced: { ...current.appearance.advanced, [companion]: value } } }))} />;
    });
  }
  const colorSwatch = (key: 'up' | 'down', label: string) =>
    <ColorField key={key} label={label} value={appearance[key]} change={value => setAppearance(key, value)} />;
  // Uma linha "Events" que abre os cinco tipos, como no Lab.
  function eventsRow() {
    const chosen = EVENT_KINDS.filter(kind => options[EVENT_KEYS[kind]] === true);
    const summary = chosen.length === EVENT_KINDS.length ? 'All' : chosen.length ? chosen.join(', ') : 'None';
    return <label className="chart-field" key="events">Events
      <span className="chart-field-value"><FieldMenu label="Events" summary={summary}>
        {EVENT_KINDS.map(kind => {
          const key = EVENT_KEYS[kind];
          const on = options[key] === true;
          return <span className="chart-field" key={kind}>{kind}
            <Switch label={kind} on={on} change={next => change(current => ({ ...current, appearance: {
              ...current.appearance, advanced: { ...current.appearance.advanced, [key]: next } } }))} /></span>;
        })}
      </FieldMenu></span>
    </label>;
  }
  // Symbol numa linha so, como no Lab: Name, Value e Line, mais a cor, a largura e o estilo da linha.
  const SYMBOL_ROW = ['symbolName', 'symbolValue', 'symbolLine', 'customSymbolColor', 'symbolColor', 'symbolWidth', 'symbolStyle'];
  function symbolRow() {
    const parts = [['symbolName', 'Name'], ['symbolValue', 'Value'], ['symbolLine', 'Line']] as const;
    const chosen = parts.filter(([key]) => options[key] === true).map(([, label]) => label);
    const summary = chosen.length === parts.length ? 'All' : chosen.length ? chosen.join(', ') : 'None';
    const setKey = (key: string, value: boolean | string | number) => change(current => ({ ...current, appearance: {
      ...current.appearance, advanced: { ...current.appearance.advanced, [key]: value } } }));
    return <label className="chart-field" key="symbol">Symbol
      <span className="chart-field-value"><FieldMenu label="Symbol" summary={summary} height={230}>
        {parts.map(([key, label]) => <span className="chart-field" key={key}>{label}
          <Switch label={`Symbol ${label}`} on={options[key] === true} change={next => setKey(key, next)} /></span>)}
        {SYMBOL_ROW.slice(3).map(key => {
          const field = everyField.find(item => item.key === key);
          return field && <StudySettingField key={key} field={field} value={options[key] ?? field.initial}
            change={value => setKey(key, value)} />;
        })}
      </FieldMenu></span>
    </label>;
  }
  function renderGroups(pick: (title: string) => boolean) {
    return CHART_APPEARANCE_GROUPS.filter(group => (looking || group.tab === tab) && pick(group.title)).map(group => {
      const only = appearanceGroupTypes(group);
      if (only && !only.includes(settings.type)) return null;
      if (group.title === 'Extended hours' && !sessions) return null;
      const fields = group.fields.filter(field => {
        if (!supportedField(field.key)) return false;
        if (field.key.startsWith('calendar') && gridMode !== 'calendar') return false;
        if ((field.key === 'horizontalStyle' || field.key === 'verticalStyle') && gridMode === 'calendar') return false;
        // Na busca cada campo volta a ter a sua linha, para nada ficar escondido dentro de outra.
        if (!looking && (merged.has(field.key) || field.key === 'gridColor' && gridMode === 'calendar')) return false;
        if (!looking && EVENT_ROW.includes(field.key)) return field.key === EVENT_ROW[0];
        if (!looking && SYMBOL_ROW.includes(field.key)) return field.key === SYMBOL_ROW[0];
        return !looking || `${group.title} ${field.label}`.toLowerCase().includes(looking);
      });
      const extras = sectionExtras(group.title);
      if (!fields.length && !extras.length) return null;
      const section = appearanceGroupApply(group);
      const applyLabel = `Apply ${group.title.toLowerCase()} to all charts on this dashboard`;
      // A secao recolhe e reabre ao clicar no titulo, como no Lab; durante a busca fica sempre aberta.
      const open = !!looking || !closed.includes(group.title);
      return <section key={group.title} aria-label={group.title}>
        <h3>
          <button type="button" className="chart-section-title" aria-expanded={open}
            onClick={() => setClosed(current => current.includes(group.title)
              ? current.filter(title => title !== group.title) : [...current, group.title])}>
            <span className="chart-section-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>{group.title}</button>
          {section && applyToDashboard && <button type="button" className="chart-section-apply"
            aria-label={applyLabel} title={applyLabel} onClick={() => applyToDashboard(section)}>⧉</button>}
        </h3>
        <div hidden={!open}>
        {extras}
        {fields.map(field => {
          const fallback = field.key === 'barUp' || field.key === 'priceStrokeColor' ? appearance.up : field.key === 'barDown' ? appearance.down :
            field.key === 'gridMode' && !appearance.grid ? 'none' :
            field.key === 'crosshairMode' && !appearance.crosshair ? 'hidden' :
            ['dataOpen', 'dataHigh', 'dataLow', 'dataClose'].includes(field.key) ? appearance.showOhlc :
            field.key === 'dataVolume' ? appearance.showVolume : undefined;
          if (!looking && field.key === EVENT_ROW[0]) return eventsRow();
          if (!looking && field.key === SYMBOL_ROW[0]) return symbolRow();
          const row = <StudySettingField key={field.key} field={field} value={options[field.key] ?? fallback}
            target={target === field.key}
            before={!looking && field.key.startsWith('calendar') ? companions(field.key) : undefined}
            after={looking || field.key.startsWith('calendar') ? undefined : companions(field.key)}
            change={value => change(current => ({ ...current, appearance: { ...current.appearance,
              advanced: { ...current.appearance.advanced, [field.key]: value } } }))} />;
          // Placement vem antes de Alignment, como no Lab.
          if (field.key !== 'watermarkAlign' || looking && !matches('Placement', 'Display')) return row;
          return <Fragment key={field.key}>{placementRow()}{row}</Fragment>;
        })}
        </div>
      </section>;
    });
  }
  const dataBoxSection = matches('Data box', 'Display') && <section aria-label="Data box fields">
    <h3>Data Box</h3>
    {dataBox.map(({ field, show }, index) => <div className="chart-data-box-field" key={field}>
      <label><Switch label={field} on={show} change={checked =>
        setAppearance('dataBox', dataBox.map(item => item.field === field ? { field, show: checked } : item))} />{field}</label>
      {([-1, 1] as const).map(direction => <button key={direction} type="button" disabled={!dataBox[index + direction]}
        aria-label={`Move ${field} ${direction === -1 ? 'up' : 'down'}`} onClick={() => {
          const next = [...dataBox];
          const destination = index + direction;
          [next[index], next[destination]] = [next[destination], next[index]];
          setAppearance('dataBox', next);
        }}>{direction === -1 ? '↑' : '↓'}</button>)}
    </div>)}
    <button type="button" onClick={() => setAppearance('dataBox', defaultDataBox())}>Restore Data Box defaults</button>
  </section>;
  const syncSection = setSync && <section aria-label="Sync in dashboard" hidden={!matches('Sync in dashboard', 'Display') &&
    !SYNC_FIELDS.some(([, label]) => matches(label, 'Display'))}>
    <h3>Sync in dashboard</h3>
    <p className="chart-menu-empty">Charts on this dashboard already share the selected symbol.</p>
    {SYNC_FIELDS.filter(([, label]) => matches('Sync in dashboard', 'Display') || matches(label, 'Display')).map(([key, label]) =>
      <label className="chart-field" key={key}>{label}<Switch label={label} on={syncSettings?.[key] === true}
        change={on => setSync(key, on)} /></label>)}
  </section>;
  return <ActionMenu anchor={anchor} centerIn={point ? anchor : undefined} dismissOnAnchor={!!point}
    label="Chart settings" dialog alignEnd onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head">
      <div className="chart-settings-search">
        <input type="search" aria-label={tab === 'Data Bar' ? 'Search data points' : 'Search chart settings'}
          placeholder="Search"
          value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <nav className="chart-menu-tabs" aria-label="Chart settings tabs">
        {SETTINGS_TABS.map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => { setTab(name); setQuery(''); setReset(false); }}>{name}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body">
      {tab !== 'Wings' && matches('Chart mode Static Interactive', 'Chart') && <label className="chart-field">Chart mode
        <select value={settings.staticMode ? 'static' : 'interactive'} onChange={event => {
          const staticMode = event.target.value === 'static';
          change(current => ({ ...current, staticMode: staticMode || undefined, staticRange: undefined }));
        }}><option value="interactive">Interactive</option><option value="static">Static</option></select>
      </label>}
      {showStaticMargin && <StudySettingField field={{ type: 'number', key: 'staticRightMargin', label: 'Right margin (bars)',
        min: 0, max: MAX_STATIC_MARGIN, step: 1, initial: 0 }} value={settings.staticRightMargin}
        change={value => change(current => ({ ...current, staticRightMargin: Number(value) }))} />}
      {tab === 'Wings' && wingSettings}
      {tab === 'Data Bar' && <DataBarSettings bar={appearance.dataBar ?? DEFAULT_DATA_BAR} query={query}
        symbol={symbol} fundamentals={fundamentals} localValues={localValues} clearSearch={() => setQuery('')}
        update={patch => change(current => ({ ...current, appearance: {
          ...current.appearance, dataBar: patch(current.appearance.dataBar ?? DEFAULT_DATA_BAR),
        } }))} />}
      {tab === 'Wings' ? null : looking ? <div className="chart-settings-results">
        {results.map(result => <button key={result.section + result.key} type="button"
          onClick={() => goTo(result)}>{result.label} · {result.section}</button>)}
        {!results.length && !showStaticMargin && !matches('Chart mode Static Interactive', 'Chart') && <p className="chart-menu-empty">No results found</p>}
      </div> : <>
        {renderGroups(title => !AFTER_DATA_BOX.includes(title))}
        {dataBoxSection}
        {renderGroups(title => title === 'Localization')}
        {syncSection}
        {renderGroups(title => AFTER_SYNC.includes(title))}
      </>}
      {tab !== 'Data Bar' && tab !== 'Wings' && !looking && applyToDashboard && <button type="button"
        title="Apply every setting of this chart to all charts on this dashboard."
        onClick={() => applyToDashboard()}>Apply All</button>}
      {tab !== 'Data Bar' && tab !== 'Wings' && !looking && (reset ? <div role="group" aria-label="Confirm reset">
        <p className="chart-menu-empty">Restore the default {tab.toLowerCase()} settings?</p>
        <button type="button" onClick={resetTab}>Confirm reset</button>
        <button type="button" onClick={() => setReset(false)}>Cancel</button>
      </div> : <button type="button" onClick={() => setReset(true)}>Reset {tab} to Defaults</button>)}
    </div>
  </ActionMenu>;
}

const drawingShort: Record<ToolId, string> = {
  trendline: 'TL', extendedLine: 'XL', ray: 'RAY', infoLine: 'IL', horizontalLine: 'HL', horizontalRay: 'HR', verticalLine: 'VL',
  crossLine: 'CL', parallelChannel: 'PC', flatTopBottom: 'FT', fibChannel: 'FC', fibRetracement: 'FR', rectangle: 'RC',
  arrow: 'AR', text: 'T', measure: 'MS', priceRange: 'PR', dateRange: 'DR',
};

export function drawingShortcuts(select: (tool: ToolId) => void): Shortcut[] {
  return TOOL_IDS.map(id => ({ key: 'drawing:' + id, label: TOOLS[id].name, short: drawingShort[id], icon: DRAWING_ICONS[id], activate: () => select(id) }));
}
