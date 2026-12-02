import { useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { INDICATORS, TIMEFRAMES, indicatorLabel, newIndicator, studyIntervals } from './chartSettings.ts';
import type { Indicator, IndicatorDefaults, IndicatorOutput, Timeframe } from './chartSettings.ts';
import { KmaFields, PeriodInput, RsFields, RsStyleFields, StudySettingField } from './StudyFields.tsx';
import { guppyGroups, indicatorFields, studyFieldTab, technicalDefinition } from './technicalCatalog.ts';

const tabs = ['Inputs', 'Style', 'Visibility'] as const;

export function IndicatorMenu({ anchor, indicator, defaults, onClose, change, replace, save, clear, remove }: {
  anchor: HTMLElement;
  indicator: Indicator;
  defaults?: IndicatorDefaults;
  onClose: () => void;
  change: (changes: Partial<Indicator>) => void;
  replace: (value: Indicator) => void;
  save: () => void;
  clear: () => void;
  remove: () => void;
}) {
  const [tab, setTab] = useState<typeof tabs[number]>('Inputs');
  const [showDefaults, setShowDefaults] = useState(false);
  const { kind, id } = indicator;
  const study = technicalDefinition(kind);
  const output = indicator.outputs ?? {};
  const intervals = studyIntervals(kind);
  const visible = indicator.visibleOn ?? intervals;
  const singleAverage = kind === 'sma' || kind === 'ema';
  const hasSeries = !['atrMultiple', 'priceLabels', 'sessionProfile', 'candlePatterns', 'breakouts'].includes(kind);
  const hasValues = hasSeries || kind === 'sessionProfile';
  const hasColor = !['kma', 'yearhl', 'guppy', 'supertrend', 'sessionProfile', 'priceLabels', 'candlePatterns', 'breakouts'].includes(kind);
  const hasWidth = hasSeries;
  const setOutput = (value: Partial<IndicatorOutput>) => change({ outputs: { ...output, ...value } });
  const fields = indicatorFields(kind).filter(field => studyFieldTab(kind, field) === tab);
  const genericFields = fields.map(field => {
    const group = kind === 'guppy' && guppyGroups.find(group => field.key.startsWith(group.key + 'Color'));
    const value = indicator.study?.[field.key] ?? (group ? indicator.study?.[group.key] : undefined);
    return <StudySettingField key={field.key} field={field} value={value}
      change={next => change({ study: { ...indicator.study, [field.key]: next } })} />;
  });

  function setVisibility(next: Timeframe[]) {
    change({ visibleOn: next.length === intervals.length ? undefined : next });
  }

  return <ActionMenu anchor={anchor} label={`${indicatorLabel(indicator)} settings`} dialog onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head indicator-settings-head">
      <h3>{INDICATORS.find(item => item.id === kind)?.name}</h3>
      <nav className="chart-menu-tabs" role="tablist" aria-label="Indicator settings tabs">
        {tabs.map(name => <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body" role="tabpanel" aria-label={tab}>
      {tab === 'Inputs' && <>
        {study?.intradayOnly && <p className="chart-menu-empty">Available on the 5-minute chart.</p>}
        {singleAverage && <label className="chart-field">Period
          <PeriodInput period={indicator.period} onChange={period => change({ period })} />
        </label>}
        {genericFields}
        {indicator.kma && <KmaFields settings={indicator.kma} change={kma => change({ kma })} />}
        {indicator.rs && <RsFields settings={indicator.rs} change={rs => change({ rs })} />}
        {!fields.length && !singleAverage && !indicator.kma && !indicator.rs &&
          <p className="chart-menu-empty">This indicator uses the current chart interval.</p>}
      </>}
      {tab === 'Style' && <>
        {hasColor && <label className="chart-field">{indicator.rs ? 'Above MA 1' : kind === 'volume' ? 'Single-color bars' : 'Color'}
          <input type="color" value={indicator.color} onChange={event => change({ color: event.target.value })} />
        </label>}
        {hasWidth && <label className="chart-field">Line width<select value={indicator.width} onChange={event => change({ width: Number(event.target.value) })}>
          {[1, 2, 3, 4, 5].map(width => <option key={width}>{width}</option>)}
        </select></label>}
        {kind === 'volume' && <label className="chart-field">Color by bar
          <input type="checkbox" checked={indicator.colorByBar} onChange={event => change({ colorByBar: event.target.checked })} />
        </label>}
        {singleAverage && <label className="chart-field">Behind Price
          <input type="checkbox" checked={indicator.behindPrice} onChange={event => change({ behindPrice: event.target.checked })} />
        </label>}
        {genericFields}
        {indicator.rs && <RsStyleFields settings={indicator.rs} change={rs => change({ rs })} />}
        <section aria-label="Indicator outputs">
          <h3>Outputs</h3>
          {hasValues && <>
            <label className="chart-field">Legend values<input type="checkbox" checked={output.legendValues ?? kind === 'sessionProfile'}
              onChange={event => setOutput({ legendValues: event.target.checked })} /></label>
            <label className="chart-field">Data Box<input type="checkbox" checked={output.dataBox ?? false}
              onChange={event => setOutput({ dataBox: event.target.checked })} /></label>
            <label className="chart-field">Precision<select value={output.precision ?? -1}
              onChange={event => setOutput({ precision: Number(event.target.value) })}>
              <option value={-1}>Default</option>
              {[0, 1, 2, 3, 4].map(precision => <option key={precision}>{precision}</option>)}
            </select></label>
          </>}
          <label className="chart-field">Hide inputs in legend<input type="checkbox" checked={output.hideInputs ?? !singleAverage}
            onChange={event => setOutput({ hideInputs: event.target.checked })} /></label>
          {indicator.kma ? <label className="chart-field">Price axis badges<input type="checkbox" checked={indicator.kma.axisBadges}
            onChange={event => { if (indicator.kma) change({ kma: { ...indicator.kma, axisBadges: event.target.checked } }); }} /></label>
            : hasSeries && kind !== 'guppy' && <label className="chart-field">Price axis badges
              <select value={output.axisBadges === undefined ? 'default' : output.axisBadges ? 'on' : 'off'}
                onChange={event => {
                  const value = event.target.value;
                  if (value === 'default') {
                    const { axisBadges: _, ...rest } = output;
                    change({ outputs: rest });
                  } else setOutput({ axisBadges: value === 'on' });
                }}><option value="default">Default</option><option value="on">On</option><option value="off">Off</option></select>
            </label>}
          {hasSeries && <label className="chart-field">Line style<select value={output.lineStyle ?? 'default'}
            onChange={event => setOutput({ lineStyle: event.target.value as IndicatorOutput['lineStyle'] })}>
            <option value="default">Default</option>
            {['solid', 'dashed', 'dotted'].map(lineStyle => <option key={lineStyle}>{lineStyle}</option>)}
          </select></label>}
        </section>
      </>}
      {tab === 'Visibility' && <>
        <label className="chart-field">All supported timeframes
          <input type="checkbox" checked={visible.length === intervals.length} onChange={event => setVisibility(event.target.checked ? intervals : [])} />
        </label>
        {TIMEFRAMES.map(({ id, name }) => <label key={id} className="chart-field">{name}
          <input type="checkbox" disabled={!intervals.includes(id)} checked={visible.includes(id)}
            onChange={event => setVisibility(event.target.checked ? [...visible, id] : visible.filter(item => item !== id))} />
        </label>)}
      </>}
      <div className="indicator-settings-footer">
        <button type="button" aria-expanded={showDefaults} onClick={() => setShowDefaults(current => !current)}>Defaults</button>
        {showDefaults && <div role="group" aria-label="Indicator defaults" className="indicator-defaults">
          <button type="button" onClick={() => { replace(newIndicator(kind, id)); setShowDefaults(false); }}>Reset to factory</button>
          <button type="button" onClick={() => { save(); setShowDefaults(false); }}>Save as default</button>
          <button type="button" disabled={!defaults} onClick={() => {
            if (defaults) replace({ ...structuredClone(defaults), id, kind });
            setShowDefaults(false);
          }}>Load saved default</button>
          <button type="button" disabled={!defaults} onClick={() => { clear(); setShowDefaults(false); }}>Clear saved default</button>
        </div>}
        <button type="button" className="menu-delete" onClick={remove}>Remove indicator</button>
      </div>
    </div>
  </ActionMenu>;
}
