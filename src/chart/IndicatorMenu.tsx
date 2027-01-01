import { isIntraday } from './timeframes.ts';
import { Component, lazy, Suspense, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { ColorField } from './ColorPicker.tsx';
import { INDICATORS, indicatorLabel, indicatorShowsLegendValues, newBuilderIndicator, newIndicator, studyIntervals } from './chartSettings.ts';
import type { Indicator, IndicatorDefaults, IndicatorOutput, Timeframe } from './chartSettings.ts';
import { hasIntervalInUnit, resolveIndicatorVisibility, visibilityLimits, visibilityUnits } from './indicatorVisibility.ts';
import type { VisibilityRange, VisibilityUnit } from './indicatorVisibility.ts';
import { KmaFields, PeriodInput, RsFields, RsStyleFields, StudySettingField, Switch } from './StudyFields.tsx';
import { guppyGroups, indicatorFields, seriesOverlayHasLayer, studyFieldTab, technicalDefinition } from './technicalCatalog.ts';
import type { StudyOutput } from './technicalStudies.ts';

const calculationControls = new Set([
  'sma', 'ema', 'wma', 'yearhl', 'rsi', 'macd', 'bb', 'atr', 'vwap', 'volume', 'guppy',
  'stochastic', 'adr', 'evol', 'rsline', 'atrMultiple', 'priceLabels',
]);

const tabs = ['Inputs', 'Style', 'Visibility'] as const;
type IndicatorMenuProps = {
  anchor: HTMLElement;
  point?: { x: number; y: number };
  indicator: Indicator;
  timeframe: Timeframe;
  defaults?: IndicatorDefaults;
  onClose: () => void;
  change: (changes: Partial<Indicator>) => void;
  replace: (value: Indicator) => void;
  save: () => void;
  clear: () => void;
  remove: () => void;
  chooseRange?: () => void;
  builderSource?: string;
  builderResult?: { overlay?: boolean; output?: StudyOutput };
};

// A failed settings render or lazy import must leave the chart mounted. A
// retry remounts just the menu, including a fresh lazy loader for its inputs.
export class IndicatorMenu extends Component<IndicatorMenuProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return <IndicatorSettings {...this.props} />;
    return <div className="action-menu" role="alert" style={{ top: '25%', left: '50%', transform: 'translateX(-50%)' }}>
      <p className="chart-menu-empty">Could not open indicator settings.</p>
      <button type="button" onClick={() => this.setState({ failed: false })}>Retry</button>
      <button type="button" onClick={this.props.onClose}>Close</button>
    </div>;
  }
}

function IndicatorSettings({ anchor, point, indicator, timeframe, defaults, onClose, change, replace, save, clear, remove, chooseRange,
  builderSource, builderResult }: IndicatorMenuProps) {
  const [BuilderInputs] = useState(() => lazy(() => import('./BuilderInputs.tsx')));
  const [tab, setTab] = useState<typeof tabs[number]>('Inputs');
  const [showDefaults, setShowDefaults] = useState(false);
  const { kind, id, builder } = indicator;
  const authored = builderResult?.output?.lines[0]?.options;
  const color = builder?.overrideColor ? indicator.color : authored?.color ?? indicator.color;
  const width = builder?.overrideWidth ? indicator.width : authored?.lineWidth ?? indicator.width;
  const study = technicalDefinition(kind);
  const output = indicator.outputs ?? {};
  const intervals = studyIntervals(kind);
  const visibility = resolveIndicatorVisibility(indicator.visibility, indicator.visibleOn);
  const showsCalculation = calculationControls.has(kind);
  const singleAverage = kind === 'sma' || kind === 'ema';
  const profile = ['sessionProfile', 'visibleProfile', 'fixedProfile'].includes(kind);
  const referenceLines = ['standardPivots', 'openingRange', 'levels', 'baseCount'].includes(kind);
  const hasSeries = !profile && !referenceLines && !['atrMultiple', 'priceLabels', 'candlePatterns', 'breakouts'].includes(kind);
  const hasValues = hasSeries || profile || kind === 'baseCount';
  const hasColor = !profile && !['kma', 'yearhl', 'guppy', 'supertrend', 'priceLabels', 'candlePatterns', 'breakouts', 'openingRange',
    'marketTrend', 'marketCycle', 'trendTemplate', 'navigator'].includes(kind);
  const colorLabel = indicator.rs ? 'Above MA 1' : kind === 'volume' ? 'Single-color bars' :
    kind === 'evol' ? 'Table value color' : kind === 'atrMultiple' ? 'Table border color' : 'Color';
  const hasWidth = hasSeries || referenceLines;
  const setOutput = (value: Partial<IndicatorOutput>) => change({ outputs: { ...output, ...value } });
  const fields = indicatorFields(kind).filter(field => studyFieldTab(kind, field) === tab);
  const genericFields = fields.map(field => {
    const group = kind === 'guppy' && guppyGroups.find(group => field.key.startsWith(group.key + 'Color'));
    const value = indicator.study?.[field.key] ?? (group ? indicator.study?.[group.key] : undefined);
    return <StudySettingField key={field.key} field={field} value={value}
      change={next => change({ study: { ...indicator.study, [field.key]: next,
        ...(kind === 'volume' && (field.key === 'up' || field.key === 'down') && { customColors: true }) },
        ...(kind === 'volume' && (field.key === 'up' || field.key === 'down' || field.key === 'customColors' && next === true) && { colorByBar: true }) })} />;
  });

  function setVisibility(unit: VisibilityUnit, patch: Partial<VisibilityRange>) {
    const next = { ...visibility[unit], ...patch };
    if (next.from > next.to) {
      if (patch.from !== undefined) next.to = next.from;
      else next.from = next.to;
    }
    change({ visibleOn: undefined, visibility: { ...visibility, [unit]: next } });
  }

  return <ActionMenu anchor={anchor} point={point} dismissOnAnchor={!!point} label={`${indicatorLabel(indicator)} settings`} dialog onClose={onClose} maxHeight={460}
    pinnedHeader={<div className="chart-menu-head indicator-settings-head">
      <h3>{builder?.name ?? INDICATORS.find(item => item.id === kind)?.name}</h3>
      <nav className="chart-menu-tabs" role="tablist" aria-label="Indicator settings tabs">
        {tabs.map(name => <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
    </div>}>
    <div className="chart-menu-body" role="tabpanel" aria-label={tab}>
      {tab === 'Inputs' && <>
        {study?.intradayOnly && <p className="chart-menu-empty">Available on intraday charts.</p>}
        {chooseRange && <button type="button" onClick={chooseRange}>Select range on chart</button>}
        {profile && kind !== 'sessionProfile' && <p className="chart-menu-empty">Estimated from the OHLCV bars in the selected range.</p>}
        {kind === 'fixedProfile' && (!indicator.study?.start || !indicator.study.end) &&
          <p className="chart-menu-empty">Choose two bars on the chart or fill in both dates.</p>}
        {kind === 'fixedProfile' && typeof indicator.study?.start === 'string' && typeof indicator.study.end === 'string' &&
          indicator.study.start > indicator.study.end && <p className="chart-menu-empty" role="status">The end must be on or after the start.</p>}
        {kind === 'levels' && <p className="chart-menu-empty">Eagle method: opening price plus or minus ATR from the prior completed period. Use a chart period no larger than the reference.</p>}
        {kind === 'baseCount' && <p className="chart-menu-empty">Eagle method: count closes above separate consolidation ranges. Reset after the chosen drawdown from the peak close.</p>}
        {kind === 'standardPivots' && <p className="chart-menu-empty">Use a chart period no larger than the pivot timeframe.</p>}
        {singleAverage && <label className="chart-field">Period
          <PeriodInput period={indicator.period} onChange={period => change({ period })} />
        </label>}
        {genericFields}
        {builder && (builderSource ? <Suspense fallback={<p className="chart-menu-empty">Loading inputs…</p>}>
          <BuilderInputs source={builderSource} builder={builder} change={next => change({ builder: next })} />
        </Suspense> : <p className="chart-menu-empty" role="status">Script unavailable.</p>)}
        {indicator.kma && <KmaFields settings={indicator.kma} change={kma => change({ kma })} />}
        {indicator.rs && <RsFields settings={indicator.rs} change={rs => change({ rs })} />}
        {showsCalculation && <section aria-label="Calculation">
          <h3>Calculation</h3>
          <label className="chart-field">Timeframe<select value="Chart" disabled><option>Chart</option></select></label>
          <label className="chart-field">Wait for timeframe closes<Switch label="Wait for timeframe closes" on={false} disabled change={() => {}} /></label>
        </section>}
        {kind === 'vwap' && !isIntraday(timeframe) && <p className="chart-menu-empty">
          Uses chart bars. With one bar per day or longer, the value is the bar's typical price.
        </p>}
        {!showsCalculation && !fields.length && !singleAverage && !indicator.kma && !indicator.rs && !builder &&
          <p className="chart-menu-empty">This indicator uses the current chart interval.</p>}
      </>}
      {tab === 'Style' && <>
        {hasColor && <label className="chart-field">{colorLabel}
          <ColorField label={colorLabel} value={color} change={color => change({ color,
            ...(kind === 'volume' && { colorByBar: false }),
            ...(builder && { builder: { ...builder, overrideColor: true } }) })} />
        </label>}
        {hasWidth && <label className="chart-field">Line width<select value={width} onChange={event => change({
          width: Number(event.target.value), ...(builder && { builder: { ...builder, overrideWidth: true } }) })}>
          {[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}
        </select></label>}
        {kind === 'volume' && <label className="chart-field">Color by candle
          <input type="checkbox" checked={indicator.colorByBar} onChange={event => change({ colorByBar: event.target.checked })} />
        </label>}
        {(singleAverage || builderResult?.overlay || seriesOverlayHasLayer(kind)) && <label className="chart-field">Behind Price
          <input type="checkbox" checked={indicator.behindPrice} onChange={event => change({ behindPrice: event.target.checked })} />
        </label>}
        {genericFields}
        {indicator.rs && <RsStyleFields settings={indicator.rs} change={rs => change({ rs })} />}
        <section aria-label="Indicator outputs">
          <h3>Outputs</h3>
          {hasValues && <>
            <label className="chart-field">Legend values<input type="checkbox" checked={indicatorShowsLegendValues(indicator)}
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
          {hasWidth && <label className="chart-field">Line style<select value={output.lineStyle ?? 'default'}
            onChange={event => setOutput({ lineStyle: event.target.value as IndicatorOutput['lineStyle'] })}>
            <option value="default">Default</option>
            {['solid', 'dashed', 'dotted'].map(lineStyle => <option key={lineStyle}>{lineStyle}</option>)}
          </select></label>}
        </section>
      </>}
      {tab === 'Visibility' && <section className="indicator-visibility" aria-label="Visible timeframe ranges">
        <div className="indicator-visibility-head" aria-hidden="true"><span>Timeframe</span><span>From</span><span>To</span></div>
        {visibilityUnits.map(unit => {
          const range = visibility[unit];
          const supported = hasIntervalInUnit(intervals, unit);
          const [min, max] = visibilityLimits(unit);
          return <div key={unit} className="indicator-visibility-row">
            <label><input type="checkbox" checked={supported && range.on} disabled={!supported}
              onChange={event => setVisibility(unit, { on: event.target.checked })} />{unit}</label>
            <fieldset disabled={!supported || !range.on}>
              {(['from', 'to'] as const).map(bound => <StudySettingField key={bound}
                field={{ key: bound, label: `${unit} ${bound}`, initial: range[bound], type: 'number', min, max, step: 1 }}
                value={range[bound]} change={value => setVisibility(unit, { [bound]: Number(value) })} />)}
            </fieldset>
          </div>;
        })}
      </section>}
      <div className="indicator-settings-footer">
        <button type="button" aria-expanded={showDefaults} onClick={() => setShowDefaults(current => !current)}>Defaults</button>
        {showDefaults && <div role="group" aria-label="Indicator defaults" className="indicator-defaults">
          <button type="button" onClick={() => { replace(builder ? newBuilderIndicator(builder, id) : newIndicator(kind, id)); setShowDefaults(false); }}>Reset to factory</button>
          <button type="button" onClick={() => { save(); setShowDefaults(false); }}>Save as default</button>
          <button type="button" disabled={!defaults} onClick={() => {
            if (defaults) replace({ ...structuredClone(defaults), id, kind });
            setShowDefaults(false);
          }}>Load saved default</button>
          <button type="button" disabled={!defaults} onClick={() => { clear(); setShowDefaults(false); }}>Clear saved default</button>
        </div>}
        <button type="button" className="menu-delete" onClick={remove}>Remove indicator</button>
        <button type="button" onClick={onClose}>Close</button>
      </div>
    </div>
  </ActionMenu>;
}
