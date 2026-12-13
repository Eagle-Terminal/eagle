import { Switch } from './StudyFields.tsx';
import { useState } from 'react';
import { dataBarSections, dataPointLabel, MAX_DATA_RULES, ruleOperators } from './chartDataBar.ts';
import { MetricCatalogPicker } from '../metrics/MetricCatalogPicker.tsx';
import { metricSections } from '../metrics/metricSections.ts';
import type { Fundamentals } from '../metrics/metricSections.ts';
import { normalizeSearch } from '../dashboard/SearchField.tsx';
import type { ChartDataBar, DataPoint, DataPointStyle, DataRule } from './chartDataBar.ts';

function ColorSetting({ label, value, set }: { label: string; value?: string; set: (value?: string) => void }) {
  return <div className="chart-field">
    <label>{label} <input type="color" value={value ?? (label.endsWith('background') ? '#080808' : '#eaeaea')}
      onChange={event => set(event.currentTarget.value)} /></label>
    <button type="button" aria-label={'Reset ' + label} disabled={!value} onClick={() => set()}>Default</button>
  </div>;
}

export function DataBarSettings({ bar, query, update, symbol, fundamentals, localValues, clearSearch }: {
  symbol: string | null; fundamentals?: Fundamentals; localValues?: ReadonlySet<string>; clearSearch: () => void;
  bar: ChartDataBar; query: string; update: (patch: (current: ChartDataBar) => ChartDataBar) => void;
}) {
  const [dragged, setDragged] = useState<DataPoint>();
  const [closed, setClosed] = useState<string[]>([...metricSections]);
  const search = normalizeSearch(query);
  const toggle = (id: DataPoint) => update(current => ({ ...current, selected: current.selected.includes(id) ?
    current.selected.filter(item => item !== id) : [...current.selected, id] }));
  const reorder = (id: DataPoint, target: DataPoint) => update(current => {
    const from = current.selected.indexOf(id);
    const to = current.selected.indexOf(target);
    if (from < 0 || to < 0 || from === to) return current;
    const selected = [...current.selected];
    selected.splice(from, 1);
    selected.splice(to, 0, id);
    return { ...current, selected };
  });
  const stylePoint = (id: DataPoint, patch: (style: DataPointStyle) => DataPointStyle) => update(current => ({
    ...current, styles: { ...current.styles, [id]: patch(current.styles?.[id] ?? {}) },
  }));
  const editRule = (id: DataPoint, index: number, patch: Partial<DataRule>) =>
    stylePoint(id, style => ({ ...style, rules: style.rules?.map((rule, i) => i === index ? { ...rule, ...patch } : rule) }));
  return <>
    <label className="chart-field">Show Data Bar<Switch label="Show Data Bar" on={bar.show}
      change={show => update(current => ({ ...current, show }))} /></label>
    <section aria-label="Selected data points">
      <h3>Selected data points ({bar.selected.length})</h3>
      {!bar.selected.length && <p className="chart-menu-empty">Choose metrics to show above the OHLC legend.</p>}
      {bar.selected.map((id, index) => {
        const label = dataPointLabel(id);
        const style = bar.styles?.[id] ?? {};
        const rules = style.rules ?? [];
        return <div className="chart-data-point-card" key={id} onDragOver={event => { if (dragged) event.preventDefault(); }}
          onDrop={event => { event.preventDefault(); if (dragged) reorder(dragged, id); setDragged(undefined); }}>
          <div className="chart-data-point-heading">
            <button type="button" draggable aria-label={'Reorder ' + label} title="Drag or use ↑ and ↓" onDragStart={event => {
              event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; setDragged(id);
            }} onDragEnd={() => setDragged(undefined)} onKeyDown={event => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault(); event.stopPropagation();
              const target = bar.selected[index + (event.key === 'ArrowUp' ? -1 : 1)];
              if (target) reorder(id, target);
            }}>⠿</button>
            <strong>{label}</strong>
            <button type="button" aria-label={'Remove ' + label + ' from Data Bar'} onClick={() => toggle(id)}>×</button>
          </div>
          <label className="chart-field">Custom name <input aria-label={'Custom name for ' + label}
            key={style.label} defaultValue={style.label ?? ''} maxLength={70} placeholder={label}
            onBlur={event => { const name = event.currentTarget.value.trim(); if (name !== (style.label ?? '')) stylePoint(id, current => ({ ...current, label: name })); }}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} /></label>
          <details>
            <summary>Customize</summary>
            <ColorSetting label={label + ' text'} value={style.text} set={text => stylePoint(id, current => ({ ...current, text }))} />
            <ColorSetting label={label + ' background'} value={style.background} set={background => stylePoint(id, current => ({ ...current, background }))} />
            <div className="chart-field">Conditional formatting
              <button type="button" disabled={rules.length >= MAX_DATA_RULES} aria-label={'Add rule for ' + label}
                onClick={() => stylePoint(id, current => {
                  const rules = current.rules ?? [];
                  return rules.length >= MAX_DATA_RULES ? current : { ...current, rules: [...rules, { operator: '>', value: '' }] };
                })}>Add rule ({rules.length}/{MAX_DATA_RULES})</button>
            </div>
            {rules.map((rule, ruleIndex) => {
              const name = `${label} rule ${ruleIndex + 1}`;
              return <div className="chart-data-point-rule" key={ruleIndex}>
                <div className="chart-data-point-heading">
                  <select aria-label={name + ' operator'} value={rule.operator}
                    onChange={event => editRule(id, ruleIndex, { operator: event.currentTarget.value as DataRule['operator'] })}>
                    {ruleOperators.map(operator => <option key={operator}>{operator}</option>)}
                  </select>
                  <input aria-label={name + ' value'} value={rule.value} placeholder="0 or 1M" maxLength={32}
                    onChange={event => editRule(id, ruleIndex, { value: event.currentTarget.value })} />
                  <button type="button" aria-label={'Remove ' + name} onClick={() => stylePoint(id, current =>
                    ({ ...current, rules: current.rules?.filter((_, i) => ruleIndex !== i) }))}>×</button>
                </div>
                <ColorSetting label={name + ' text'} value={rule.text} set={text => editRule(id, ruleIndex, { text })} />
                <ColorSetting label={name + ' background'} value={rule.background} set={background => editRule(id, ruleIndex, { background })} />
              </div>;
            })}
            {rules.length > 1 && <p className="chart-menu-empty">The first matching rule applies.</p>}
          </details>
        </div>;
      })}
    </section>
    <section aria-label="Data point categories">
      <h3>Categories</h3>
      <MetricCatalogPicker symbol={symbol} fundamentals={fundamentals} sections={dataBarSections}
        search={search} closed={closed} visible={new Set(bar.selected)} onChoose={toggle}
        localValues={localValues} emptyMessage="No data points found."
        toggle={name => {
          if (search) clearSearch();
          else setClosed(current => current.includes(name) ? current.filter(group => group !== name) : [...current, name]);
        }}
        renderOption={(field, added, choose) => <label key={field.key} className="chart-field" title={field.metric?.logic}>
          {field.label}<Switch label={field.label} on={added} change={choose} />
        </label>} />
    </section>
    <button type="button" disabled={!bar.selected.length} onClick={() => update(current => ({ ...current, selected: [] }))}>Clear Data Bar</button>
  </>;
}
