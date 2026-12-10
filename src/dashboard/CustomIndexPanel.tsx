import { useMemo, useState } from 'react';
import { calendarUTC } from './calendarDates.ts';
import {
  INDEX_BASE, INDEX_RANGES, MAX_INDEXES, MAX_INDEX_NAME, MAX_INDEX_SYMBOLS,
  indexMembers, indexSeries, indexStats, indexWindow, parseSymbols,
} from './customIndex.ts';
import type { CustomIndex, IndexCloses, IndexMember, IndexPoint } from './customIndex.ts';
import { PREVIEW_INDEXES } from './customIndexPreview.ts';
import { previewCloses } from './previewPrices.ts';

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 240;
/** Papéis com menos história que isso não dão uma cesta para olhar. */
const ENOUGH_BARS = 120;
const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const axisLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
const tone = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : undefined;

export type IndexList = { id: string; name: string; symbols: string[] };

/** Preço de verdade quando a cesta tem; demonstração enquanto não tem. */
function closesFor(index: CustomIndex, prices?: IndexCloses): IndexCloses {
  const wanted = index.benchmark ? [...index.symbols, index.benchmark] : index.symbols;
  const real = Object.fromEntries(wanted
    .map(symbol => [symbol, prices?.[symbol] ?? {}] as const)
    .filter(([, history]) => Object.keys(history).length >= ENOUGH_BARS));
  return Object.keys(real).length >= Math.min(5, wanted.length) ? real : previewCloses(wanted);
}

function Figure({ points, mark, name, benchmark, base, point, onPoint }: {
  points: IndexPoint[];
  mark?: IndexPoint[];
  name: string;
  benchmark?: string;
  base: number;
  point?: number;
  onPoint: (point?: number) => void;
}) {
  const scale = useMemo(() => {
    const values = [...points.map(item => item.value), ...(mark ?? []).map(item => item.value)];
    const low = Math.min(...values);
    const high = Math.max(...values);
    const pad = (high - low) * 0.08 || Math.max(high * 0.01, 1);
    const top = high + pad;
    const bottom = low - pad;
    const x = (position: number) => points.length > 1 ? position / (points.length - 1) * PLOT_WIDTH : PLOT_WIDTH / 2;
    const y = (value: number) => (top - value) / (top - bottom) * PLOT_HEIGHT;
    const place = new Map(points.map((item, position) => [item.date, position]));
    const line = points.map((item, position) => `${x(position).toFixed(2)},${y(item.value).toFixed(2)}`).join(' ');
    const markLine = mark?.filter(item => place.has(item.date))
      .map(item => `${x(place.get(item.date) ?? 0).toFixed(2)},${y(item.value).toFixed(2)}`).join(' ');
    const ticks = [0, .25, .5, .75, 1].map(part => ({ value: bottom + (top - bottom) * (1 - part), at: part * PLOT_HEIGHT }));
    const count = Math.min(5, points.length);
    const axis = Array.from({ length: count }, (_, step) =>
      count === 1 ? 0 : Math.round((points.length - 1) * step / (count - 1)));
    return { x, y, ticks, axis, line, markLine, base: y(base) };
  }, [points, mark, base]);

  const last = points.length - 1;
  const position = Math.min(point ?? last, last);
  const cursor = points[position];
  const cursorMark = mark?.find(item => item.date === cursor.date);
  const left = scale.x(position);
  const showBase = scale.base >= 0 && scale.base <= PLOT_HEIGHT;

  return <div className="own-index-chart">
    <div className="own-index-plot">
      <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label={`${name} since ${points[0].date}. Use the left and right arrow keys to inspect days.`}
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (!bounds.width) return;
          const part = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
          onPoint(Math.round(part * last));
        }}
        onPointerLeave={() => onPoint(undefined)}
        onBlur={() => onPoint(undefined)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
            : position + (event.key === 'ArrowLeft' ? -1 : 1);
          onPoint(Math.min(last, Math.max(0, next)));
        }}>
        {scale.ticks.map(tick => <line key={tick.value} x1={0} x2={PLOT_WIDTH} y1={tick.at} y2={tick.at} />)}
        {scale.axis.map(step => <line key={step} data-time="" x1={scale.x(step)} x2={scale.x(step)} y1={0} y2={PLOT_HEIGHT} />)}
        {showBase && <line data-base="" x1={0} x2={PLOT_WIDTH} y1={scale.base} y2={scale.base} />}
        <polygon points={`0,${PLOT_HEIGHT} ${scale.line} ${PLOT_WIDTH},${PLOT_HEIGHT}`} />
        {scale.markLine && <polyline data-series="mark" points={scale.markLine} />}
        <polyline data-series="index" points={scale.line} />
        {point !== undefined && <line className="own-index-crosshair" x1={left} x2={left} y1={0} y2={PLOT_HEIGHT} />}
      </svg>
      <span className="own-index-dot" aria-hidden="true"
        style={{ left: `${left / PLOT_WIDTH * 100}%`, top: `${scale.y(cursor.value) / PLOT_HEIGHT * 100}%` }} />
      {point !== undefined && <div className="own-index-tooltip" role="status"
        data-side={left > PLOT_WIDTH / 2 ? 'left' : 'right'} style={{ left: `${left / PLOT_WIDTH * 100}%` }}>
        <time dateTime={cursor.date}>{fullDate.format(calendarUTC(cursor.date))}</time>
        <span data-series="index">{name} <b>{whole.format(cursor.value)}</b></span>
        {cursorMark && benchmark && <span data-series="mark">{benchmark} <b>{whole.format(cursorMark.value)}</b></span>}
        <span>Since start <b data-tone={tone(cursor.value / base - 1)}>{signed((cursor.value / base - 1) * 100)}</b></span>
      </div>}
    </div>
    <div className="own-index-axis-y" aria-hidden="true">
      {scale.ticks.map(tick => <span key={tick.value} style={{ top: `${tick.at / PLOT_HEIGHT * 100}%` }}>
        {whole.format(tick.value)}
      </span>)}
    </div>
    <div className="own-index-axis-x" aria-hidden="true">
      {scale.axis.map(step => <span key={step} data-edge={step === 0 || step === last}
        style={{ left: `${scale.x(step) / PLOT_WIDTH * 100}%` }}>
        {axisLabel.format(calendarUTC(points[step].date))}
      </span>)}
    </div>
  </div>;
}

/** A cesta papel por papel: é a tabela de ganhos e perdas da planilha. */
function Members({ members, up, inside, total, start }: {
  members: IndexMember[];
  up: number;
  inside: number;
  total: number;
  start: string;
}) {
  return <div className="own-index-members">
    <p>{up} up · {inside - up} down since {dayLabel.format(calendarUTC(start))}
      {inside < total && <> · {total - inside} left out, no price that day</>}</p>
    <table aria-label="Index members since start">
      <colgroup><col /><col /><col /><col /></colgroup>
      <thead><tr>
        <th scope="col">Symbol</th>
        <th scope="col">Since start</th>
        <th scope="col">Day</th>
        <th scope="col" title="Share of the basket today: the equal weight drifts with the price">Weight</th>
      </tr></thead>
      <tbody>{members.map(member => <tr key={member.symbol}>
        <th scope="row">{member.symbol}</th>
        <td data-tone={member.inside ? tone(member.change) : undefined}>
          {member.inside ? signed(member.change) : '—'}
        </td>
        <td data-tone={member.day === undefined ? undefined : tone(member.day)}>
          {member.day === undefined ? '—' : signed(member.day)}
        </td>
        <td>{member.inside ? `${member.weight.toFixed(1)}%` : <small title="No price on the start date">Out</small>}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function CustomIndexPanel({ indexes = PREVIEW_INDEXES, selected, prices }: {
  indexes?: CustomIndex[];
  selected?: string;
  prices?: IndexCloses;
}) {
  const [view, setView] = useState('chart');
  const [range, setRange] = useState('ALL');
  const [point, setPoint] = useState<number>();
  const index = indexes.find(item => item.id === selected) ?? indexes[0];
  const data = useMemo(() => {
    if (!index?.symbols.length) return undefined;
    const closes = closesFor(index, prices);
    const series = indexSeries(index.symbols, closes, index.base, index.start);
    if (!series) return undefined;
    const mark = index.benchmark ? indexSeries([index.benchmark], closes, index.base, series.start) : undefined;
    const stats = indexStats(series, index.base);
    const markStats = indexStats(mark, index.base);
    const peak = series.points.reduce((high, item) => Math.max(high, item.value), 0);
    return {
      series, mark, stats, markStats, peak,
      members: indexMembers(index.symbols, closes, series.start),
      fromPeak: stats && peak ? (stats.value / peak - 1) * 100 : 0,
    };
  }, [index, prices]);
  const shown = useMemo(() => data && {
    points: indexWindow(data.series.points, range),
    mark: data.mark && indexWindow(data.mark.points, range),
  }, [data, range]);

  if (!index) return <p className="own-index-empty" role="status">Build an index in settings.</p>;
  if (!data?.stats || !shown) {
    return <p className="own-index-empty" role="status">
      {index.symbols.length ? 'No prices for these symbols yet.' : `${index.name} has no symbols yet.`}
    </p>;
  }

  const spot = point === undefined ? undefined : shown.points[Math.min(point, shown.points.length - 1)];
  const before = spot && shown.points[shown.points.indexOf(spot) - 1];
  const value = spot?.value ?? data.stats.value;
  const day = spot ? before && (spot.value / before.value - 1) * 100 : data.stats.day;
  const since = (value / index.base - 1) * 100;
  const markSpot = spot && shown.mark?.find(item => item.date === spot.date);
  const markValue = markSpot?.value ?? data.markStats?.value;
  const markSince = markValue === undefined ? undefined : (markValue / index.base - 1) * 100;
  const inside = data.members.filter(member => member.inside);
  const best = inside[0];
  const worst = inside[inside.length - 1];
  const up = inside.filter(member => member.change > 0).length;
  const read = spot?.date ?? data.series.points[data.series.points.length - 1].date;

  return <section className="own-index" aria-label={index.name}>
    <div className="own-index-meta">
      <div className="own-index-reading">
        <span className="own-index-tag">{index.name}</span>
        <strong>{whole.format(value)}</strong>
        <span data-tone={day === undefined ? undefined : tone(day)}>{day === undefined ? '—' : signed(day)}</span>
        <small>day</small>
      </div>
      <div className="own-index-controls">
        <time dateTime={read}>{fullDate.format(calendarUTC(read))}</time>
        <select className="market-compact-button" aria-label="Index view" value={view}
          onChange={event => { setView(event.target.value); setPoint(undefined); }}>
          <option value="chart">Chart</option>
          <option value="members">Members</option>
        </select>
        {view === 'chart' && <select className="market-compact-button" aria-label="Chart range" value={range}
          onChange={event => { setRange(event.target.value); setPoint(undefined); }}>
          {INDEX_RANGES.map(item => <option key={item.label} value={item.label}>{item.label}</option>)}
        </select>}
      </div>
    </div>
    {view === 'chart' ? <>
      <div className="own-index-legend">
        <span data-series="index">{index.name} <b>{whole.format(value)}</b>
          <b data-tone={tone(since)}>{signed(since)}</b></span>
        {index.benchmark && markValue !== undefined && markSince !== undefined &&
          <span data-series="mark">{index.benchmark} <b>{whole.format(markValue)}</b>
            <b data-tone={tone(markSince)}>{signed(markSince)}</b></span>}
        <small>Equal weight · {whole.format(index.base)} on {dayLabel.format(calendarUTC(data.series.start))}</small>
      </div>
      <Figure points={shown.points} mark={shown.mark} name={index.name} benchmark={index.benchmark}
        base={index.base} point={point} onPoint={setPoint} />
    </> : <Members members={data.members} up={up} inside={inside.length}
      start={data.series.start} total={index.symbols.length} />}
    <dl className="own-index-summary">
      {index.benchmark && markSince !== undefined && <div>
        <dt>vs {index.benchmark}</dt>
        <dd data-tone={tone(since - markSince)}>{signed(since - markSince)}</dd>
      </div>}
      {best && <div><dt>Best since start</dt>
        <dd>{best.symbol} <b data-tone={tone(best.change)}>{signed(best.change)}</b></dd></div>}
      {worst && worst !== best && <div><dt>Worst since start</dt>
        <dd>{worst.symbol} <b data-tone={tone(worst.change)}>{signed(worst.change)}</b></dd></div>}
      <div><dt title="How far the basket sits below its own high">From peak</dt>
        <dd data-tone={tone(data.fromPeak)}>{data.fromPeak > -0.005 ? 'At high' : signed(data.fromPeak)}</dd></div>
      <div><dt>Members</dt><dd>{data.series.members} of {index.symbols.length}</dd></div>
    </dl>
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
