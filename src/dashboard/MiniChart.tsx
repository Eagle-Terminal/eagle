import { useId, useMemo, useState } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { barHasOhlc, MINI_CHART_PERIODS, miniChartRange } from './miniChart.ts';
import type { MiniChartSettings } from './miniChart.ts';
import { miniChartData } from './miniChartPreview.ts';
import type { MarketData } from './marketData.ts';
import type { PriceBar } from './marketHistory.ts';
import { normalizeSearch, SearchField } from './SearchField.tsx';

type MiniChartProps = { data: MarketData; settings: MiniChartSettings };
type MiniChartControlsProps = MiniChartProps & { onSettings: (settings: MiniChartSettings) => void };

const dollars = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const time = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const display = (value?: number) => value === undefined ? '—' : dollars.format(value);
const direction = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : undefined;

function changeLabel(close: number, reference: number) {
  const change = close - reference;
  return signed.format(change) + ' (' + signed.format(100 * change / reference) + '%)';
}

function useChartRange(data: MarketData, settings: MiniChartSettings) {
  return useMemo(() => {
    const { series, preview } = miniChartData(data, settings.ticker);
    return { ...miniChartRange(series, settings.period), preview };
  }, [data, settings.period, settings.ticker]);
}

export function MiniChartControls({ data, settings, onSettings }: MiniChartControlsProps) {
  const [picker, setPicker] = useState<{ anchor: HTMLButtonElement; type: 'ticker' | 'period'; centerIn?: HTMLElement }>();
  const [query, setQuery] = useState('');
  const { bars, reference } = useChartRange(data, settings);
  const close = bars.at(-1)?.close;
  const symbols = useMemo(() => [...new Set([
    ...data.lists.flatMap(list => list.symbols), ...Object.keys(data.companies ?? {}),
    ...Object.keys(data.watchMetrics ?? {}), ...Object.keys(data.priceHistory ?? {}), ...Object.keys(data.priceBars ?? {}),
  ])].sort(), [data.lists, data.companies, data.watchMetrics, data.priceHistory, data.priceBars]);
  const search = normalizeSearch(query);
  const matches = picker?.type === 'ticker' ? symbols.filter(ticker =>
    normalizeSearch(ticker + ' ' + (data.companies?.[ticker]?.theme ?? '')).includes(search)) : [];
  function open(type: 'ticker' | 'period', anchor: HTMLButtonElement) {
    setQuery('');
    const centerIn = type === 'ticker' ? anchor.closest<HTMLElement>('.grid-panel') ?? undefined : undefined;
    setPicker(picker?.type === type ? undefined : { type, anchor, centerIn });
  }
  function apply(patch: Partial<MiniChartSettings>) {
    onSettings({ ...settings, ...patch });
    setPicker(undefined);
  }
  return <div className="mini-chart-controls" data-mini-colors={settings.colors}>
    <button type="button" className="market-compact-button mini-chart-quote" aria-label="Select symbol"
      aria-haspopup="dialog" aria-expanded={picker?.type === 'ticker'} onClick={event => open('ticker', event.currentTarget)}>
      <strong>{settings.ticker ?? 'Select Symbol'}</strong>
      {close !== undefined && <span>{display(close)}</span>}
      {close !== undefined && reference !== undefined && <span data-tone={direction(close - reference)}>{changeLabel(close, reference)}</span>}
    </button>
    <button type="button" className="market-compact-button mini-chart-period" aria-label={'Time frame: ' + settings.period}
      aria-haspopup="menu" aria-expanded={picker?.type === 'period'} onClick={event => open('period', event.currentTarget)}>
      {settings.period} <span aria-hidden="true">▾</span>
    </button>
    {picker && <ActionMenu key={picker.type} anchor={picker.anchor} centerIn={picker.centerIn} alignEnd={picker.type === 'period'}
      label={picker.type === 'ticker' ? 'Select Symbol' : 'Time Frame'}
      dialog={picker.type === 'ticker'} onClose={() => setPicker(undefined)} maxHeight={280}
      pinnedHeader={picker.type === 'ticker' && <div className="picker-header mini-chart-search">
        <SearchField label="Search symbol" placeholder="Search symbol" value={query} onChange={setQuery} />
      </div>}>
      {picker.type === 'period' ? MINI_CHART_PERIODS.map(period =>
        <button type="button" key={period} role="menuitemradio" aria-checked={settings.period === period}
          onClick={() => apply({ period })}>{period}</button>) :
        <div className="mini-chart-symbols">
          {matches.map(ticker =>
            <button type="button" key={ticker} onClick={() => apply({ ticker })}>
              <strong>{ticker}</strong><span>{data.companies?.[ticker]?.theme}</span>
            </button>)}
          {!matches.length &&
            <p className="empty-list">No matching symbols.</p>}
        </div>}
    </ActionMenu>}
  </div>;
}

export function MiniChartOptions({ settings, onSettings, onClose }: Omit<MiniChartControlsProps, 'data'> & { onClose: () => void }) {
  const area = settings.style === 'area';
  const blue = settings.colors === 'blue-pink';
  return <>
    <button type="button" role="menuitem" onClick={() => {
      onSettings({ ...settings, style: area ? 'candlestick' : 'area' }); onClose();
    }}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 12h12M5 10V4m3 7V2m3 7V4" /></svg>
      {area ? 'Candlestick' : 'Area'}
    </button>
    <button type="button" role="menuitem" onClick={() => {
      onSettings({ ...settings, colors: blue ? 'green-red' : 'blue-pink' }); onClose();
    }}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="6" cy="8" r="3" /><circle cx="10" cy="8" r="3" /></svg>
      {blue ? 'Green / Red' : 'Blue / Pink'}
    </button>
  </>;
}

const width = 640;
const height = 190;
const inset = 7;

function PricePlot({ bars, reference, previousClose, settings, preview }: {
  bars: PriceBar[];
  reference: number;
  previousClose?: boolean;
  settings: MiniChartSettings;
  preview: boolean;
}) {
  const clip = useId();
  const [hover, setHover] = useState<number>();
  const candles = settings.style === 'candlestick';
  let low = reference;
  let high = reference;
  for (const bar of bars) {
    low = Math.min(low, candles ? bar.low ?? bar.close : bar.close);
    high = Math.max(high, candles ? bar.high ?? bar.close : bar.close);
  }
  const span = (high - low) || Math.max(.02, reference * .01);
  low -= span * .12;
  high += span * .12;
  const x = (index: number) => bars.length === 1 ? width / 2 : inset + (width - inset * 2) * index / (bars.length - 1);
  const y = (price: number) => inset + (high - price) / (high - low) * (height - inset * 2);
  const baseline = y(reference);
  const tickInset = (high - low) * .16;
  const ticks = [high - tickInset, (high + low) / 2, low + tickInset];
  const baselinePosition = (100 * baseline / height) + '%';
  const line = candles ? '' : bars.map((bar, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(bar.close)).join(' ');
  const fill = line + ' L' + x(bars.length - 1) + ' ' + baseline + ' L' + x(0) + ' ' + baseline + ' Z';
  const hovered = hover === undefined ? undefined : bars[hover];
  const hoverDate = hovered && longDate.format(hovered.time) +
    (settings.period === '1D' ? ' · ' + time.format(hovered.time) + ' UTC' : '');
  const previous = hover === undefined ? reference : bars[hover - 1]?.close ?? reference;
  const bodyWidth = Math.max(.6, Math.min(7, (width - inset * 2) / bars.length * .62));
  const last = bars.at(-1)!;
  const axis = settings.period === '1D' ? time : shortDate;
  return <div className="mini-chart" data-mini-colors={settings.colors}>
    <div className="mini-chart-content">
      <div className="mini-chart-plot" tabIndex={0} aria-label={'Price history for ' + settings.ticker}
        onPointerMove={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (!rect.width) return;
          const relative = (event.clientX - rect.left) / rect.width * width;
          const index = Math.round((relative - inset) / (width - inset * 2) * (bars.length - 1));
          setHover(Math.max(0, Math.min(bars.length - 1, index)));
        }} onPointerLeave={() => setHover(undefined)} onBlur={() => setHover(undefined)}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          setHover(index => Math.max(0, Math.min(bars.length - 1, (index ?? bars.length - 1) + (event.key === 'ArrowLeft' ? -1 : 1))));
        }}>
        <svg viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <clipPath id={clip + '-up'}><rect width={width} height={baseline} /></clipPath>
            <clipPath id={clip + '-down'}><rect y={baseline} width={width} height={height - baseline} /></clipPath>
            <linearGradient id={clip + '-up-fill'} x1="0" y1="0" x2="0" y2={baseline} gradientUnits="userSpaceOnUse">
              <stop stopColor="var(--mini-up)" stopOpacity=".38" /><stop offset="1" stopColor="var(--mini-up)" stopOpacity=".05" />
            </linearGradient>
            <linearGradient id={clip + '-down-fill'} x1="0" y1={baseline} x2="0" y2={height} gradientUnits="userSpaceOnUse">
              <stop stopColor="var(--mini-down)" stopOpacity=".05" /><stop offset="1" stopColor="var(--mini-down)" stopOpacity=".38" />
            </linearGradient>
          </defs>
          {ticks.map(price => <line key={price} className="mini-chart-gridline" x2={width} y1={y(price)} y2={y(price)}
            vectorEffect="non-scaling-stroke" />)}
          {candles ? bars.map((bar, index) => {
            if (!barHasOhlc(bar)) return null;
            const start = y(bar.open);
            const end = y(bar.close);
            return <g key={bar.time} className="mini-chart-candle" data-tone={bar.close >= bar.open ? 'up' : 'down'}>
              <line x1={x(index)} x2={x(index)} y1={y(bar.high)} y2={y(bar.low)} vectorEffect="non-scaling-stroke" />
              <rect x={x(index) - bodyWidth / 2} y={Math.min(start, end)} width={bodyWidth} height={Math.max(1, Math.abs(start - end))} />
            </g>;
          }) : bars.length > 1 ? (['up', 'down'] as const).map(tone =>
            <g key={tone} data-tone={tone} clipPath={'url(#' + clip + '-' + tone + ')'}>
              <path d={fill} fill={'url(#' + clip + '-' + tone + '-fill)'} />
              <path className="mini-chart-line" d={line} vectorEffect="non-scaling-stroke" />
            </g>) : <circle cx={x(0)} cy={y(last.close)} r={2.5} className="mini-chart-point" data-tone={direction(last.close - reference)} />}
          <line className="mini-chart-reference" x2={width} y1={baseline} y2={baseline} vectorEffect="non-scaling-stroke" />
          {hover !== undefined && <line className="mini-chart-crosshair" x1={x(hover)} x2={x(hover)} y2={height} vectorEffect="non-scaling-stroke" />}
        </svg>
        <span className="mini-chart-reference-label" style={{ top: baselinePosition }}>
          {previousClose ? 'Prev close ' : ''}{display(reference)}
        </span>
        {hover !== undefined && hovered && <span className="mini-chart-active-point" aria-hidden="true"
          data-tone={direction(hovered.close - reference)} style={{ left: (100 * x(hover) / width) + '%', top: (100 * y(hovered.close) / height) + '%' }} />}
        {hovered && <div className="mini-chart-readout" data-side={(hover ?? 0) < bars.length / 2 ? 'right' : 'left'}>
          <strong>{hoverDate}</strong>
          <div className="mini-chart-ohlc"><span>O {display(hovered.open)}</span><span>H {display(hovered.high)}</span>
            <span>L {display(hovered.low)}</span><span>C {display(hovered.close)}</span></div>
          <span data-tone={direction(hovered.close - previous)}>{changeLabel(hovered.close, previous)}</span>
        </div>}
      </div>
      <div className="mini-chart-axis" aria-hidden="true">
        {ticks.map(price => <span key={price} style={{ top: (100 * y(price) / height) + '%' }}>{display(price)}</span>)}
      </div>
    </div>
    <div className="mini-chart-dates">
      <time dateTime={new Date(bars[0].time).toISOString()}>{axis.format(bars[0].time)}</time>
      {preview && <span>Demo data</span>}
      {bars.length > 1 && <time dateTime={new Date(last.time).toISOString()}>{axis.format(last.time)}</time>}
    </div>
  </div>;
}

export function MiniChart({ data, settings }: MiniChartProps) {
  const { bars, reference, previousClose, preview } = useChartRange(data, settings);
  if (!settings.ticker) return <p className="grid-panel-placeholder">Select a symbol.</p>;
  if (!bars.length || reference === undefined) return <p className="grid-panel-placeholder">No price history for this time frame.</p>;
  if (settings.style === 'candlestick' && !bars.some(barHasOhlc)) {
    return <p className="grid-panel-placeholder">Candlestick data is unavailable for this time frame.</p>;
  }
  return <PricePlot key={settings.ticker + ':' + settings.period + ':' + settings.style} bars={bars} reference={reference}
    previousClose={previousClose} settings={settings} preview={preview} />;
}
