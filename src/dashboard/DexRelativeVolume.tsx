import { useMemo, useState } from 'react';
import { DEX_TOKENS, defaultDexFlow, dexWindowOf } from './dexFlow.ts';
import type { DexBucket, DexFlowSettings } from './dexFlow.ts';
import { rvolFromPoolVolume, rvolReading, rvolSeries, rvolState, rvolStateName } from './dexRelativeVolume.ts';
import type { PoolVolumeBar, RvolPoint } from './dexRelativeVolume.ts';
import { historyPilot } from '../chart/historyPilot.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { feedState, useDelivery } from '../monitor/delivery.ts';

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 240;
const money = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});
const times = (value: number) => `${value.toFixed(value >= 10 ? 0 : 1)}×`;
const hourAxis = new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: 'America/New_York' });
const dayAxis = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
const hourFull = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const tokenName = (symbol: string) => DEX_TOKENS.find(token => token.symbol === symbol)?.name;

function Bars({ points, days, hours, point, onPoint }: {
  points: RvolPoint[];
  days: boolean;
  hours: boolean;
  point?: number;
  onPoint: (point?: number) => void;
}) {
  const scale = useMemo(() => {
    const top = Math.max(2.2, ...points.map(item => item.ratio)) * 1.08;
    const step = PLOT_WIDTH / Math.max(points.length, 1);
    const y = (ratio: number) => PLOT_HEIGHT - Math.min(ratio, top) / top * PLOT_HEIGHT;
    const count = Math.min(5, points.length);
    const axis = Array.from({ length: count }, (_, slot) =>
      count === 1 ? 0 : Math.round((points.length - 1) * slot / (count - 1)));
    const ticks = [1, 2, 3, 4, 6, 8].filter(tick => tick < top);
    return { top, step, y, axis, ticks };
  }, [points]);

  const last = points.length - 1;
  const position = Math.min(point ?? last, last);
  const cursor = points[position];
  const left = position * scale.step + scale.step / 2;
  const width = Math.max(scale.step * 0.68, 1);

  return <div className="dex-flow-chart">
    <div className="dex-flow-plot">
      <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Volume against the usual for the time of day. Use the left and right arrow keys to inspect periods."
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (!bounds.width) return;
          const part = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
          onPoint(Math.min(last, Math.floor(part * points.length)));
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
        {scale.ticks.filter(tick => tick !== 1).map(tick =>
          <line key={tick} x1={0} x2={PLOT_WIDTH} y1={scale.y(tick)} y2={scale.y(tick)} />)}
        {scale.axis.map(slot => <line key={slot} data-time="" y1={0} y2={PLOT_HEIGHT}
          x1={slot * scale.step + scale.step / 2} x2={slot * scale.step + scale.step / 2} />)}
        {points.map((item, slot) => <rect key={item.at} data-side={item.net === undefined ? 'total' : item.net > 0 ? 'buy' : 'sell'}
          data-on={slot === point || undefined} className={item.net === undefined ? 'dex-volume-total' : item.net > 0 ? 'dex-flow-buy' : 'dex-flow-sell'}
          x={slot * scale.step + (scale.step - width) / 2} width={width}
          y={scale.y(item.ratio)} height={Math.max(PLOT_HEIGHT - scale.y(item.ratio), .4)} />)}
        <line data-base="" x1={0} x2={PLOT_WIDTH} y1={scale.y(1)} y2={scale.y(1)} />
        {point !== undefined && <line className="dex-flow-crosshair" x1={left} x2={left} y1={0} y2={PLOT_HEIGHT} />}
      </svg>
      {point !== undefined && cursor && <div className="own-index-tooltip dex-flow-tooltip" role="status"
        data-side={left > PLOT_WIDTH / 2 ? 'left' : 'right'} style={{ left: `${left / PLOT_WIDTH * 100}%` }}>
        <time dateTime={cursor.at}>{(hours ? hourFull : dayAxis).format(new Date(cursor.at))}</time>
        <span data-series="rvol">Relative <b>{times(cursor.ratio)}</b></span>
        <span>Traded <b>{money.format(cursor.volume)}</b></span>
        <span>Usual <b>{money.format(cursor.usual)}</b></span>
      </div>}
    </div>
    <div className="own-index-axis-y" aria-hidden="true">
      {scale.ticks.map(tick => <span key={tick} style={{ top: `${scale.y(tick) / PLOT_HEIGHT * 100}%` }}>
        {times(tick)}
      </span>)}
    </div>
    <div className="own-index-axis-x dex-flow-axis-x" aria-hidden="true">
      {scale.axis.map(slot => <span key={slot} data-edge={slot === 0 || slot === last}
        style={{ left: `${(slot * scale.step + scale.step / 2) / PLOT_WIDTH * 100}%` }}>
        {(days ? dayAxis : hourAxis).format(new Date(points[slot].at))}
      </span>)}
    </div>
  </div>;
}

function validPoolVolume(value: unknown): value is { pool: string; network: string; volume: PoolVolumeBar[] } {
  const feed = value as { pool: string; network: string; volume: PoolVolumeBar[] };
  return !!feed && typeof feed.pool === 'string' && typeof feed.network === 'string' &&
    Array.isArray(feed.volume) && feed.volume.every(bar =>
      bar && typeof bar.at === 'string' && Number.isFinite(Date.parse(bar.at)) && Number.isFinite(bar.volume) && bar.volume >= 0);
}

export function DexRelativeVolume({ settings = defaultDexFlow, flow }: {
  settings?: DexFlowSettings;
  flow?: DexBucket[];
}) {
  const [point, setPoint] = useState<number>();
  const now = useMemo(() => new Date(), []);
  const range = dexWindowOf(settings.window);
  const feed = usePanelFeed(historyPilot && !flow?.length ? '/api/dex-trades?' +
    new URLSearchParams({ token: settings.token, kind: 'volume' }) : undefined, validPoolVolume, 900_000);
  const points = useMemo(() => {
    return feed.data ? rvolFromPoolVolume(feed.data.volume, settings.window) : rvolSeries(flow ?? [], settings.window, now);
  }, [flow, feed.data, settings.window, now]);
  const reading = useMemo(() => rvolReading(points), [points]);
  // Too little history for a reading is an empty panel, not a full delivery.
  useDelivery('dex', 'dex-rvol', feed.denied ? undefined : feedState(feed.status, !!feed.data && !!reading), feed.data);

  if (!reading) return <p className="news-empty" role="status">
    {feed.status === 'loading' ? 'Loading pool volume…' : `No usable volume history for ${settings.token}.`}
    {feed.status === 'failed' && <> <button type="button" onClick={feed.retry}>Retry</button></>}
  </p>;
  const cursor = point === undefined ? undefined : points[Math.min(point, points.length - 1)];
  const shown = cursor ?? reading.now;
  const state = rvolState(shown.ratio);
  return <section className="own-index dex-flow dex-rvol" aria-label={`${settings.token} relative volume`}>
    <div className="own-index-meta">
      <div className="own-index-reading">
        <span className="own-index-tag">{settings.token}</span>
        <strong data-state={state}>{times(shown.ratio)}</strong>
        <small>{cursor ? 'of the usual at this hour' : 'of the usual right now'}</small>
      </div>
      <div className="own-index-controls">
        <span className="cvd-state" data-rvol={state}>{rvolStateName(state)}</span>
        <time dateTime={shown.at}>{(range.bucket < 24 ? hourFull : dayAxis).format(new Date(shown.at))}</time>
      </div>
    </div>
    <div className="own-index-legend">
      {feed.data ? <span>{feed.data.pool} · {feed.data.network} · GeckoTerminal</span> : <>
        <span data-series="buy">Net buying</span>
        <span data-series="sell">Net selling</span>
      </>}
      <small>
        {tokenName(settings.token)} · {range.bucket === 24 ? 'daily' : `${range.bucket}h`} bars ·
        {' '}usual is the median of the same hours over 30 days
      </small>
    </div>
    <Bars points={points} days={range.hours > 24} hours={range.bucket < 24} point={point} onPoint={setPoint} />
    <dl className="own-index-summary">
      <div><dt>Traded {range.name}</dt><dd>{money.format(reading.volume)}</dd></div>
      <div><dt title="The window against what those hours usually trade">Window</dt>
        <dd data-state={rvolState(reading.window)}>{times(reading.window)}</dd></div>
      <div><dt>Busiest</dt><dd data-state={rvolState(reading.peak.ratio)}>
        {times(reading.peak.ratio)} <b>{(range.bucket < 24 ? hourFull : dayAxis).format(new Date(reading.peak.at))}</b>
      </dd></div>
      <div><dt>Usual bar</dt><dd>{money.format(shown.usual)}</dd></div>
    </dl>
  </section>;
}
