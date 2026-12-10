import { useEffect, useMemo, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { MonthOptions, SeasonalityChart, StyleOptions } from './Seasonality.tsx';
import { previewSeasonalityCloses } from './seasonalityPreview.ts';
import { SEASONALITY_ROW, seasonalityModelLabel } from './seasonality.ts';
import type { SeasonalityModel, SeasonalityStyle } from './seasonality.ts';
import { WATCH_SEASONALITY_DIRECTIONS, WATCH_SEASONALITY_SIZES, watchSeasonalityOf, watchSeasonalityTracks } from './watchSeasonalitySettings.ts';
import type { WatchSeasonality } from './watchSeasonalitySettings.ts';

function Field({ label, value, choose, children }: {
  label: string; value: string | number; choose: (value: string) => void; children: ReactNode;
}) {
  return <label>{label}
    <select value={value} onChange={event => choose(event.currentTarget.value)}>{children}</select>
  </label>;
}

export function WatchlistSeasonalityControls({ settings, change }: {
  settings?: WatchSeasonality; change: (settings: Partial<WatchSeasonality>) => void;
}) {
  const { model, month, style, direction, size, count } = watchSeasonalityOf(settings);
  return <div className="market-tools watch-chart-tools" role="group" aria-label="Seasonality controls">
    <Field label="Chart" value={model} choose={value => change({ model: value as SeasonalityModel })}>
      {SEASONALITY_ROW.map(item => <option key={item} value={item}>{seasonalityModelLabel(item, month)}</option>)}
    </Field>
    {/* O mês só manda no gráfico de dias do mês, então só aparece quando ele está escolhido. */}
    {model === 'intra-month' && <Field label="Month" value={month} choose={value => change({ month: Number(value) })}>
      <MonthOptions />
    </Field>}
    <Field label="Chart type" value={style} choose={value => change({ style: value as SeasonalityStyle })}>
      <StyleOptions />
    </Field>
    <Field label="Layout" value={direction} choose={value => change({
      direction: value as WatchSeasonality['direction'], count: Math.min(count, watchSeasonalityTracks(value)),
    })}>{WATCH_SEASONALITY_DIRECTIONS.map(value => <option key={value}>{value}</option>)}</Field>
    {/* Deitada a grade, a contagem é de linhas; em pé, de colunas: o rótulo é a própria direção. */}
    <Field label={direction} value={count} choose={value => change({ count: Number(value) })}>
      {Array.from({ length: watchSeasonalityTracks(direction) }, (_, index) => <option key={index}>{index + 1}</option>)}
    </Field>
    <Field label="Chart size" value={size} choose={value => change({ size: value as WatchSeasonality['size'] })}>
      {WATCH_SEASONALITY_SIZES.map(value => <option key={value}>{value}</option>)}
    </Field>
    <small className="seasonality-source">Simulated data</small>
  </div>;
}

export function WatchlistSeasonality({ symbols, selected, settings }: {
  symbols: string[]; selected: string | null; settings?: WatchSeasonality;
}) {
  const { model, month, style, direction, size, count } = watchSeasonalityOf(settings);
  const grid = useRef<HTMLDivElement>(null);
  // Escolher um ticker na busca traz o gráfico dele para a tela.
  useEffect(() => {
    if (!selected) return;
    grid.current?.querySelector(`[data-symbol="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  // Sem fonte real ainda: cada ativo cai na mesma série de demonstração que o painel usa.
  const closes = useMemo(() => Object.fromEntries(symbols.map(symbol => [symbol, previewSeasonalityCloses(symbol)])), [symbols]);
  return <div className="watch-chart-grid watch-seasonality-grid" ref={grid} data-sideways={direction === 'Rows' || undefined}
    data-size={size} style={{ '--chart-tracks': count } as CSSProperties}>
    {symbols.map(symbol => <div key={symbol} className="watch-seasonality-card" data-symbol={symbol}>
      <SeasonalityChart closes={closes[symbol]} ticker={symbol} model={model} month={month} style={style} />
    </div>)}
    {!symbols.length && <p className="empty-list">No assets found.</p>}
  </div>;
}
