import { useMemo, useState } from 'react';
import { DEX_TOKENS, DEX_WINDOWS, dexWindowBuckets, dexWindowOf } from './dexFlow.ts';
import { previewDexFlow } from './dexFlowPreview.ts';
import { WHALE_TIERS, defaultWhale, whaleTierOf, whaleTotals, whaleWindowBuckets } from './whaleFlow.ts';
import type { WhaleBucket, WhaleSettings } from './whaleFlow.ts';
import { previewWhaleFlow } from './whaleFlowPreview.ts';

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 240;
const money = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});
const signedMoney = (value: number) => `${value >= 0 ? '+' : '−'}${money.format(Math.abs(value))}`;
const count = new Intl.NumberFormat('en-US');
const hourAxis = new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: 'America/New_York' });
const dayAxis = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
const hourFull = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const tone = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : undefined;
const tokenName = (symbol: string) => DEX_TOKENS.find(token => token.symbol === symbol)?.name;

/** Token, corte de tamanho e janela: os três botões que a pessoa mexe. */
export function WhaleFlowControls({ settings = defaultWhale, onSettings }: {
  settings?: WhaleSettings;
  onSettings: (settings: WhaleSettings) => void;
}) {
  return <div className="news-controls">
    <select aria-label="Token" value={settings.token}
      onChange={event => onSettings({ ...settings, token: event.target.value })}>
      {DEX_TOKENS.map(token => <option key={token.symbol} value={token.symbol}>
        {token.symbol} · {token.name}
      </option>)}
    </select>
    <select aria-label="Trade size" value={settings.tier}
      onChange={event => onSettings({ ...settings, tier: event.target.value })}>
      {WHALE_TIERS.map(tier => <option key={tier.id} value={tier.id}>{tier.name}</option>)}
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

function Flow({ whale, all, days, hours, point, onPoint }: {
  whale: WhaleBucket[];
  /** O giro de todo mundo, desenhado atrás só para dar a proporção. */
  all: { buy: number; sell: number }[];
  days: boolean;
  hours: boolean;
  point?: number;
  onPoint: (point?: number) => void;
}) {
  const scale = useMemo(() => {
    const top = Math.max(1, ...all.map(item => Math.max(item.buy, item.sell)),
      ...whale.map(item => Math.max(item.buy, item.sell)));
    const half = PLOT_HEIGHT / 2;
    const step = PLOT_WIDTH / Math.max(whale.length, 1);
    const height = (value: number) => value / top * (half - 6);
    return { top, half, step, height };
  }, [whale, all]);

  const last = whale.length - 1;
  const position = Math.min(point ?? last, last);
  const cursor = whale[position];
  const crowd = all[position];
  const left = position * scale.step + scale.step / 2;
  /* A barra da baleia é mais estreita e fica dentro da do giro de todo mundo: a
     proporção se lê de relance, sem precisar de outro número. */
  const width = Math.max(scale.step * 0.44, 1);
  const crowdWidth = Math.max(scale.step * 0.84, 1.6);
  const axis = Array.from({ length: Math.min(5, whale.length) }, (_, slot) =>
    whale.length < 2 ? 0 : Math.round(last * slot / (Math.min(5, whale.length) - 1)));

  return <div className="dex-flow-chart">
    <div className="dex-flow-plot">
      <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Large trade buy and sell volume by period. Use the left and right arrow keys to inspect periods."
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (!bounds.width) return;
          const part = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
          onPoint(Math.min(last, Math.floor(part * whale.length)));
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
        {axis.map(slot => <line key={slot} data-time="" y1={0} y2={PLOT_HEIGHT}
          x1={slot * scale.step + scale.step / 2} x2={slot * scale.step + scale.step / 2} />)}
        {all.map((item, slot) => <g key={slot} className="whale-crowd">
          <rect x={slot * scale.step + (scale.step - crowdWidth) / 2} width={crowdWidth}
            y={scale.half - scale.height(item.buy)} height={Math.max(scale.height(item.buy), .4)} />
          <rect x={slot * scale.step + (scale.step - crowdWidth) / 2} width={crowdWidth}
            y={scale.half} height={Math.max(scale.height(item.sell), .4)} />
        </g>)}
        {whale.map((item, slot) => <g key={item.at} data-on={slot === point || undefined}>
          <rect className="dex-flow-buy" x={slot * scale.step + (scale.step - width) / 2} width={width}
            y={scale.half - scale.height(item.buy)} height={Math.max(scale.height(item.buy), .4)} />
          <rect className="dex-flow-sell" x={slot * scale.step + (scale.step - width) / 2} width={width}
            y={scale.half} height={Math.max(scale.height(item.sell), .4)} />
        </g>)}
        <line data-base="" x1={0} x2={PLOT_WIDTH} y1={scale.half} y2={scale.half} />
        {point !== undefined && <line className="dex-flow-crosshair" x1={left} x2={left} y1={0} y2={PLOT_HEIGHT} />}
      </svg>
      {point !== undefined && cursor && <div className="own-index-tooltip dex-flow-tooltip" role="status"
        data-side={left > PLOT_WIDTH / 2 ? 'left' : 'right'} style={{ left: `${left / PLOT_WIDTH * 100}%` }}>
        <time dateTime={cursor.at}>{(hours ? hourFull : dayAxis).format(new Date(cursor.at))}</time>
        <span data-series="buy">Bought <b>{money.format(cursor.buy)}</b></span>
        <span data-series="sell">Sold <b>{money.format(cursor.sell)}</b></span>
        <span>{count.format(cursor.trades)} prints{crowd ? ` · ${Math.round(
          (cursor.buy + cursor.sell) / ((crowd.buy + crowd.sell) || 1) * 100)}% of volume` : ''}</span>
      </div>}
    </div>
    <div className="dex-flow-axis-y" aria-hidden="true">
      <span style={{ top: '0%' }}>{money.format(scale.top)}</span>
      <span style={{ top: '50%' }}>0</span>
      <span style={{ top: '100%' }}>{money.format(scale.top)}</span>
    </div>
    <div className="own-index-axis-x dex-flow-axis-x" aria-hidden="true">
      {axis.map(slot => <span key={slot} data-edge={slot === 0 || slot === last}
        style={{ left: `${(slot * scale.step + scale.step / 2) / PLOT_WIDTH * 100}%` }}>
        {(days ? dayAxis : hourAxis).format(new Date(whale[slot].at))}
      </span>)}
    </div>
  </div>;
}

export function WhaleFlow({ settings = defaultWhale, flow }: {
  settings?: WhaleSettings;
  flow?: WhaleBucket[];
}) {
  const [point, setPoint] = useState<number>();
  const now = useMemo(() => new Date(), []);
  const range = dexWindowOf(settings.window);
  const tier = whaleTierOf(settings.tier);
  const whale = useMemo(() => {
    const source = flow?.length ? flow : previewWhaleFlow(settings.token, settings.tier, now);
    return whaleWindowBuckets(source, settings.window, now);
  }, [flow, settings.token, settings.tier, settings.window, now]);
  const all = useMemo(() =>
    dexWindowBuckets(previewDexFlow(settings.token, now), settings.window, now),
    [settings.token, settings.window, now]);
  const totals = useMemo(() => whaleTotals(whale, all), [whale, all]);

  if (!whale.length) return <p className="news-empty" role="status">No large trades for {settings.token} yet.</p>;
  const cursor = point === undefined ? undefined : whale[Math.min(point, whale.length - 1)];
  const net = cursor ? cursor.buy - cursor.sell : totals.net;
  return <section className="own-index dex-flow whale-flow" aria-label={`${settings.token} large trade volume`}>
    <div className="own-index-meta">
      <div className="own-index-reading">
        <span className="own-index-tag">{settings.token} {tier.name}</span>
        <strong data-tone={tone(net)}>{signedMoney(net)}</strong>
        <small>{cursor ? 'net this bar' : `net ${range.name}`}</small>
      </div>
      <div className="own-index-controls">
        <span>{totals.share.toFixed(0)}% of volume</span>
        <time dateTime={whale[whale.length - 1].at}>
          {hourFull.format(new Date(whale[whale.length - 1].at))}
        </time>
      </div>
    </div>
    <div className="own-index-legend">
      <span data-series="buy">Bought <b>{money.format(totals.buy)}</b></span>
      <span data-series="sell">Sold <b>{money.format(totals.sell)}</b></span>
      <span data-series="crowd">Everyone</span>
      <small>
        {tokenName(settings.token)} · {count.format(totals.trades)} prints ·
        {' '}{money.format(totals.print)} each on average
      </small>
    </div>
    <Flow whale={whale} all={all} days={range.hours > 24} hours={range.bucket < 24}
      point={point} onPoint={setPoint} />
    <dl className="own-index-summary">
      <div><dt>Bought</dt><dd data-tone="up">{money.format(totals.buy)}</dd></div>
      <div><dt>Sold</dt><dd data-tone="down">{money.format(totals.sell)}</dd></div>
      <div><dt>Net {range.name}</dt><dd data-tone={tone(totals.net)}>{signedMoney(totals.net)}</dd></div>
      {totals.heaviest && <div>
        <dt title="The bar where the large money moved the most">Heaviest</dt>
        <dd data-tone={tone(totals.heaviest.buy - totals.heaviest.sell)}>
          {(range.bucket < 24 ? hourFull : dayAxis).format(new Date(totals.heaviest.at))}{' '}
          {signedMoney(totals.heaviest.buy - totals.heaviest.sell)}
        </dd>
      </div>}
    </dl>
  </section>;
}
