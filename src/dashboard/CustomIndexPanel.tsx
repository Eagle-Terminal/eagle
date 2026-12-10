import { useMemo } from 'react';
import { calendarUTC } from './calendarDates.ts';
import {
  INDEX_BASE, MAX_INDEXES, MAX_INDEX_NAME, MAX_INDEX_SYMBOLS, indexMovers, indexSeries, indexStats, parseSymbols,
} from './customIndex.ts';
import type { CustomIndex, IndexCloses, IndexSeries } from './customIndex.ts';
import { PREVIEW_INDEXES } from './customIndexPreview.ts';
import { previewCloses } from './previewPrices.ts';

const PLOT = 100;
/** Papéis com menos história que isso não dão uma cesta para olhar. */
const ENOUGH_BARS = 120;
const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
const tone = (value: number) => value >= 0 ? 'up' : 'down';

export type IndexList = { id: string; name: string; symbols: string[] };

/** Preço de verdade quando a cesta tem; demonstração enquanto não tem. */
function closesFor(index: CustomIndex, prices?: IndexCloses): IndexCloses {
  const wanted = index.benchmark ? [...index.symbols, index.benchmark] : index.symbols;
  const real = Object.fromEntries(wanted
    .map(symbol => [symbol, prices?.[symbol] ?? {}] as const)
    .filter(([, history]) => Object.keys(history).length >= ENOUGH_BARS));
  return Object.keys(real).length >= Math.min(5, wanted.length) ? real : previewCloses(wanted);
}

function Figure({ series, mark, index }: { series: IndexSeries; mark?: IndexSeries; index: CustomIndex }) {
  const chart = useMemo(() => {
    const values = [...series.points.map(point => point.value), ...(mark?.points ?? []).map(point => point.value)];
    const low = Math.min(...values);
    const high = Math.max(...values);
    const pad = (high - low) * 0.08 || 1;
    const top = high + pad;
    const bottom = low - pad;
    const y = (value: number) => (top - value) / (top - bottom) * PLOT;
    const step = PLOT / Math.max(series.points.length - 1, 1);
    const line = (points: { value: number }[]) =>
      points.map((point, position) => `${(position * step).toFixed(3)},${y(point.value).toFixed(3)}`).join(' ');
    const scale = [0, .25, .5, .75, 1].map(part => {
      const value = bottom + (top - bottom) * (1 - part);
      return { value, y: part * PLOT };
    });
    const ticks = series.points.map((point, position) => ({ ...point, position }))
      .filter((point, position) => position && position % Math.ceil(series.points.length / 4) === 0);
    return { y, step, scale, ticks, line: line(series.points), mark: mark && line(mark.points) };
  }, [series, mark]);

  return <figure className="own-index-chart">
    <div className="own-index-plot">
      <svg viewBox={`0 0 ${PLOT} ${PLOT}`} preserveAspectRatio="none" role="img"
        aria-label={`${index.name} since ${series.start}`}>
        {chart.scale.map(tick => <line key={tick.value} x1={0} x2={PLOT} y1={tick.y} y2={tick.y} />)}
        {chart.ticks.map(tick => <line key={tick.date} data-time="" x1={tick.position * chart.step}
          x2={tick.position * chart.step} y1={0} y2={PLOT} />)}
        {chart.mark && <polyline className="own-index-mark" points={chart.mark} />}
        <polyline className="own-index-line" points={chart.line} />
      </svg>
    </div>
    <div className="own-index-axis-y" aria-hidden="true">
      {chart.scale.map(tick => <span key={tick.value} style={{ top: `${tick.y}%` }}>{whole.format(tick.value)}</span>)}
    </div>
    <div className="own-index-axis-x" aria-hidden="true">
      <span>{monthLabel.format(calendarUTC(series.start))}</span>
      {chart.ticks.map(tick => <span key={tick.date} style={{ insetInlineStart: `${tick.position * chart.step}%` }}>
        {monthLabel.format(calendarUTC(tick.date))}
      </span>)}
    </div>
  </figure>;
}

function Value({ name, stats, mark }: { name: string; stats: { value: number; day?: number; since: number }; mark?: true }) {
  return <div className="own-index-value" data-mark={mark}>
    <small>{name}</small>
    <strong>{whole.format(stats.value)}</strong>
    <em data-tone={stats.day === undefined ? undefined : tone(stats.day)}>
      {stats.day === undefined ? '—' : signed(stats.day)}
    </em>
    <span data-tone={tone(stats.since)}>{signed(stats.since)} since start</span>
  </div>;
}

export function CustomIndexPanel({ indexes = PREVIEW_INDEXES, selected, prices }: {
  indexes?: CustomIndex[];
  selected?: string;
  prices?: IndexCloses;
}) {
  const index = indexes.find(item => item.id === selected) ?? indexes[0];
  const data = useMemo(() => {
    if (!index?.symbols.length) return undefined;
    const closes = closesFor(index, prices);
    const series = indexSeries(index.symbols, closes, index.base, index.start);
    if (!series) return undefined;
    const mark = index.benchmark ? indexSeries([index.benchmark], closes, index.base, series.start) : undefined;
    const movers = indexMovers(index.symbols, closes, series.start);
    return { series, mark, movers, stats: indexStats(series, index.base), markStats: indexStats(mark, index.base) };
  }, [index, prices]);

  if (!index) return <p className="own-index-empty" role="status">Build an index in settings.</p>;
  if (!data?.stats) {
    return <p className="own-index-empty" role="status">
      {index.symbols.length ? 'No prices for these symbols yet.' : `${index.name} has no symbols yet.`}
    </p>;
  }
  const best = data.movers[0];
  const worst = data.movers[data.movers.length - 1];
  return <section className="own-index" aria-label={index.name}>
    <header>
      <Value name={index.name} stats={data.stats} />
      {index.benchmark && data.markStats && <Value name={index.benchmark} stats={data.markStats} mark />}
    </header>
    <Figure index={index} series={data.series} mark={data.mark} />
    <p className="own-index-note">
      {data.series.members} symbols · equal weight · {whole.format(index.base)} on{' '}
      {dayLabel.format(calendarUTC(data.series.start))}
      {best && worst && best !== worst && <>
        {' · '}<b data-tone="up">{best.symbol} {signed(best.change)}</b>
        {' · '}<b data-tone="down">{worst.symbol} {signed(worst.change)}</b>
      </>}
    </p>
  </section>;
}

export function CustomIndexMarker({ indexes = PREVIEW_INDEXES, selected }: {
  indexes?: CustomIndex[];
  selected?: string;
}) {
  const index = indexes.find(item => item.id === selected) ?? indexes[0];
  return <small className="seasonality-source">{index ? `${index.symbols.length} symbols · ` : ''}Simulated data</small>;
}

export function CustomIndexSettings({ indexes = PREVIEW_INDEXES, selected, onSelect, onIndexes, lists }: {
  indexes?: CustomIndex[];
  selected?: string;
  onSelect: (id: string) => void;
  onIndexes: (indexes: CustomIndex[]) => void;
  lists: IndexList[];
}) {
  const index = indexes.find(item => item.id === selected) ?? indexes[0];
  const change = (patch: Partial<CustomIndex>) => {
    if (!index) return;
    onIndexes(indexes.map(item => item.id === index.id ? { ...item, ...patch } : item));
  };
  return <section className="own-index-settings" aria-label="Index settings">
    <strong>Index</strong>
    <div className="own-index-settings-pick">
      <select aria-label="Index shown" value={index?.id ?? ''} onChange={event => onSelect(event.target.value)}>
        {indexes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <button type="button" className="market-compact-button" disabled={indexes.length >= MAX_INDEXES}
        onClick={() => {
          const fresh: CustomIndex = {
            id: `index-${Date.now().toString(36)}`, name: `Index ${indexes.length + 1}`, symbols: [], base: INDEX_BASE,
          };
          onIndexes([...indexes, fresh]);
          onSelect(fresh.id);
        }}>New</button>
      <button type="button" className="market-compact-button" disabled={!index || indexes.length < 2}
        onClick={() => {
          if (!index) return;
          const rest = indexes.filter(item => item.id !== index.id);
          onIndexes(rest);
          onSelect(rest[0]?.id ?? '');
        }}>Delete</button>
    </div>

    {index && <>
      <label>Name
        <input aria-label="Index name" maxLength={MAX_INDEX_NAME} value={index.name}
          onChange={event => change({ name: event.target.value.slice(0, MAX_INDEX_NAME) })} />
      </label>
      <label>Symbols
        <textarea aria-label="Index symbols" rows={4} value={index.symbols.join(' ')}
          onChange={event => change({ symbols: parseSymbols(event.target.value) })} />
      </label>
      <div className="own-index-settings-pick">
        <select aria-label="Copy symbols from watchlist" value="" onChange={event => {
          const list = lists.find(item => item.id === event.target.value);
          if (list) change({ symbols: parseSymbols(list.symbols.join(' ')) });
        }}>
          <option value="">Fill from watchlist…</option>
          {lists.map(list => <option key={list.id} value={list.id}>{list.name} ({list.symbols.length})</option>)}
        </select>
      </div>
      <div className="own-index-settings-fields">
        <label>Start
          <input type="date" aria-label="Index start" value={index.start ?? ''}
            onChange={event => change({ start: event.target.value || undefined })} />
        </label>
        <label>Base
          <input type="number" aria-label="Index base" min={1} step={100} value={index.base}
            onChange={event => {
              const base = Number(event.target.value);
              if (Number.isFinite(base) && base > 0) change({ base });
            }} />
        </label>
        <label>vs
          <input aria-label="Index benchmark" maxLength={12} value={index.benchmark ?? ''} placeholder="SPY"
            onChange={event => change({ benchmark: parseSymbols(event.target.value)[0] })} />
        </label>
      </div>
      <small>{index.symbols.length} of {MAX_INDEX_SYMBOLS} symbols</small>
    </>}
  </section>;
}
