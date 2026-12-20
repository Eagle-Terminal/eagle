import { Fragment, useMemo } from 'react';
import { Switch } from './StudyFields.tsx';
import { builderPinePlan, validBuilderPineValue, type BuilderPineInput } from './builderPinePlan.ts';
import type { BuilderIndicator } from './chartSettings.ts';

function Field({ item, commit }: { item: BuilderPineInput; commit: (value: string) => boolean }) {
  const { title, value, options, type } = item;
  if (options) return <select value={value} aria-label={title} onChange={event => commit(event.target.value)}>
    {options.map(option => <option key={option} value={option}>{option || 'Chart'}</option>)}
  </select>;
  if (type === 'bool') return <Switch label={title} on={value === 'true'} change={on => commit(String(on))} />;
  if (type === 'color') return <input type="color" aria-label={title} value={value.slice(0, 7)}
    onChange={event => commit(event.target.value)} />;
  const numeric = type === 'int' || type === 'float';
  return <input key={value} aria-label={title} type={numeric ? 'number' : 'text'} defaultValue={value}
    min={item.min} max={item.max} step={item.step} maxLength={120}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
    onBlur={event => {
      const field = event.currentTarget;
      if (field.value === value) return;
      if (!field.checkValidity() || !commit(field.value)) field.value = value;
    }} />;
}

// Loaded only when a Builder indicator's settings are opened. The parameter
// editor uses the worker's plan, including its type and range checks.
export default function BuilderInputs({ source, builder, change }: {
  source: string; builder: BuilderIndicator; change: (next: BuilderIndicator) => void;
}) {
  const fields = useMemo(() => {
    try { return builderPinePlan(source, builder.inputs).inputs; }
    catch { return undefined; }
  }, [source, builder.inputs]);
  if (!fields) return <p className="chart-menu-empty" role="status">Check the indicator in Builder.</p>;
  if (!fields.length) return <p className="chart-menu-empty">This indicator uses the current chart interval.</p>;
  const commit = (item: BuilderPineInput, value: string) => {
    if (!validBuilderPineValue(item, value)) return false;
    // Drop keys removed from the current revision when writing new overrides.
    const saved = builder.inputs ?? {};
    const inputs = Object.fromEntries(fields.filter(field => Object.hasOwn(saved, field.key) && validBuilderPineValue(field, saved[field.key]))
      .map(field => [field.key, saved[field.key]]));
    inputs[item.key] = value;
    change({ ...builder, inputs });
    return true;
  };
  return <>{fields.map((item, index) => <Fragment key={item.key}>
    {item.group && item.group !== fields[index - 1]?.group && <h3>{item.group}</h3>}
    <label className="chart-field">{item.title}
      <Field item={item} commit={value => commit(item, value)} />
    </label>
  </Fragment>)}</>;
}
