import { ColorField } from './ColorPicker.tsx';

// Escolhas que o Lab mostra como botoes lado a lado em vez de lista.
const SEGMENTED = ['displaySize'];
// Numeros que o Lab mostra como controle deslizante, com o sufixo que ele põe ao lado do valor.
const SLIDERS: Record<string, string> = {
  calendarVerticalOpacity: '%', calendarHorizontalOpacity: '%', calendarQuarterOpacity: '%',
  watermarkX: '%', watermarkY: '%', watermarkSize: '',
};
import type { StudyField } from './technicalCatalog.ts';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { kmaLines, MA_SOURCES, MA_TYPES, RS_BENCHMARKS, RS_PERIODS } from './studySettings.ts';
import type { AverageLine, KmaSettings, RsSettings } from './studySettings.ts';

export function PeriodInput({ period, onChange }: { period: number; onChange: (period: number) => void }) {
  return <input type="number" min="1" step="1" key={period} defaultValue={period} onBlur={event => {
    const next = event.currentTarget.valueAsNumber;
    if (Number.isSafeInteger(next) && next > 0) onChange(next);
    else event.currentTarget.value = String(period);
  }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}

function AverageEditor({ name, value, change, layer, allowLowerTf, hideColor }: {
  name: string; value: AverageLine; change: (value: Partial<AverageLine>) => void;
  layer?: boolean; allowLowerTf?: boolean; hideColor?: boolean;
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
      {!hideColor && <label>Color<input type="color" value={value.color} onChange={event => change({ color: event.target.value })} /></label>}
    </div>
    {(allowLowerTf || (layer && value.type !== 'WMA')) && <div className="chart-average-fields">
      {layer && value.type !== 'WMA' && <label><input type="checkbox" checked={value.behindPrice}
        onChange={event => change({ behindPrice: event.target.checked })} /> Behind Price</label>}
      {allowLowerTf && <label><input type="checkbox" checked={value.lowerTf}
        onChange={event => change({ lowerTf: event.target.checked })} /> Lower TF</label>}
    </div>}
  </fieldset>;
}

const KMA_TABS = [['5m', 'Intraday'], ['1D', 'Daily'], ['1W', 'Weekly'], ['1M', 'Monthly']] as const;

export function KmaFields({ settings, change }: { settings: KmaSettings; change: (value: KmaSettings) => void }) {
  const [tier, setTier] = useState<keyof KmaSettings['lines']>('1D');
  const lines = kmaLines(settings, tier);
  return <div className="chart-study-settings">
    <nav className="chart-menu-tabs" aria-label="Average timeframes">
      {KMA_TABS.map(([id, name]) => <button key={id} type="button" aria-pressed={tier === id} onClick={() => setTier(id)}>{name}</button>)}
    </nav>
    {lines.map((line, index) => <AverageEditor key={tier + index} name={`MA ${index + 1}`}
      value={line} layer allowLowerTf={tier !== '5m'} change={patch => change({
        ...settings, lines: { ...settings.lines, [tier]: lines.map((item, i) => i === index ? { ...item, ...patch } : item) },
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
    <StudySettingField field={{ key: 'offset', label: 'Vertical offset (px)', type: 'number', initial: 30, min: 0, max: 200, step: 1 }}
      value={settings.offset} change={offset => change({ ...settings, offset: Number(offset) })} />
    {settings.averages.map((line, index) => <AverageEditor key={index} name={`MA ${index + 1}`} value={line} hideColor change={patch => {
      const averages: RsSettings['averages'] = [...settings.averages];
      averages[index] = { ...line, ...patch };
      change({ ...settings, averages });
    }} />)}
    {([['newHigh', 'RS New High dot'], ['newHighBeforePrice', 'RS New High before price'], ['crossovers', 'MA crossover']] as const).map(([key, label]) =>
      <label key={key} className="chart-field">{label}<input type="checkbox" checked={settings[key]}
        onChange={event => change({ ...settings, [key]: event.target.checked })} /></label>)}
  </div>;
}

export function RsStyleFields({ settings, change }: { settings: RsSettings; change: (value: RsSettings) => void }) {
  return <div className="chart-study-settings">
    {settings.averages.map((line, index) => <label key={index} className="chart-field">MA {index + 1} color
      <input type="color" value={line.color} onChange={event => {
        const averages: RsSettings['averages'] = [...settings.averages];
        averages[index] = { ...line, color: event.target.value };
        change({ ...settings, averages });
      }} />
    </label>)}
    {([['down', 'Below MA 1'], ['newHighColor', 'RS New High color'], ['newHighBeforePriceColor', 'RS New High before price color']] as const).map(([key, label]) =>
      <label key={key} className="chart-field">{label}<input type="color" value={settings[key]}
        onChange={event => change({ ...settings, [key]: event.target.value })} /></label>)}
  </div>;
}

/** Interruptor On/Off do Lab, no lugar da caixa de selecao. */
export function Switch({ label, on, change, disabled }: {
  label: string; on: boolean; change: (on: boolean) => void; disabled?: boolean;
}) {
  return <button type="button" className="chart-switch" role="switch" aria-label={label} aria-checked={on}
    disabled={disabled} onClick={() => change(!on)}>{on ? 'On' : 'Off'}</button>;
}

export function StudySettingField({ field, value, change, before, after, target }: {
  field: StudyField; value?: string | number | boolean; change: (value: string | number | boolean) => void;
  before?: ReactNode; after?: ReactNode; target?: boolean;
}) {
  const resolved = value ?? field.initial;
  let input;
  switch (field.type) {
    case 'checkbox':
      input = <Switch label={field.label} on={resolved === true} change={change} />;
      break;
    case 'color':
      input = <ColorField label={field.label} value={String(resolved)} change={change} />;
      break;
    case 'select':
      // Escolhas curtas viram botoes lado a lado, como o tamanho de exibicao no Lab.
      input = SEGMENTED.includes(field.key)
        ? <span className="chart-segmented">{field.options.map(option => <button key={option} type="button"
            aria-label={`${field.label}: ${option}`} aria-pressed={String(resolved) === option}
            onClick={() => change(option)}>{option}</button>)}</span>
        : <select aria-label={field.label} value={String(resolved)} onChange={event => change(event.target.value)}>
            {field.options.map(option => <option key={option}>{option}</option>)}
          </select>;
      break;
    case 'datetime':
      input = <input type="datetime-local" value={String(resolved)} onChange={event => change(event.target.value)} />;
      break;
    case 'number':
      // Opacidade do calendario como controle deslizante, com o valor ao lado, igual ao Lab.
      if (field.key in SLIDERS) {
        input = <span className="chart-slider"><input type="range" aria-label={field.label} min={field.min} max={field.max}
          step={field.step} value={Number(resolved)} onChange={event => change(event.currentTarget.valueAsNumber)} />
          <span>{Number(resolved)}{SLIDERS[field.key]}</span></span>;
        break;
      }
      input = <input type="number" key={String(resolved)} min={field.min} max={field.max} step={field.step}
        defaultValue={Number(resolved)} onBlur={event => {
          const value = event.currentTarget.valueAsNumber;
          if (!Number.isFinite(value)) { event.currentTarget.value = String(resolved); return; }
          const clamped = Math.min(field.max, Math.max(field.min, value));
          change(field.step === 1 ? Math.round(clamped) : clamped);
          event.currentTarget.value = String(field.step === 1 ? Math.round(clamped) : clamped);
        }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
      break;
  }
  // A unidade fica no proprio nome do campo, nao ao lado do controle.
  return <label className="chart-field" data-setting-key={field.key} data-target={target || undefined}>{field.label}
    <span className="chart-field-value">{before}{input}{after}</span>
  </label>;
}
