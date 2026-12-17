import { useMemo, useState } from 'react';
import { DEX_TOKENS, DEX_WINDOWS, dexWindowOf } from './dexFlow.ts';
import { WHALE_TIERS, whaleTierOf } from './whaleFlow.ts';
import {
  defaultTransfers, transferMoved, transferTotals, transferWindowBuckets,
} from './largeTransfers.ts';
import type { TransferBucket, TransferSettings } from './largeTransfers.ts';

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
const tokenName = (symbol: string) => DEX_TOKENS.find(token => token.symbol === symbol)?.name;

/** Entrar em corretora é oferta chegando, então o sinal é lido ao contrário do fluxo. */
const supplyTone = (net: number) => net > 0 ? 'down' : net < 0 ? 'up' : undefined;

export function LargeTransferControls({ settings = defaultTransfers, onSettings }: {
  settings?: TransferSettings;
  onSettings: (settings: TransferSettings) => void;
}) {
  return <div className="news-controls">
    <select aria-label="Token" value={settings.token}
      onChange={event => onSettings({ ...settings, token: event.target.value })}>
      {DEX_TOKENS.map(token => <option key={token.symbol} value={token.symbol}>
        {token.symbol} · {token.name}
      </option>)}
    </select>
    <select aria-label="Transfer size" value={settings.tier}
      onChange={event => onSettings({ ...settings, tier: event.target.value })}>
      {WHALE_TIERS.map(tier => <option key={tier.id} value={tier.id}>{tier.name}</option>)}
    </select>
    <div className="news-feeds" role="group" aria-label="Flow window">
      {DEX_WINDOWS.map(item => <button key={item.id} type="button" data-on={settings.window === item.id || undefined}
        aria-pressed={settings.window === item.id} onClick={() => onSettings({ ...settings, window: item.id })}>
        {item.name}
      </button>)}
    </div>
  </div>;
}

function Moves({ buckets, days, hours, point, onPoint, sample }: {
  sample?: boolean;
  buckets: TransferBucket[];
  days: boolean;
  hours: boolean;
  point?: number;
  onPoint: (point?: number) => void;
}) {
  const scale = useMemo(() => {
    const top = Math.max(1, ...buckets.map(transferMoved));
    const step = PLOT_WIDTH / Math.max(buckets.length, 1);
    const height = (value: number) => value / top * (PLOT_HEIGHT - 6);
    return { top, step, height };
  }, [buckets]);

  const last = buckets.length - 1;
  const position = Math.min(point ?? last, last);
  const cursor = buckets[position];
  const left = position * scale.step + scale.step / 2;
  const width = Math.max(scale.step * 0.68, 1);
  const axis = Array.from({ length: Math.min(5, buckets.length) }, (_, slot) =>
    buckets.length < 2 ? 0 : Math.round(last * slot / (Math.min(5, buckets.length) - 1)));

  return <div className="dex-flow-chart">
    <div className="dex-flow-plot">
      <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Large transfers by period, split by where the money went. Use the left and right arrow keys to inspect periods."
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
        {[.25, .5, .75].map(part => <line key={part} x1={0} x2={PLOT_WIDTH}
          y1={part * PLOT_HEIGHT} y2={part * PLOT_HEIGHT} />)}
        {axis.map(slot => <line key={slot} data-time="" y1={0} y2={PLOT_HEIGHT}
          x1={slot * scale.step + scale.step / 2} x2={slot * scale.step + scale.step / 2} />)}
        {buckets.map((item, slot) => {
          const x = slot * scale.step + (scale.step - width) / 2;
          const into = scale.height(item.toExchange);
          const out = scale.height(item.fromExchange);
          const rest = scale.height(item.between);
          return <g key={item.at} data-on={slot === point || undefined}>
            <rect className="move-into" x={x} width={width} y={PLOT_HEIGHT - into} height={Math.max(into, .4)} />
            <rect className="move-out" x={x} width={width} y={PLOT_HEIGHT - into - out} height={Math.max(out, .4)} />
            <rect className="move-between" x={x} width={width}
              y={PLOT_HEIGHT - into - out - rest} height={Math.max(rest, .4)} />
          </g>;
        })}
        {point !== undefined && <line className="dex-flow-crosshair" x1={left} x2={left} y1={0} y2={PLOT_HEIGHT} />}
      </svg>
      {point !== undefined && cursor && <div className="own-index-tooltip dex-flow-tooltip" role="status"
        data-side={left > PLOT_WIDTH / 2 ? 'left' : 'right'} style={{ left: `${left / PLOT_WIDTH * 100}%` }}>
        <time dateTime={cursor.at}>{(hours ? hourFull : dayAxis).format(new Date(cursor.at))}</time>
        <span data-series="into">To exchanges <b>{money.format(cursor.toExchange)}</b></span>
        <span data-series="out">Off exchanges <b>{money.format(cursor.fromExchange)}</b></span>
        <span data-series="between">{sample ? 'Other / unclassified' : 'Wallet to wallet'} <b>{money.format(cursor.between)}</b></span>
        <span>{count.format(cursor.count)} transfers</span>
      </div>}
    </div>
    <div className="own-index-axis-y" aria-hidden="true">
      {[1, .66, .33].map(part => <span key={part} style={{ top: `${(1 - part) * 100}%` }}>
        {money.format(scale.top * part)}
      </span>)}
    </div>
    <div className="own-index-axis-x dex-flow-axis-x" aria-hidden="true">
      {axis.map(slot => <span key={slot} data-edge={slot === 0 || slot === last}
        style={{ left: `${(slot * scale.step + scale.step / 2) / PLOT_WIDTH * 100}%` }}>
        {(days ? dayAxis : hourAxis).format(new Date(buckets[slot].at))}
      </span>)}
    </div>
  </div>;
}

export function LargeTransfers({ settings = defaultTransfers, transfers, sample }: {
  settings?: TransferSettings;
  transfers?: TransferBucket[];
  sample?: boolean;
}) {
  const [point, setPoint] = useState<number>();
  const now = useMemo(() => new Date(), [transfers]);
  const range = dexWindowOf(settings.window);
  const tier = whaleTierOf(settings.tier);
  const buckets = useMemo(() => {
    const source = transfers ?? [];
    return transferWindowBuckets(source, settings.window, now);
  }, [transfers, settings.token, settings.tier, settings.window, now]);
  const totals = useMemo(() => transferTotals(buckets), [buckets]);

  if (!buckets.length) return <p className="news-empty" role="status">
    {sample ? `No matching ${settings.token} transfers in this sample.` : `No large transfers for ${settings.token} yet.`}
  </p>;
  const cursor = point === undefined ? undefined : buckets[Math.min(point, buckets.length - 1)];
  const net = cursor ? cursor.toExchange - cursor.fromExchange : totals.net;
  const noTags = sample && !(totals.toExchange || totals.fromExchange);
  return <section className="own-index dex-flow large-moves" aria-label={`${settings.token} large transfer volume`}>
    <div className="own-index-meta">
      <div className="own-index-reading">
        <span className="own-index-tag">{settings.token} {tier.name}</span>
        <strong data-tone={supplyTone(net)}>{noTags ? money.format(cursor ? transferMoved(cursor) : totals.moved) : signedMoney(net)}</strong>
        <small>{noTags ? 'moved' : net >= 0 ? 'to exchanges' : 'off exchanges'} {cursor ? 'this bar' : sample ? 'in sample' : range.name}</small>
      </div>
      <div className="own-index-controls">
        <span>{money.format(totals.moved)} moved</span>
        <time dateTime={buckets[buckets.length - 1].at}>
          {hourFull.format(new Date(buckets[buckets.length - 1].at))}
        </time>
      </div>
    </div>
    <div className="own-index-legend">
      <span data-series="into">To exchanges <b>{money.format(totals.toExchange)}</b></span>
      <span data-series="out">Off <b>{money.format(totals.fromExchange)}</b></span>
      <span data-series="between">{sample ? 'Other / unclassified' : 'Wallets'}</span>
      <small>
        {noTags ? 'No exchange tags' : sample ? 'Tagged exchanges only' : tokenName(settings.token)} · {count.format(totals.count)} transfers ·
        {' '}{money.format(totals.print)} each on average
      </small>
    </div>
    <Moves buckets={buckets} days={range.hours > 24} hours={range.bucket < 24} point={point} onPoint={setPoint} sample={sample} />
    <dl className="own-index-summary">
      <div><dt>Moved {sample ? 'in sample' : range.name}</dt><dd>{money.format(totals.moved)}</dd></div>
      <div><dt title="Coin landing on exchanges is supply getting close to the sell button">To exchanges</dt>
        <dd data-tone="down">{money.format(totals.toExchange)}</dd></div>
      <div><dt title="Coin leaving exchanges is supply stepping away from the market">Off exchanges</dt>
        <dd data-tone="up">{money.format(totals.fromExchange)}</dd></div>
      {totals.heaviest && !noTags && <div>
        <dt>Heaviest</dt>
        <dd data-tone={supplyTone(totals.heaviest.toExchange - totals.heaviest.fromExchange)}>
          {(range.bucket < 24 ? hourFull : dayAxis).format(new Date(totals.heaviest.at))}{' '}
          {signedMoney(totals.heaviest.toExchange - totals.heaviest.fromExchange)}
        </dd>
      </div>}
    </dl>
  </section>;
}
