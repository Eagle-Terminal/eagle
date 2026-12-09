import { useEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { SeasonalityChart } from './Seasonality.tsx';
import { previewSeasonalityCloses } from './seasonalityPreview.ts';
import { ALL_MONTHS, MONTH_NAMES, SEASONALITY_ROW, SEASONALITY_STYLES, seasonalityModelLabel } from './seasonality.ts';
import type { SeasonalityModel, SeasonalityStyle } from './seasonality.ts';
import { WATCH_SEASONALITY_DIRECTIONS, WATCH_SEASONALITY_SIZES, defaultWatchSeasonality, watchSeasonalityTracks } from './watchSeasonalitySettings.ts';
import type { WatchSeasonality } from './watchSeasonalitySettings.ts';

const thisMonth = () => new Date().getUTCMonth() + 1;

export function WatchlistSeasonalityControls({ settings = {}, change }: {
  settings?: WatchSeasonality; change: (settings: Partial<WatchSeasonality>) => void;
}) {
  const model = settings.model ?? defaultWatchSeasonality.model;
  const month = settings.month ?? thisMonth();
  const sideways = settings.direction === 'Rows';
  const tracks = watchSeasonalityTracks(settings.direction);
  return <div className="market-tools watch-chart-tools" role="group" aria-label="Seasonality controls">
    <label>Chart
      <select value={model} onChange={event => change({ model: event.currentTarget.value as SeasonalityModel })}>
        {SEASONALITY_ROW.map(item => <option key={item} value={item}>{seasonalityModelLabel(item, month)}</option>)}
      </select>
    </label>
    {/* O mês só manda no gráfico de dias do mês, então só aparece quando ele está escolhido. */}
    {model === 'intra-month' && <label>Month
      <select value={month} onChange={event => change({ month: Number(event.currentTarget.value) })}>
        <option value={ALL_MONTHS}>All months</option>
        {MONTH_NAMES.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
      </select>
    </label>}
    <label>Chart type
      <select value={settings.style ?? defaultWatchSeasonality.style}
        onChange={event => change({ style: event.currentTarget.value as SeasonalityStyle })}>
        {SEASONALITY_STYLES.map(style => <option key={style} value={style}>{style === 'bars' ? 'Bars' : 'Line'}</option>)}
      </select>
    </label>
    <label>Layout
      <select value={settings.direction ?? 'Columns'} onChange={event => {
        const direction = event.currentTarget.value as WatchSeasonality['direction'];
        change({ direction, count: Math.min(settings.count ?? defaultWatchSeasonality.count, watchSeasonalityTracks(direction)) });
      }}>{WATCH_SEASONALITY_DIRECTIONS.map(value => <option key={value}>{value}</option>)}</select>
    </label>
    <label>{sideways ? 'Rows' : 'Columns'}
      <select value={settings.count ?? defaultWatchSeasonality.count} onChange={event => change({ count: Number(event.currentTarget.value) })}>
        {Array.from({ length: tracks }, (_, index) => <option key={index}>{index + 1}</option>)}
      </select>
    </label>
    <label>Chart size
      <select value={settings.size ?? defaultWatchSeasonality.size}
        onChange={event => change({ size: event.currentTarget.value as WatchSeasonality['size'] })}>
        {WATCH_SEASONALITY_SIZES.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    <small className="seasonality-source">Simulated data</small>
  </div>;
}

export function WatchlistSeasonality({ symbols, selected, settings = {} }: {
  symbols: string[]; selected: string | null; settings?: WatchSeasonality;
}) {
  const month = settings.month ?? thisMonth();
  const grid = useRef<HTMLDivElement>(null);
  // Escolher um ticker na busca traz o gráfico dele para a tela.
  useEffect(() => {
    if (!selected) return;
    grid.current?.querySelector(`[data-symbol="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  // Sem fonte real ainda: cada ativo cai na mesma série de demonstração que o painel usa.
  const closes = useMemo(() => Object.fromEntries(symbols.map(symbol => [symbol, previewSeasonalityCloses(symbol)])), [symbols]);
  return <div className="watch-chart-grid watch-seasonality-grid" ref={grid} data-sideways={settings.direction === 'Rows' || undefined}
    data-size={settings.size ?? defaultWatchSeasonality.size}
    style={{ '--chart-tracks': settings.count ?? defaultWatchSeasonality.count } as CSSProperties}>
    {symbols.map(symbol => <div key={symbol} className="watch-seasonality-card" data-symbol={symbol}>
      <SeasonalityChart closes={closes[symbol]} ticker={symbol} model={settings.model ?? defaultWatchSeasonality.model}
        month={month} style={settings.style} />
    </div>)}
    {!symbols.length && <p className="empty-list">No assets found.</p>}
  </div>;
}
