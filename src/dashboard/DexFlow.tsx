import { useMemo, useState } from 'react';
import { DEX_TOKENS, DEX_WINDOWS, defaultDexFlow, dexTotals, dexWindowBuckets, dexWindowOf } from './dexFlow.ts';
import type { DexBucket, DexFlowSettings } from './dexFlow.ts';
import { previewDexFlow } from './dexFlowPreview.ts';

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 240;
const money = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});
const signedMoney = (value: number) => `${value >= 0 ? '+' : '−'}${money.format(Math.abs(value))}`;
const hourAxis = new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: 'America/New_York' });
const dayAxis = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
const hourFull = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const tone = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : undefined;
const tokenName = (symbol: string) => DEX_TOKENS.find(token => token.symbol === symbol)?.name;

/** O token e a janela: é o que a pessoa troca o tempo todo, então fica no topo. */
export function DexFlowControls({ settings = defaultDexFlow, onSettings }: {
  settings?: DexFlowSettings;
  onSettings: (settings: DexFlowSettings) => void;
}) {
  return <div className="news-controls">
    <select aria-label="Token" value={settings.token}
      onChange={event => onSettings({ ...settings, token: event.target.value })}>
      {DEX_TOKENS.map(token => <option key={token.symbol} value={token.symbol}>
        {token.symbol} · {token.name}
      </option>)}
    </select>
    <div className="news-feeds" role="group" aria-label="Flow window">
      {DEX_WINDOWS.map(item => <button key={item.id} type="button" data-on={settings.window === item.id || undefined}
        aria-pressed={settings.window === item.id} onClick={() => onSettings({ ...settings, window: item.id })}>
        {item.name}
      </button>)}
    </div>
    <small className="seasonality-source">Simulated data</small>
  </div>;
}

function Flow({ buckets, days, hours, point, onPoint }: {
  buckets: DexBucket[];
  /** O eixo mostra o dia quando a janela passa de um pregão. */
  days: boolean;
  /** A barra é de um dia inteiro, então a etiqueta não precisa de hora. */
  hours: boolean;
  point?: number;
  onPoint: (point?: number) => void;
}) {
  const scale = useMemo(() => {
    const top = buckets.reduce((high, item) => Math.max(high, item.buy, item.sell), 0) || 1;
    const half = PLOT_HEIGHT / 2;
    const step = PLOT_WIDTH / Math.max(buckets.length, 1);
    const height = (value: number) => value / top * (half - 6);
    const net = buckets.map((item, position) =>
      `${(position * step + step / 2).toFixed(2)},${(half - height(item.buy - item.sell)).toFixed(2)}`).join(' ');
    const count = Math.min(5, buckets.length);
    const axis = Array.from({ length: count }, (_, slot) =>
      count === 1 ? 0 : Math.round((buckets.length - 1) * slot / (count - 1)));
    return { top, half, step, height, net, axis };
  }, [buckets]);

  const last = buckets.length - 1;
  const position = Math.min(point ?? last, last);
  const cursor = buckets[position];
  const left = position * scale.step + scale.step / 2;
  const width = Math.max(scale.step * 0.68, 1);

  return <div className="dex-flow-chart">
    <div className="dex-flow-plot">
      <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Buy and sell volume by period. Use the left and right arrow keys to inspect periods."
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (!bounds.width) return;
          const part = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
          onPoint(Math.min(last, Math.floor(part * buckets.length)));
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
        {[.25, .75].map(part => <line key={part} x1={0} x2={PLOT_WIDTH} y1={part * PLOT_HEIGHT} y2={part * PLOT_HEIGHT} />)}
        {scale.axis.map(slot => <line key={slot} data-time="" y1={0} y2={PLOT_HEIGHT}
          x1={slot * scale.step + scale.step / 2} x2={slot * scale.step + scale.step / 2} />)}
        {buckets.map((item, slot) => <g key={item.at} data-on={slot === point || undefined}>
          <rect className="dex-flow-buy" x={slot * scale.step + (scale.step - width) / 2} width={width}
            y={scale.half - scale.height(item.buy)} height={Math.max(scale.height(item.buy), .4)} />
          <rect className="dex-flow-sell" x={slot * scale.step + (scale.step - width) / 2} width={width}
            y={scale.half} height={Math.max(scale.height(item.sell), .4)} />
        </g>)}
        <polyline className="dex-flow-net" points={scale.net} />
        <line data-base="" x1={0} x2={PLOT_WIDTH} y1={scale.half} y2={scale.half} />
        {point !== undefined && <line className="dex-flow-crosshair" x1={left} x2={left} y1={0} y2={PLOT_HEIGHT} />}
      </svg>
      {point !== undefined && cursor && <div className="own-index-tooltip dex-flow-tooltip" role="status"
        data-side={left > PLOT_WIDTH / 2 ? 'left' : 'right'} style={{ left: `${left / PLOT_WIDTH * 100}%` }}>
        <time dateTime={cursor.at}>{(hours ? hourFull : dayAxis).format(new Date(cursor.at))}</time>
        <span data-series="buy">Bought <b>{money.format(cursor.buy)}</b></span>
        <span data-series="sell">Sold <b>{money.format(cursor.sell)}</b></span>
        <span>Net <b data-tone={tone(cursor.buy - cursor.sell)}>{signedMoney(cursor.buy - cursor.sell)}</b></span>
      </div>}
    </div>
    <div className="dex-flow-axis-y" aria-hidden="true">
      <span style={{ top: '0%' }}>{money.format(scale.top)}</span>
      <span style={{ top: '50%' }}>0</span>
      <span style={{ top: '100%' }}>{money.format(scale.top)}</span>
    </div>
    <div className="own-index-axis-x dex-flow-axis-x" aria-hidden="true">
      {scale.axis.map(slot => <span key={slot} data-edge={slot === 0 || slot === last}
        style={{ left: `${(slot * scale.step + scale.step / 2) / PLOT_WIDTH * 100}%` }}>
        {(days ? dayAxis : hourAxis).format(new Date(buckets[slot].at))}
      </span>)}
    </div>
  </div>;
}

export function DexFlow({ settings = defaultDexFlow, flow }: {
  settings?: DexFlowSettings;
  flow?: DexBucket[];
}) {
  const [point, setPoint] = useState<number>();
  const now = useMemo(() => new Date(), []);
  const range = dexWindowOf(settings.window);
  const buckets = useMemo(() => {
    const source = flow?.length ? flow : previewDexFlow(settings.token, now);
    return dexWindowBuckets(source, settings.window, now);
  }, [flow, settings.token, settings.window, now]);
  const totals = useMemo(() => dexTotals(buckets), [buckets]);

  if (!buckets.length) {
    return <p className="news-empty" role="status">No on-chain flow for {settings.token} yet.</p>;
  }
  const cursor = point === undefined ? undefined : buckets[Math.min(point, buckets.length - 1)];
  const net = cursor ? cursor.buy - cursor.sell : totals.net;
  const share = cursor ? (cursor.buy + cursor.sell ? cursor.buy / (cursor.buy + cursor.sell) * 100 : 50) : totals.share;
  const heaviest = totals.heaviest;
  return <section className="own-index dex-flow" aria-label={`${settings.token} buy and sell volume`}>
    <div className="own-index-meta">
      <div className="own-index-reading">
        <span className="own-index-tag">{settings.token}</span>
        <strong data-tone={tone(net)}>{signedMoney(net)}</strong>
        <small>{cursor ? 'net this bar' : `net ${range.name}`}</small>
      </div>
      <div className="own-index-controls">
        <span>{Math.round(share)}% bought</span>
        <time dateTime={buckets[buckets.length - 1].at}>
          {hourFull.format(new Date(buckets[buckets.length - 1].at))}
        </time>
      </div>
    </div>
    <div className="own-index-legend">
      <span data-series="buy">Bought <b>{money.format(totals.buy)}</b></span>
      <span data-series="sell">Sold <b>{money.format(totals.sell)}</b></span>
      <span data-series="net">Net</span>
      <small>{tokenName(settings.token)} · {range.bucket === 24 ? 'daily' : `${range.bucket}h`} bars · all DEXes</small>
    </div>
    <Flow buckets={buckets} days={range.hours > 24} hours={range.bucket < 24} point={point} onPoint={setPoint} />
    <dl className="own-index-summary">
      <div><dt>Bought</dt><dd data-tone="up">{money.format(totals.buy)}</dd></div>
      <div><dt>Sold</dt><dd data-tone="down">{money.format(totals.sell)}</dd></div>
      <div><dt>Net {range.name}</dt><dd data-tone={tone(totals.net)}>{signedMoney(totals.net)}</dd></div>
      {heaviest && <div>
        <dt title="The bar with the biggest net flow in the window">Heaviest</dt>
        <dd data-tone={tone(heaviest.buy - heaviest.sell)}>
          {(range.bucket < 24 ? hourFull : dayAxis).format(new Date(heaviest.at))}{' '}
          {signedMoney(heaviest.buy - heaviest.sell)}
        </dd>
      </div>}
    </dl>
  </section>;
}
