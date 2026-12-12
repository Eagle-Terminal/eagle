import { useState } from 'react';
import { canUseWatchSource, validWatchMetricName, watchSourceKey, WATCH_FORMULA_FIELDS } from './marketData.ts';
import type { MarketData, WatchScreen, WatchSource, UpdateMarket } from './marketData.ts';
import { compileWatchFormula } from './watchFormula.ts';

export function WatchScreener({ data, target, screen, update, onSave, onClose }: {
  data: MarketData; target: WatchSource; screen?: WatchScreen; update: UpdateMarket;
  onSave: (screen?: WatchScreen) => void; onClose: () => void;
}) {
  const [source, setSource] = useState(screen?.source ? watchSourceKey(screen.source) : '');
  const [condition, setCondition] = useState(screen?.condition ?? '');
  const [name, setName] = useState('');
  const [formula, setFormula] = useState('');
  const [metricError, setMetricError] = useState('');
  const options = [
    ...data.lists.map(list => ({ kind: 'list' as const, id: list.id, label: list.name })),
    ...data.folders.map(folder => ({ kind: 'folder' as const, id: folder.id, label: `📁 ${folder.name}` })),
  ].filter(item => canUseWatchSource(data, target, item));
  const selectedSource = options.find(item => watchSourceKey(item) === source);
  const validCondition = !condition.trim() || Boolean(compileWatchFormula(condition));
  const userMetrics = Object.keys(data.customWatchMetrics ?? {});

  async function saveMetric() {
    const metricName = name.trim().toUpperCase();
    const expression = formula.trim();
    if (!validWatchMetricName(metricName) || !compileWatchFormula(expression)) {
      setMetricError('Use a valid name and a formula with numbers, operators, and metrics.');
      return;
    }
    const saved = await update(current => ({
      ...current,
      customWatchMetrics: { ...current.customWatchMetrics, [metricName]: expression },
    }));
    if (!saved) { setMetricError('Could not save the metric.'); return; }
    setName('');
    setFormula('');
    setMetricError('');
  }

  return <form className="market-popup-editor market-screener-form" aria-label="Configure Screener" onSubmit={event => {
    event.preventDefault();
    if (!validCondition || (source && !selectedSource)) return;
    onSave({ source: selectedSource && { kind: selectedSource.kind, id: selectedSource.id }, condition: condition.trim() });
  }}>
    <label>Universe
      <select aria-label="Screener universe" value={source} onChange={event => setSource(event.target.value)}>
        <option value="">Current assets</option>
        {source && !selectedSource && <option value={source} disabled>Universe unavailable</option>}
        {options.map(item => <option key={watchSourceKey(item)} value={watchSourceKey(item)}>{item.label}</option>)}
      </select>
    </label>
    <label>Filter
      <input aria-label="Screener filter" value={condition} maxLength={240} placeholder="Enter a condition"
        onChange={event => setCondition(event.target.value)} />
    </label>
    <small>Combine conditions with && and ||. Example: PRICE &gt; MA200 && ADR &gt; 5.</small>
    <small>Metrics: {WATCH_FORMULA_FIELDS}{userMetrics.length ? `, ${userMetrics.join(', ')}` : ''}.</small>
    <small>Metric catalog fields can be used by formula key, for example LAB_3 &gt; 100.</small>
    {!validCondition && <small role="alert">Invalid formula.</small>}
    <details>
      <summary>Custom metric</summary>
      <label>Name <input aria-label="Custom metric name" value={name} maxLength={32} placeholder="Metric name"
        onChange={event => { setName(event.target.value); setMetricError(''); }} /></label>
      <label>Calculation / code <input aria-label="Custom metric formula" value={formula} maxLength={240} placeholder="Enter a formula"
        onChange={event => { setFormula(event.target.value); setMetricError(''); }} /></label>
      <button type="button" disabled={!name.trim() || !formula.trim()} onClick={() => void saveMetric()}>Save metric</button>
      {metricError && <small role="alert">{metricError}</small>}
    </details>
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={!validCondition || Boolean(source && !selectedSource)}>Apply</button>
      {screen && <button type="button" onClick={() => onSave()}>Clear</button>}
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  </form>;
}
