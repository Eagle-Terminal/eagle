import { useState } from 'react';
import { MA_SOURCES, MA_TYPES, RS_BENCHMARKS, RS_PERIODS } from './studySettings.ts';
import type { AverageLine, KmaSettings, RsSettings } from './studySettings.ts';

export function PeriodInput({ period, onChange }: { period: number; onChange: (period: number) => void }) {
  return <input type="number" min="1" step="1" key={period} defaultValue={period} onBlur={event => {
    const next = event.currentTarget.valueAsNumber;
    if (Number.isSafeInteger(next) && next > 0) onChange(next);
    else event.currentTarget.value = String(period);
  }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}

function AverageEditor({ name, value, change, layer, allowLowerTf }: {
  name: string; value: AverageLine; change: (value: Partial<AverageLine>) => void;
  layer?: boolean; allowLowerTf?: boolean;
}) {
  return <fieldset className="chart-average-editor">
    <legend>{name}</legend>
    <div className="chart-average-fields">
      <label><input type="checkbox" checked={value.on} onChange={event => change({ on: event.target.checked })} /> Show</label>
      <label>Type<select value={value.type} onChange={event => {
        const type = MA_TYPES.find(item => item === event.target.value);
        if (type) change({ type });
      }}>{MA_TYPES.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Period<PeriodInput period={value.period} onChange={period => change({ period })} /></label>
      {layer && <label>Source<select value={value.source} onChange={event => {
        const source = MA_SOURCES.find(item => item === event.target.value);
        if (source) change({ source });
      }}>{MA_SOURCES.map(item => <option key={item}>{item}</option>)}</select></label>}
      <label>Color<input type="color" value={value.color} onChange={event => change({ color: event.target.value })} /></label>
    </div>
    {(allowLowerTf || (layer && value.type !== 'WMA')) && <div className="chart-average-fields">
      {layer && value.type !== 'WMA' && <label><input type="checkbox" checked={value.behindPrice}
        onChange={event => change({ behindPrice: event.target.checked })} /> Behind Price</label>}
      {allowLowerTf && <label><input type="checkbox" checked={value.lowerTf}
        onChange={event => change({ lowerTf: event.target.checked })} /> Lower TF</label>}
    </div>}
  </fieldset>;
}

const KMA_TABS = [['1D', 'Daily'], ['1W', 'Weekly'], ['1M', 'Monthly']] as const;

export function KmaFields({ settings, change }: { settings: KmaSettings; change: (value: KmaSettings) => void }) {
  const [tier, setTier] = useState<keyof KmaSettings['lines']>('1D');
  return <div className="chart-study-settings">
    <label className="chart-field">Price axis badges<input type="checkbox" checked={settings.axisBadges}
      onChange={event => change({ ...settings, axisBadges: event.target.checked })} /></label>
    <nav className="chart-menu-tabs" aria-label="Average timeframes">
      {KMA_TABS.map(([id, name]) => <button key={id} type="button" aria-pressed={tier === id} onClick={() => setTier(id)}>{name}</button>)}
    </nav>
    {settings.lines[tier].map((line, index) => <AverageEditor key={tier + index} name={`MA ${index + 1}`}
      value={line} layer allowLowerTf={tier !== '1D'} change={patch => change({
        ...settings, lines: { ...settings.lines, [tier]: settings.lines[tier].map((item, i) => i === index ? { ...item, ...patch } : item) },
      })} />)}
  </div>;
}

export function RsFields({ settings, change }: { settings: RsSettings; change: (value: RsSettings) => void }) {
  return <div className="chart-study-settings">
    <p className="chart-menu-empty">Simulated benchmark data</p>
    <label className="chart-field">Benchmark<select value={settings.benchmark} onChange={event => {
      const benchmark = RS_BENCHMARKS.find(item => item === event.target.value);
      if (benchmark) change({ ...settings, benchmark });
    }}>{RS_BENCHMARKS.map(item => <option key={item}>{item}</option>)}</select></label>
    <label className="chart-field">Normalization period<select value={settings.months} onChange={event => {
      const months = RS_PERIODS.find(item => item === Number(event.target.value));
      if (months) change({ ...settings, months });
    }}>{RS_PERIODS.map(item => <option key={item} value={item}>{item}M</option>)}</select></label>
    {settings.averages.map((line, index) => <AverageEditor key={index} name={`MA ${index + 1}`} value={line} change={patch => {
      const averages: RsSettings['averages'] = [...settings.averages];
      averages[index] = { ...line, ...patch };
      change({ ...settings, averages });
    }} />)}
    {([['newHigh', 'RS New High dot'], ['newHighBeforePrice', 'RS New High before price'], ['crossovers', 'MA crossover']] as const).map(([key, label]) =>
      <label key={key} className="chart-field">{label}<input type="checkbox" checked={settings[key]}
        onChange={event => change({ ...settings, [key]: event.target.checked })} /></label>)}
    {([['down', 'Below MA 1'], ['newHighColor', 'RS New High color'], ['newHighBeforePriceColor', 'RS New High before price color']] as const).map(([key, label]) =>
      <label key={key} className="chart-field">{label}<input type="color" value={settings[key]}
        onChange={event => change({ ...settings, [key]: event.target.value })} /></label>)}
  </div>;
}
