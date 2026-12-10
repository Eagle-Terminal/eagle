import { useMemo, useState } from 'react';
import { DEX_TOKENS } from './dexFlow.ts';
import {
  DEPTH_RANGES, DEPTH_SIZES, defaultDepth, depthCurve, depthRangeOf, depthSizeOf, depthSlippage, depthTotals,
} from './liquidityDepth.ts';
import type { DepthBook, DepthPoint, DepthSettings } from './liquidityDepth.ts';
import { previewDepthBook } from './liquidityDepthPreview.ts';

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 240;
const money = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});
const quote = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumSignificantDigits: 5 });
const stamp = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York',
});
const away = (bps: number) => `${+(bps / 100).toFixed(2)}%`;
/** Derrapagem é número pequeno: em ordem miúda, duas casas engolem a resposta. */
const slip = (bps: number) => `${(bps / 100).toFixed(bps >= 100 ? 1 : bps >= 10 ? 2 : 3)}%`;
const tokenName = (symbol: string) => DEX_TOKENS.find(token => token.symbol === symbol)?.name;
const skewName = (skew: number) => skew > 8 ? 'Bid heavy' : skew < -8 ? 'Ask heavy' : 'Balanced';
const skewState = (skew: number) => skew > 8 ? 'bid' : skew < -8 ? 'ask' : 'flat';

/** Token, até onde olhar em volta do preço, e o tamanho da ordem que a pessoa pensa em dar. */
export function LiquidityDepthControls({ settings = defaultDepth, onSettings }: {
  settings?: DepthSettings;
  onSettings: (settings: DepthSettings) => void;
}) {
  return <div className="news-controls">
    <select aria-label="Token" value={settings.token}
      onChange={event => onSettings({ ...settings, token: event.target.value })}>
      {DEX_TOKENS.map(token => <option key={token.symbol} value={token.symbol}>
        {token.symbol} · {token.name}
      </option>)}
    </select>
    <select aria-label="Order size" value={settings.size}
      onChange={event => onSettings({ ...settings, size: event.target.value })}>
      {DEPTH_SIZES.map(size => <option key={size.id} value={size.id}>{size.name}</option>)}
    </select>
    <div className="news-feeds" role="group" aria-label="Price range">
      {DEPTH_RANGES.map(range => <button key={range.id} type="button" data-on={settings.range === range.id || undefined}
        aria-pressed={settings.range === range.id} onClick={() => onSettings({ ...settings, range: range.id })}>
        {range.name}
      </button>)}
    </div>
    <small className="seasonality-source">Simulated data</small>
  </div>;
}

function Depth({ curve, edge, price, point, onPoint }: {
  curve: DepthPoint[];
  /** Até onde a curva vai, em pontos-base. */
  edge: number;
  price: number;
  point?: { side: 'bid' | 'ask'; index: number };
  onPoint: (point?: { side: 'bid' | 'ask'; index: number }) => void;
}) {
  const scale = useMemo(() => {
    const last = curve[curve.length - 1];
    const top = Math.max(last?.bid ?? 0, last?.ask ?? 0, 1);
    const middle = PLOT_WIDTH / 2;
    const x = (bps: number, side: 'bid' | 'ask') =>
      middle + (side === 'bid' ? -1 : 1) * bps / edge * middle;
    const y = (value: number) => PLOT_HEIGHT - value / top * PLOT_HEIGHT;
    const line = (side: 'bid' | 'ask') => curve
      .map(item => `${x(item.bps, side).toFixed(2)},${y(side === 'bid' ? item.bid : item.ask).toFixed(2)}`).join(' ');
    const area = (side: 'bid' | 'ask') =>
      `${middle},${PLOT_HEIGHT} ${middle},${y(0)} ${line(side)} ${x(edge, side).toFixed(2)},${PLOT_HEIGHT}`;
    return { top, middle, x, y, line, area };
  }, [curve, edge]);

  const cursor = point ? curve[Math.min(point.index, curve.length - 1)] : undefined;
  const value = cursor && point ? (point.side === 'bid' ? cursor.bid : cursor.ask) : 0;
  const left = cursor && point ? scale.x(cursor.bps, point.side) : scale.middle;

  return <div className="dex-flow-chart depth-chart">
    <div className="dex-flow-plot">
      <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" tabIndex={0} role="img"
        aria-label="Liquidity on each side of the mid price. Use the left and right arrow keys to walk away from the mid."
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (!bounds.width || !curve.length) return;
          const part = (event.clientX - bounds.left) / bounds.width - 0.5;
          const index = Math.min(curve.length - 1, Math.round(Math.abs(part) * 2 * (curve.length - 1)));
          onPoint({ side: part < 0 ? 'bid' : 'ask', index });
        }}
        onPointerLeave={() => onPoint(undefined)}
        onBlur={() => onPoint(undefined)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          const side = point?.side ?? 'ask';
          const index = point?.index ?? 0;
          if (event.key === 'Home') return onPoint({ side, index: 0 });
          if (event.key === 'End') return onPoint({ side, index: curve.length - 1 });
          const step = (event.key === 'ArrowRight' ? 1 : -1) * (side === 'bid' ? -1 : 1);
          const next = index + step;
          if (next < 0) return onPoint({ side: side === 'bid' ? 'ask' : 'bid', index: 0 });
          onPoint({ side, index: Math.min(curve.length - 1, next) });
        }}>
        {[.25, .5, .75].map(part => <line key={part} x1={0} x2={PLOT_WIDTH}
          y1={part * PLOT_HEIGHT} y2={part * PLOT_HEIGHT} />)}
        {[.25, .75].map(part => <line key={part} data-time="" y1={0} y2={PLOT_HEIGHT}
          x1={part * PLOT_WIDTH} x2={part * PLOT_WIDTH} />)}
        <polygon className="depth-bid" points={scale.area('bid')} />
        <polygon className="depth-ask" points={scale.area('ask')} />
        <polyline data-series="bid" points={scale.line('bid')} />
        <polyline data-series="ask" points={scale.line('ask')} />
        <line data-base="" x1={scale.middle} x2={scale.middle} y1={0} y2={PLOT_HEIGHT} />
        {cursor && <line className="dex-flow-crosshair" x1={left} x2={left} y1={0} y2={PLOT_HEIGHT} />}
      </svg>
      {cursor && point && <div className="own-index-tooltip dex-flow-tooltip" role="status"
        data-side={left > PLOT_WIDTH / 2 ? 'left' : 'right'} style={{ left: `${left / PLOT_WIDTH * 100}%` }}>
        <time dateTime={String(cursor.bps)}>
          {point.side === 'bid' ? '−' : '+'}{away(cursor.bps)} · {quote.format(
            price * (1 + (point.side === 'bid' ? -1 : 1) * cursor.bps / 10000))}
        </time>
        <span data-series={point.side}>
          {point.side === 'bid' ? 'Bids' : 'Asks'} <b>{money.format(value)}</b>
        </span>
        <span>{point.side === 'bid' ? 'what you can sell into' : 'what you can buy from'}</span>
      </div>}
    </div>
    <div className="own-index-axis-y" aria-hidden="true">
      {[1, .66, .33].map(part => <span key={part} style={{ top: `${(1 - part) * 100}%` }}>
        {money.format(scale.top * part)}
      </span>)}
    </div>
    <div className="own-index-axis-x dex-flow-axis-x" aria-hidden="true">
      <span data-edge="true" style={{ left: '0%' }}>−{away(edge)}</span>
      <span style={{ left: '25%' }}>−{away(edge / 2)}</span>
      <span style={{ left: '50%' }}>{quote.format(price)}</span>
      <span style={{ left: '75%' }}>+{away(edge / 2)}</span>
      <span data-edge="true" style={{ left: '100%' }}>+{away(edge)}</span>
    </div>
  </div>;
}

export function LiquidityDepth({ settings = defaultDepth, book }: {
  settings?: DepthSettings;
  book?: DepthBook;
}) {
  const [point, setPoint] = useState<{ side: 'bid' | 'ask'; index: number }>();
  const now = useMemo(() => new Date(), []);
  const range = depthRangeOf(settings.range);
  const size = depthSizeOf(settings.size);
  const sheet = useMemo(() =>
    book?.steps.length ? book : previewDepthBook(settings.token, now), [book, settings.token, now]);
  const curve = useMemo(() => depthCurve(sheet, range.bps), [sheet, range.bps]);
  const totals = useMemo(() => depthTotals(curve), [curve]);
  const buy = depthSlippage(sheet, 'buy', size.usd);
  const sell = depthSlippage(sheet, 'sell', size.usd);

  if (!curve.length) return <p className="news-empty" role="status">No pools for {settings.token} yet.</p>;
  return <section className="own-index dex-flow depth-book" aria-label={`${settings.token} liquidity depth`}>
    <div className="own-index-meta">
      <div className="own-index-reading">
        <span className="own-index-tag">{settings.token}</span>
        <strong>{money.format(totals.bid + totals.ask)}</strong>
        <small>within {range.name}</small>
      </div>
      <div className="own-index-controls">
        <span className="cvd-state" data-depth={skewState(totals.skew)}>{skewName(totals.skew)}</span>
        <time dateTime={sheet.at}>{stamp.format(new Date(sheet.at))}</time>
      </div>
    </div>
    <div className="own-index-legend">
      <span data-series="bid">Bids <b>{money.format(totals.bid)}</b></span>
      <span data-series="ask">Asks <b>{money.format(totals.ask)}</b></span>
      <small>{tokenName(settings.token)} · all pools · mid {quote.format(sheet.price)}</small>
    </div>
    <Depth curve={curve} edge={range.bps} price={sheet.price} point={point} onPoint={setPoint} />
    <dl className="own-index-summary">
      <div><dt>Buy {size.name}</dt><dd data-tone={buy !== undefined && buy > 100 ? 'down' : undefined}>
        {buy === undefined ? `over ${away(1000)}` : `${slip(buy)} up`}
      </dd></div>
      <div><dt>Sell {size.name}</dt><dd data-tone={sell !== undefined && sell > 100 ? 'down' : undefined}>
        {sell === undefined ? `over ${away(1000)}` : `${slip(sell)} down`}
      </dd></div>
      <div><dt title="How much thicker one side of the book is">Skew</dt>
        <dd data-tone={totals.skew > 8 ? 'up' : totals.skew < -8 ? 'down' : undefined}>
          {totals.skew >= 0 ? '+' : '−'}{Math.abs(totals.skew).toFixed(0)}% {totals.skew >= 0 ? 'bids' : 'asks'}
        </dd></div>
      <div><dt>Mid</dt><dd>{quote.format(sheet.price)}</dd></div>
    </dl>
  </section>;
}
