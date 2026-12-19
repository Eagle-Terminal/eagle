import { useId, useMemo, useRef, useState } from 'react';
import { INDICATORS } from '../chart/chartSettings.ts';
import { technicalDefinition } from '../chart/technicalCatalog.ts';
import { panelSections } from '../metrics/metricSections.ts';
import { baseWatchMetrics, canUseWatchSource, watchSourceKey } from './marketData.ts';
import type { MarketData, WatchScreen, WatchSource } from './marketData.ts';
import { fundamentalGroupFields } from './marketHistory.ts';
import { filterMetricGroups, METRIC_GROUPS, MetricGroup } from './MetricGroups.tsx';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { canScanIndicator, SCAN_OPERATORS, validScanField, validScanRule } from './watchScreenRules.ts';
import type { ScanField, ScanOperator, ScanRule } from './watchScreenRules.ts';

type Choice = { id: ScanField; name: string; short?: string; search?: string; disabled?: boolean };
type ChoiceGroup = { name: string; fields: Choice[] };
type Draft = ScanRule & { id: string };
const categories = ['Metrics', 'Indicators'] as const;

const metricNames: Record<string, string> = {
  PRICE: 'Price', MA200: '200-day Simple Moving Average', ADR: 'Average Daily Range (ADR)',
  ATR: 'Average True Range (ATR)', RS: 'Relative Strength', PCT_D: 'Price % Change Today',
  PCT_WTD: 'Price % Change This Week', MARKET_CAP: 'Market Cap', DIVIDEND_YIELD: 'Dividend Yield',
  RS_COMPOSITE: 'RS Composite 1D', RS_EPS: 'RS EPS 1D', BARS_D: 'Bars 1D', BARS_W: 'Bars 1W',
  ADR_VS_LOD: 'ADR vs LOD', VOLUME: 'Volume',
};

const metricChoice = (id: string): Choice => ({
  id: `metric:${id}`, name: Object.hasOwn(metricNames, id) ? metricNames[id] : id, short: id,
  search: id === 'MA200' ? 'SMA 200' : undefined,
});
const basics = [
  ['EPS'], ['RS', 'RS_COMPOSITE', 'RS_EPS'], ['DIVIDEND_YIELD'], [], ['MARKET_CAP'],
];

function scanGroups(data: MarketData): ChoiceGroup[] {
  const available = new Set(baseWatchMetrics as readonly string[]);
  for (const metrics of Object.values(data.watchMetrics ?? {})) {
    for (const key of Object.keys(metrics)) if (validScanField(`metric:${key}`)) available.add(key);
  }

  return [
    ...METRIC_GROUPS.map((name, index) => ({
      name,
      fields: [
        ...basics[index].filter(id => available.delete(id)).map(metricChoice),
        ...(fundamentalGroupFields[index - 1] ?? []).filter(metric => metric !== 'Ex-Div Date' && metric !== 'Dividend Yield')
          .map((metric): Choice => ({ id: `fundamental:${metric}`, name: metric })),
      ],
    })),
    { name: 'Price and volume', fields: Array.from(available, metricChoice) },
    ...panelSections.map(({ name, families }): ChoiceGroup => ({
      name,
      fields: families.flatMap(({ fields }) => fields.flatMap(field => field.metric ? [{
        id: `metric:${field.key}`, name: field.label, short: field.key, search: field.search,
      }] : [])),
    })),
    { name: 'Saved metrics', fields: Object.keys(data.customWatchMetrics ?? {}).map(metricChoice) },
    { name: 'Indicators', fields: INDICATORS.map(({ id, name, short }): Choice => ({
      id: `indicator:${id}`, name, short, disabled: !canScanIndicator(id) || technicalDefinition(id)?.intradayOnly,
    })) },
  ].filter(group => group.fields.length);
}

const rowId = () => crypto.randomUUID();

export function WatchScreener({ data, target, screen, onSave, onClose }: {
  data: MarketData; target: WatchSource; screen?: WatchScreen;
  onSave: (screen?: WatchScreen) => void; onClose: () => void;
}) {
  const [source, setSource] = useState(screen?.source ? watchSourceKey(screen.source) : '');
  const [rules, setRules] = useState<Draft[]>(() => (screen?.rules ?? (screen?.condition ?
    [{ mode: 'code', value: screen.condition } as const] : [])).map(rule => ({ ...rule, id: rowId() })));
  const [picking, setPicking] = useState(false);
  const [category, setCategory] = useState<(typeof categories)[number]>('Metrics');
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const pickerId = useId();
  const picker = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => scanGroups(data), [data]);
  const choices = useMemo(() => new Map(groups.flatMap(group => group.fields.map(field => [field.id, field] as const))), [groups]);
  const term = normalizeSearch(query);
  const showSmaPreset = category === 'Metrics' && 'price above sma 200 day 200-day moving average ma200'.includes(term);
  const shown = filterMetricGroups(groups, (field, group) =>
    field.id.startsWith('indicator:') === (category === 'Indicators') &&
    normalizeSearch([field.name, field.short, field.search, group].join(' ')).includes(term));
  const options = [
    ...data.lists.map(list => ({ kind: 'list' as const, id: list.id, label: list.name })),
    ...data.folders.map(folder => ({ kind: 'folder' as const, id: folder.id, label: `📁 ${folder.name}` })),
  ].filter(item => canUseWatchSource(data, target, item));
  const selectedSource = options.find(item => watchSourceKey(item) === source);
  const canApply = rules.every(validScanRule) && (!source || !!selectedSource);

  function add(rule: ScanRule) {
    setRules(current => [...current, { ...rule, id: rowId() }]);
    setPicking(false);
    picker.current?.focus({ preventScroll: true });
  }

  function edit(rule: Draft) {
    setRules(current => current.map(item => item.id === rule.id ? rule : item));
  }

  return <form className="market-popup-editor market-screener-form" aria-label="Configure Screener" onSubmit={event => {
    event.preventDefault();
    if (!canApply) return;
    onSave({
      source: selectedSource && { kind: selectedSource.kind, id: selectedSource.id },
      rules: rules.map(({ id: _, ...rule }) => ({ ...rule, value: rule.value.trim() })),
    });
  }}>
    <div className="market-screener-content">
      <label>Universe
        <select aria-label="Screener universe" value={source} onChange={event => setSource(event.target.value)}>
          <option value="">Current assets</option>
          {source && !selectedSource && <option value={source} disabled>Universe unavailable</option>}
          {options.map(item => <option key={watchSourceKey(item)} value={watchSourceKey(item)}>{item.label}</option>)}
        </select>
      </label>
      <div className="market-screener-picker">
        <span>Metrics &amp; Indicators</span>
        <button ref={picker} type="button" className="market-screener-trigger" aria-label="Select metric or indicator"
          aria-haspopup="menu" aria-expanded={picking} aria-controls={picking ? pickerId : undefined}
          onClick={() => { setPicking(!picking); setQuery(''); }}>
          Select metric or indicator
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4" /></svg>
        </button>
        {picking && <div id={pickerId} className="market-screener-pick-list" onKeyDown={event => {
          if (event.key === 'Enter' && event.target === search.current) event.preventDefault();
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          setPicking(false);
          picker.current?.focus({ preventScroll: true });
        }}>
          <div className="picker-header">
            <div className="folder-list picker-favorites" role="group" aria-label="Screener categories">
              {categories.map((name, index) => <span className="folder-choice" key={name}>
                {index > 0 && <span className="folder-dot" aria-hidden="true">•</span>}
                <button type="button" className={`folder-link${category === name ? ' is-selected' : ''}`}
                  aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>
              </span>)}
            </div>
            <SearchField inputRef={search} label="Search metrics and indicators" placeholder="Search"
              value={query} onChange={setQuery} />
          </div>
          <div className="market-screener-groups" role="menu" aria-label="Metrics and indicators">
            {showSmaPreset && <button type="button" role="menuitem" onClick={() =>
              add({ field: 'metric:PRICE', operator: '>', mode: 'metric', value: 'metric:MA200' })}>Price above SMA 200</button>}
            {shown.map(({ name, fields }) => {
              const items = fields.map(field => <button key={field.id} type="button" role="menuitem" disabled={field.disabled}
                title={field.disabled ? 'Requires a chart context' : undefined} onClick={() => add({ field: field.id, operator: '>', mode: 'value', value: '' })}>
                {field.name}
              </button>);
              if (category === 'Indicators') return items;
              const expanded = !!term || !closed.includes(name);
              return <MetricGroup key={name} name={name} expanded={expanded} tabIndex={0} toggle={() => setClosed(current =>
                current.includes(name) ? current.filter(group => group !== name) : [...current, name])}>
                {items}
              </MetricGroup>;
            })}
            {!shown.length && !showSmaPreset && <p className="empty-list">No results.</p>}
          </div>
        </div>}
      </div>
      {rules.map((rule, index) => {
        const field = rule.field && choices.get(rule.field);
        const short = rule.field ? field?.short ?? field?.name ?? rule.field.slice(rule.field.indexOf(':') + 1) : 'Formula';
        const position = index + 1;
        const custom = rule.mode === 'code' || rule.mode === 'calculation';
        return <div key={rule.id} className="market-screener-rule" role="group" aria-label={`Rule ${position}: ${short}`}>
          <strong title={field ? field.name : short}>{short}</strong>
          {rule.field && <>
            <select aria-label={`Operator for rule ${position}`} value={rule.operator}
              onChange={event => edit({ ...rule, operator: event.target.value as ScanOperator })}>
              {SCAN_OPERATORS.map(op => <option key={op}>{op}</option>)}
            </select>
            <select aria-label={`Compare rule ${position} with`} value={rule.mode === 'metric' ? rule.value : rule.mode} onChange={event => {
              const value = event.target.value;
              edit({ ...rule, mode: validScanField(value) ? 'metric' : value as 'value' | 'calculation' | 'code',
                value: validScanField(value) ? value : '' });
            }}>
              <option value="value">Value</option>
              <option value="calculation">Calculation</option>
              <option value="code">Code</option>
              {rule.mode === 'metric' && !choices.has(rule.value as ScanField) &&
                <option value={rule.value} disabled>{rule.value.slice(rule.value.indexOf(':') + 1)}</option>}
              {groups.map(group => <optgroup key={group.name} label={group.name}>
                {group.fields.map(item => <option key={item.id} value={item.id} disabled={item.disabled}>{item.name}</option>)}
              </optgroup>)}
            </select>
          </>}
          <button type="button" className="market-screener-remove" aria-label={`Remove rule ${position}`}
            onClick={() => setRules(current => current.filter(item => item.id !== rule.id))}>×</button>
          {rule.mode !== 'metric' && <div className="market-screener-rule-value">
            {rule.mode === 'code' ? <textarea aria-label={`Code for rule ${position}`} rows={2} maxLength={240}
              value={rule.value} placeholder={rule.field ? 'return VALUE > PRICE;' : 'return PRICE > MA200;'}
              onChange={event => edit({ ...rule, value: event.target.value })} /> :
              <input type={custom ? 'text' : 'number'} step={custom ? undefined : 'any'} maxLength={240}
                aria-label={`${custom ? 'Calculation' : 'Value'} for rule ${position}`} value={rule.value}
                placeholder={custom ? 'PRICE * 0.95' : 'Value'} onChange={event => edit({ ...rule, value: event.target.value })} />}
            {rule.value.trim() && !validScanRule(rule) && <small role="alert">Invalid {custom ? 'formula' : 'value'}.</small>}
          </div>}
        </div>;
      })}
    </div>
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={!canApply}>Apply</button>
      {screen && <button type="button" onClick={() => onSave()}>Clear</button>}
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}
