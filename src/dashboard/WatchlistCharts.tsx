import type { CSSProperties } from 'react';

import { watchChartOptions as options } from './watchChartSettings.ts';
import type { WatchCharts } from './watchChartSettings.ts';

const fields: { [K in keyof typeof options]: string } = {
  template: 'Chart template', style: 'Chart type', interval: 'Candle interval', range: 'Time range', direction: 'Layout', size: 'Chart size',
};
const fieldNames = Object.keys(options) as (keyof typeof options)[];
const defaults: WatchCharts = { interval: '1 day', range: '3 months', size: 'Medium' };

export function WatchlistCharts({ symbols, selected, select, settings = {}, change }: {
  symbols: string[]; selected: string | null; select: (symbol: string) => void; settings?: WatchCharts;
  change: (settings: Partial<WatchCharts>) => void;
}) {
  const sideways = settings.direction === 'Rows';
  const count = settings.count ?? 2;
  const favoriteFields = [['interval', 'favoriteInterval', '1 day'], ['range', 'favoriteRange', '3 months']] as const;
  return <div className="watch-charts">
    <div className="market-tools watch-chart-tools" aria-label="Chart controls">
      {fieldNames.map(field => <label key={field}>{fields[field]}
        <select value={settings[field] ?? defaults[field] ?? options[field][0]}
          onChange={event => {
            const value = event.currentTarget.value;
            change(field === 'direction' ? { direction: value as WatchCharts['direction'], count: Math.min(count, value === 'Rows' ? 3 : 6) } : { [field]: value });
          }}>{options[field].map(value => <option key={value}>{value}</option>)}</select>
      </label>)}
      <label>{sideways ? 'Rows' : 'Columns'}<select value={count} onChange={event => change({ count: Number(event.currentTarget.value) })}>
        {Array.from({ length: sideways ? 3 : 6 }, (_, index) => <option key={index}>{index + 1}</option>)}
      </select></label>
      {favoriteFields.map(([field, favorite, fallback]) => <button key={field} type="button" className="folder-link"
        aria-label={'Favorite ' + fields[field]} aria-pressed={Boolean(settings[favorite])}
        onClick={() => change({ [favorite]: !settings[favorite] })}>{settings[favorite] ? '★ ' + (settings[field] ?? fallback) : '☆ ' + fields[field]}</button>)}
    </div>
    <div className="watch-chart-grid" data-sideways={sideways || undefined} data-size={settings.size ?? 'Medium'}
      style={{ '--chart-tracks': count } as CSSProperties}>
      {symbols.map(symbol => <section key={symbol} className="watch-chart-card" aria-label={'Chart for ' + symbol}>
        <button type="button" aria-pressed={selected === symbol} onClick={() => select(symbol)}>{symbol}</button>
        <p>No historical prices connected.</p>
      </section>)}
      {!symbols.length && <p className="empty-list">No assets found.</p>}
    </div>
  </div>;
}
