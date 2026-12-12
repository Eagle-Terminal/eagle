import { useId, useMemo, useState } from 'react';
import { metricCatalog } from './catalog.ts';
import { useMetricSnapshots } from './useMetrics.ts';

const pageSize = 48;
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });

export function MetricBrowser({ symbol, onClose }: { symbol: string | null; onClose: () => void }) {
  const id = useId();
  const [query, search] = useState('');
  const [onlyAvailable, filterAvailable] = useState(false);
  const [page, changePage] = useState(0);
  const snapshot = useMetricSnapshots(symbol ? [symbol] : [], true)[symbol ?? ''];
  const hits = useMemo(() => {
    const term = query.trim().toLowerCase();
    return metricCatalog.filter(metric => (!onlyAvailable || snapshot?.values[metric.id] !== undefined) &&
      [metric.name, metric.family, metric.formulaKey, metric.marketSurgeName].some(value => value.toLowerCase().includes(term)));
  }, [query, onlyAvailable, snapshot]);
  const last = Math.max(0, Math.ceil(hits.length / pageSize) - 1);
  const current = Math.min(page, last);
  return <section className="eagle-metric-browser" aria-labelledby={id}>
    <header>
      <strong id={id}>Metric catalog{symbol ? ' · ' + symbol : ''}</strong>
      <button type="button" className="market-compact-button" onClick={onClose}>Close</button>
    </header>
    <input type="search" aria-label="Filter metric catalog" placeholder="Search name or formula key"
      value={query} onChange={event => { search(event.target.value); changePage(0); }} />
    <label><input type="checkbox" checked={onlyAvailable}
      onChange={event => { filterAvailable(event.target.checked); changePage(0); }} /> Available values only</label>
    <div aria-live="polite">{!symbol ? 'Select an asset to see values' : !snapshot ? 'Loading metric inputs…'
      : `${Object.keys(snapshot.values).length} available · Last bar ${snapshot.asOf}`}</div>
    <table><thead><tr><th>Metric</th><th>Value</th><th>Formula key</th></tr></thead>
      <tbody>{hits.slice(current * pageSize, (current + 1) * pageSize).map(metric => {
        const value = snapshot?.values[metric.id];
        return <tr key={metric.id}>
          <th scope="row" title={metric.logic}>{metric.name}</th>
          <td>{typeof value === 'number' ? format.format(value) : typeof value === 'boolean' ? value ? 'Yes' : 'No' : value ?? '—'}</td>
          <td><code>{metric.formulaKey}</code></td>
        </tr>;
      })}</tbody>
    </table>
    <footer>
      <button type="button" className="market-compact-button" disabled={!current} onClick={() => changePage(current - 1)}>Previous</button>
      <span>{hits.length} fields · {current + 1}/{last + 1}</span>
      <button type="button" className="market-compact-button" disabled={current >= last} onClick={() => changePage(current + 1)}>Next</button>
    </footer>
  </section>;
}
