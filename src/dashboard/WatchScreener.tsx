import { useState } from 'react';
import { canUseWatchSource, validWatchMetricName, watchSourceKey, WATCH_FORMULA_FIELDS } from './marketData.ts';
import type { MarketData, WatchScreen, WatchSource } from './marketData.ts';
import type { UpdateMarket } from './MarketPanels.tsx';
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
      setMetricError('Use um nome válido e uma fórmula com números, operadores e métricas.');
      return;
    }
    const saved = await update(current => ({
      ...current,
      customWatchMetrics: { ...current.customWatchMetrics, [metricName]: expression },
    }));
    if (!saved) { setMetricError('Não foi possível salvar a métrica.'); return; }
    setName('');
    setFormula('');
    setMetricError('');
  }

  return <form className="market-popup-editor market-screener-form" aria-label="Configurar Screener" onSubmit={event => {
    event.preventDefault();
    if (!validCondition || (source && !selectedSource)) return;
    onSave({ source: selectedSource && { kind: selectedSource.kind, id: selectedSource.id }, condition: condition.trim() });
  }}>
    <label>Universo
      <select aria-label="Universo do screener" value={source} onChange={event => setSource(event.target.value)}>
        <option value="">Ativos atuais</option>
        {source && !selectedSource && <option value={source} disabled>Universo indisponível</option>}
        {options.map(item => <option key={watchSourceKey(item)} value={watchSourceKey(item)}>{item.label}</option>)}
      </select>
    </label>
    <label>Filtro
      <input aria-label="Filtro do screener" value={condition} maxLength={240} placeholder="PRICE > MA200"
        onChange={event => setCondition(event.target.value)} />
    </label>
    <small>Combine condições com && e ||. Ex.: PRICE &gt; MA200 && ADR &gt; 5.</small>
    <small>Métricas: {WATCH_FORMULA_FIELDS}{userMetrics.length ? `, ${userMetrics.join(', ')}` : ''}.</small>
    {!validCondition && <small role="alert">Fórmula inválida.</small>}
    <details>
      <summary>Métrica própria</summary>
      <label>Nome <input aria-label="Nome da métrica própria" value={name} maxLength={32} placeholder="FORCA"
        onChange={event => { setName(event.target.value); setMetricError(''); }} /></label>
      <label>Cálculo / código <input aria-label="Fórmula da métrica própria" value={formula} maxLength={240} placeholder="PRICE / MA200"
        onChange={event => { setFormula(event.target.value); setMetricError(''); }} /></label>
      <button type="button" disabled={!name.trim() || !formula.trim()} onClick={() => void saveMetric()}>Salvar métrica</button>
      {metricError && <small role="alert">{metricError}</small>}
    </details>
    <div className="market-popup-editor-actions">
      <button type="submit" disabled={!validCondition || Boolean(source && !selectedSource)}>Aplicar</button>
      {screen && <button type="button" onClick={() => onSave()}>Limpar</button>}
      <button type="button" onClick={onClose}>Cancelar</button>
    </div>
  </form>;
}
