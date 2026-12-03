import { PinIcon } from './MarketFlags.tsx';
import type { CSSProperties } from 'react';

import { watchChartOptions as options } from './watchChartSettings.ts';
import type { WatchCharts } from './watchChartSettings.ts';

const fields: { [K in keyof typeof options]: string } = {
  template: 'Chart template', style: 'Chart type', interval: 'Candle interval', range: 'Time range', direction: 'Layout', size: 'Chart size',
};
const fieldNames = Object.keys(options) as (keyof typeof options)[];
const defaults: WatchCharts = { interval: '1 day', range: '3 months', size: 'Medium' };

export function WatchlistChartControls({ settings = {}, change }: {
  settings?: WatchCharts; change: (settings: Partial<WatchCharts>) => void;
}) {
  const sideways = settings.direction === 'Rows';
  const count = settings.count ?? 2;
  const interval = settings.interval ?? '1 day';
  const range = settings.range ?? '3 months';
  const favoriteIntervals = settings.favoriteIntervals ?? (settings.favoriteInterval ? [interval] : []);
  const favoriteRanges = settings.favoriteRanges ?? (settings.favoriteRange ? [range] : []);
  function save(changes: Partial<WatchCharts>) {
    change({ favoriteInterval: undefined, favoriteRange: undefined, favoriteIntervals, favoriteRanges, ...changes });
  }
  function toggle<T>(values: readonly T[], value: T): T[] {
    return values.includes(value) ? values.filter(item => item !== value) : [...values, value];
  }
  return <div className="market-tools watch-chart-tools" role="group" aria-label="Chart controls">
    {fieldNames.map(field => <div key={field} className="watch-chart-field"><label>{fields[field]}
      <select value={settings[field] ?? defaults[field] ?? options[field][0]}
        onChange={event => {
          const value = event.currentTarget.value;
          save(field === 'direction' ? { direction: value as WatchCharts['direction'], count: Math.min(count, value === 'Rows' ? 3 : 6) } : { [field]: value });
        }}>{options[field].map(value => <option key={value}>{value}</option>)}</select>
    </label>
    {field === 'interval' && <button type="button" className="pin-button" aria-label="Favorite Candle interval" aria-pressed={favoriteIntervals.includes(interval)}
      onClick={() => save({ favoriteIntervals: toggle(favoriteIntervals, interval) })}><PinIcon /></button>}
    {field === 'range' && <button type="button" className="pin-button" aria-label="Favorite Time range" aria-pressed={favoriteRanges.includes(range)}
      onClick={() => save({ favoriteRanges: toggle(favoriteRanges, range) })}><PinIcon /></button>}
    </div>)}
    <label>{sideways ? 'Rows' : 'Columns'}<select value={count} onChange={event => save({ count: Number(event.currentTarget.value) })}>
      {Array.from({ length: sideways ? 3 : 6 }, (_, index) => <option key={index}>{index + 1}</option>)}
    </select></label>
    {(favoriteIntervals.length > 0 || favoriteRanges.length > 0) && <div className="watch-chart-favorites" role="group" aria-label="Favorite chart periods">
      {favoriteIntervals.map(value => <button type="button" className="folder-link" key={'interval:' + value}
        aria-pressed={interval === value} onClick={() => save({ interval: value })}>{value}</button>)}
      {favoriteRanges.map(value => <button type="button" className="folder-link" key={'range:' + value}
        aria-pressed={range === value} onClick={() => save({ range: value })}>{value}</button>)}
    </div>}
  </div>;
}

export function WatchlistCharts({ symbols, selected, select, settings = {} }: {
  symbols: string[]; selected: string | null; select: (symbol: string) => void; settings?: WatchCharts;
}) {
  return <div className="watch-chart-grid" data-sideways={settings.direction === 'Rows' || undefined} data-size={settings.size ?? 'Medium'}
    style={{ '--chart-tracks': settings.count ?? 2 } as CSSProperties}>
      {symbols.map(symbol => <section key={symbol} className="watch-chart-card" aria-label={'Chart for ' + symbol}>
        <button type="button" aria-pressed={selected === symbol} onClick={() => select(symbol)}>{symbol}</button>
        <p>No historical prices connected.</p>
      </section>)}
      {!symbols.length && <p className="empty-list">No assets found.</p>}
  </div>;
}
