import { useMemo, useState } from 'react';
import { DEX_TOKENS, defaultDexFlow, dexPeriodLabel, dexWindowBuckets, dexWindowOf } from './dexFlow.ts';
import type { DexBucket, DexFlowSettings } from './dexFlow.ts';
import { CVD_DIVERGENCE, cvdReading, cvdSeries } from './onChainCvd.ts';
import type { CvdPoint } from './onChainCvd.ts';

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 240;
const money = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});
const quote = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumSignificantDigits: 5,
});
const signedMoney = (value: number) => `${value >= 0 ? '+' : '−'}${money.format(Math.abs(value))}`;
const percent = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
const hourAxis = new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: 'America/New_York' });
const dayAxis = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
const hourFull = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const tone = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : undefined;
const tokenName = (symbol: string) => DEX_TOKENS.find(token => token.symbol === symbol)?.name;

function Curve({ points, days, hours, point, onPoint }: {
  points: CvdPoint[];
  days: boolean;
  hours: boolean;
  point?: number;
  onPoint: (point?: number) => void;
}) {
  const scale = useMemo(() => {
    const values = points.map(item => item.cvd);
    const high = Math.max(0, ...values);
    const low = Math.min(0, ...values);
    const pad = (high - low) * 0.08 || 1;
    const top = high + pad;
    const bottom = low - pad;
    const quotes = points.map(item => item.price).filter((value): value is number => value !== undefined);
    const priceHigh = Math.max(...quotes);
    const priceLow = Math.min(...quotes);
    const pricePad = (priceHigh - priceLow) * 0.12 || 1;
    const x = (position: number) => points.length > 1 ? position / (points.length - 1) * PLOT_WIDTH : PLOT_WIDTH / 2;
    const y = (value: number) => (top - value) / (top - bottom) * PLOT_HEIGHT;
    const priceY = (value: number) =>
      (priceHigh + pricePad - value) / (priceHigh - priceLow + pricePad * 2) * PLOT_HEIGHT;
    const line = points.map((item, position) => `${x(position).toFixed(2)},${y(item.cvd).toFixed(2)}`).join(' ');
    const priceLine = quotes.length === points.length
      ? points.map((item, position) => `${x(position).toFixed(2)},${priceY(item.price ?? 0).toFixed(2)}`).join(' ')
      : undefined;
    const ticks = [0, .25, .5, .75, 1].map(part => ({ value: top - (top - bottom) * part, at: part * PLOT_HEIGHT }));
    const count = Math.min(5, points.length);
    const axis = Array.from({ length: count }, (_, slot) =>
      count === 1 ? 0 : Math.round((points.length - 1) * slot / (count - 1)));
    return { x, y, line, priceLine, ticks, axis, zero: y(0) };
  }, [points]);

  const last = points.length - 1;
  const position = Math.min(point ?? last, last);
  const cursor = points[position];
  const left = scale.x(position);

  return <div className="dex-flow-chart">
    <div className="dex-flow-plot">
      <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Cumulative volume delta with price. Use the left and right arrow keys to inspect periods."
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
        {scale.ticks.map(tick => <line key={tick.at} x1={0} x2={PLOT_WIDTH} y1={tick.at} y2={tick.at} />)}
        {scale.axis.map(slot => <line key={slot} data-time="" x1={scale.x(slot)} x2={scale.x(slot)} y1={0} y2={PLOT_HEIGHT} />)}
        <polygon className="cvd-area" points={`0,${scale.zero} ${scale.line} ${PLOT_WIDTH},${scale.zero}`} />
        {scale.priceLine && <polyline data-series="price" points={scale.priceLine} />}
        <polyline data-series="cvd" points={scale.line} />
        <line data-base="" x1={0} x2={PLOT_WIDTH} y1={scale.zero} y2={scale.zero} />
        {point !== undefined && <line className="dex-flow-crosshair" x1={left} x2={left} y1={0} y2={PLOT_HEIGHT} />}
      </svg>
      <span className="own-index-dot" aria-hidden="true"
        style={{ left: `${left / PLOT_WIDTH * 100}%`, top: `${scale.y(cursor.cvd) / PLOT_HEIGHT * 100}%` }} />
      {point !== undefined && <div className="own-index-tooltip dex-flow-tooltip" role="status"
        data-side={left > PLOT_WIDTH / 2 ? 'left' : 'right'} style={{ left: `${left / PLOT_WIDTH * 100}%` }}>
        <time dateTime={cursor.at}>{(hours ? hourFull : dayAxis).format(new Date(cursor.at))}</time>
        <span data-series="cvd">CVD <b>{signedMoney(cursor.cvd)}</b></span>
        <span>This bar <b data-tone={tone(cursor.delta)}>{signedMoney(cursor.delta)}</b></span>
        {cursor.price !== undefined && <span data-series="price">Price <b>{quote.format(cursor.price)}</b></span>}
      </div>}
    </div>
    <div className="own-index-axis-y" aria-hidden="true">
      {scale.ticks.map(tick => <span key={tick.at} style={{ top: `${tick.at / PLOT_HEIGHT * 100}%` }}>
        {signedMoney(tick.value)}
      </span>)}
    </div>
    <div className="own-index-axis-x dex-flow-axis-x" aria-hidden="true">
      {scale.axis.map(slot => <span key={slot} data-edge={slot === 0 || slot === last}
        style={{ left: `${scale.x(slot) / PLOT_WIDTH * 100}%` }}>
        {(days ? dayAxis : hourAxis).format(new Date(points[slot].at))}
      </span>)}
    </div>
  </div>;
}

export function OnChainCvd({ settings = defaultDexFlow, flow }: {
  settings?: DexFlowSettings;
  flow?: DexBucket[];
}) {
  const [point, setPoint] = useState<number>();
  const now = useMemo(() => new Date(), [flow]);
  const range = dexWindowOf(settings.window);
  const period = dexPeriodLabel(flow, range, now);
  const points = useMemo(() => {
    const source = flow ?? [];
    return cvdSeries(dexWindowBuckets(source, settings.window, now));
  }, [flow, settings.token, settings.window, now]);
  const reading = useMemo(() => cvdReading(points), [points]);

  if (!reading) return <p className="news-empty" role="status">No on-chain flow for {settings.token} yet.</p>;
  const cursor = point === undefined ? undefined : points[Math.min(point, points.length - 1)];
  const shown = cursor?.cvd ?? reading.cvd;
  const price = cursor ? cursor.price : points[points.length - 1].price;
  const state = CVD_DIVERGENCE[reading.divergence];
  return <section className="own-index dex-flow on-chain-cvd" aria-label={`${settings.token} cumulative volume delta`}>
    <div className="own-index-meta">
      <div className="own-index-reading">
        <span className="own-index-tag">{settings.token}</span>
        <strong data-tone={tone(shown)}>{signedMoney(shown)}</strong>
        <small>{cursor ? 'cvd at this bar' : `cvd ${period}`}</small>
      </div>
      <div className="own-index-controls">
        {reading.priceChange !== undefined && <span className="cvd-state" data-state={reading.divergence} title={state.note}>{state.name}</span>}
        {price !== undefined && <time dateTime={cursor?.at ?? points[points.length - 1].at}>{quote.format(price)}</time>}
      </div>
    </div>
    <div className="own-index-legend">
      <span data-series="cvd">CVD <b data-tone={tone(reading.cvd)}>{signedMoney(reading.cvd)}</b></span>
      {reading.priceChange !== undefined && <span data-series="price">
        {settings.token} <b data-tone={tone(reading.priceChange)}>{percent(reading.priceChange)}</b>
      </span>}
      <small>
        {tokenName(settings.token)} · {range.bucket === 24 ? 'daily' : `${range.bucket}h`} bars ·
        {' '}starts from zero at the left edge
      </small>
    </div>
    <Curve points={points} days={range.hours > 24} hours={range.bucket < 24} point={point} onPoint={setPoint} />
    <dl className="own-index-summary">
      <div><dt>CVD {period}</dt><dd data-tone={tone(reading.cvd)}>{signedMoney(reading.cvd)}</dd></div>
      <div><dt>Peak</dt><dd data-tone="up">
        {signedMoney(reading.peak.cvd)} <b>{(range.bucket < 24 ? hourFull : dayAxis).format(new Date(reading.peak.at))}</b>
      </dd></div>
      <div><dt>Trough</dt><dd data-tone="down">
        {signedMoney(reading.trough.cvd)} <b>{(range.bucket < 24 ? hourFull : dayAxis).format(new Date(reading.trough.at))}</b>
      </dd></div>
      {reading.priceChange !== undefined && <div>
        <dt>Price {period}</dt>
        <dd data-tone={tone(reading.priceChange)}>{percent(reading.priceChange)}</dd>
      </div>}
    </dl>
  </section>;
}
