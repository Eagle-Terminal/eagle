import { useEffect, useMemo, useRef, useState } from 'react';
import { ema, sma } from './calc/ma.ts';
import { type Chart, type ChartColors, type Series } from './engine/index.ts';
import { ChartView } from './engine/react/ChartView.tsx';
import { demoBars } from './demoBars.ts';

const UP = '#86edaa';
const DOWN = '#ff989c';
const SMA = '#e0b669';
const EMA = '#7aa8f8';
const THEME: ChartColors = {
  background: '#080808', grid: '#222222', separator: '#202020', separatorAxis: '#202020',
  priceAxisText: '#a2a2a2', sessionBreak: '#303030', timeAxisBackground: '#0b0b0b',
  timeAxisBorder: '#202020', timeAxisText: '#a2a2a2', crosshairLabelBackground: '#303030',
  crosshairTimeText: '#eaeaea',
};
const CHART_OPTIONS = { fontFamily: 'Arial, sans-serif' };

type PriceStyle = 'classicHlc' | 'candlestick';

export default function ChartPanel({ symbol }: { symbol: string | null }) {
  const [chart, setChart] = useState<Chart | null>(null);
  const [priceStyle, setPriceStyle] = useState<PriceStyle>('classicHlc');
  const [behindPrice, setBehindPrice] = useState(true);
  const ticker = symbol ?? 'DEMO';
  const bars = useMemo(() => demoBars(ticker), [ticker]);
  const series = useRef<{ hlc: Series; candles: Series; sma50: Series; ema21: Series; volume: Series } | null>(null);

  useEffect(() => {
    if (!chart) return;
    chart.setTheme(THEME);
    chart.setGrid('grid');
    const pricePane = chart.addPane({ ratio: 4, minHeight: 0.3 });
    const volumePane = chart.addPane({ ratio: 1, minHeight: 0.1, format: 'volume' });
    const priceOptions = { upColor: UP, downColor: DOWN };
    series.current = {
      hlc: pricePane.addSeries('classicHlc', priceOptions),
      candles: pricePane.addSeries('candlestick', { ...priceOptions, visible: false }),
      sma50: pricePane.addSeries('line', { color: SMA, hoverHighlight: true }),
      ema21: pricePane.addSeries('line', { color: EMA, hoverHighlight: true }),
      volume: volumePane.addSeries('columns', { maxColumnWidth: 5 }),
    };
    return () => {
      chart.removePane(volumePane);
      chart.removePane(pricePane);
      series.current = null;
    };
  }, [chart]);

  useEffect(() => {
    const current = series.current;
    if (!chart || !current) return;
    chart.setTimes(bars.map(bar => bar.time));
    chart.setBarSource(index => {
      const bar = bars[index];
      return bar ?? null;
    });
    current.hlc.setData(bars);
    current.candles.setData(bars);
    current.volume.setData(bars.map(bar => ({ value: bar.volume, color: bar.close >= bar.open ? UP : DOWN })));
    const closes = bars.map(bar => bar.close);
    current.sma50.setData(sma(closes, 50).map(value => ({ value })));
    current.ema21.setData(ema(closes, 21).map(value => ({ value })));
  }, [chart, bars]);

  useEffect(() => {
    const current = series.current;
    if (!current) return;
    current.hlc.applyOptions({ visible: priceStyle === 'classicHlc' });
    current.candles.applyOptions({ visible: priceStyle === 'candlestick' });
    current.sma50.applyOptions({ behindPrice });
    current.ema21.applyOptions({ behindPrice });
  }, [chart, priceStyle, behindPrice]);

  return <section className="chart-panel" aria-label="Interactive chart">
    <div className="chart-panel-toolbar">
      <span className="chart-panel-symbol" title={ticker}>{ticker}</span>
      <span className="chart-panel-source">1D · Simulated data</span>
      <div className="chart-panel-actions" role="group" aria-label="Chart display">
        <button type="button" aria-pressed={priceStyle === 'classicHlc'} onClick={() => setPriceStyle('classicHlc')}>HLC</button>
        <button type="button" aria-pressed={priceStyle === 'candlestick'} onClick={() => setPriceStyle('candlestick')}>Candles</button>
        <button type="button" aria-pressed={behindPrice} onClick={() => setBehindPrice(value => !value)}>Behind price</button>
      </div>
    </div>
    <div className="chart-panel-legend" aria-label="Indicators">
      <span>SMA 50</span><span>EMA 21</span><span>Volume</span>
    </div>
    <ChartView className="chart-panel-canvas" options={CHART_OPTIONS} onChart={setChart}
      aria-label={`${ticker} chart with simulated data`} />
  </section>;
}
