import type { MarketHistory, PriceSeries } from './marketHistory.ts';
import { PREVIEW_DAILY_BARS, PREVIEW_MARKET } from './marketPreview.ts';

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// Preview-only candles and intraday points use the existing simulated daily history.
type MiniChartData = { series: PriceSeries; preview: boolean };
const empty: MiniChartData = { series: {}, preview: false };

export function miniChartData(data: MarketHistory, ticker?: string): MiniChartData {
  if (!ticker) return empty;
  const connected = data.priceBars?.[ticker];
  if (connected) return { series: connected, preview: false };
  const history = data.priceHistory?.[ticker];
  const sampleHistory = PREVIEW_MARKET.priceHistory?.[ticker];
  const sample = PREVIEW_DAILY_BARS[ticker];
  const sameAsSample = !history || sampleHistory && Object.keys(history).length === Object.keys(sampleHistory).length &&
    Object.entries(history).every(([day, close]) => sampleHistory[day] === close);
  if (!sample?.length || !sameAsSample) {
    return { series: { daily: Object.entries(history ?? {}).map(([day, close]) => ({ time: Date.parse(day), close })) }, preview: false };
  }

  const daily = sample.map(({ date, high, low, close }, index) => ({
    time: Date.parse(date), session: date, high, low, close,
    open: clamp(sample[index - 1]?.close ?? close, low, high),
  }));
  const last = daily.at(-1)!;
  const steps = 15;
  let previous = last.open;
  const intraday = Array.from({ length: steps }, (_, index) => {
    const progress = index / (steps - 1);
    const close = clamp(last.open + (last.close - last.open) * progress +
      (last.high - last.low) * .22 * Math.sin(progress * Math.PI) * Math.sin(index * 1.15), last.low, last.high);
    const open = previous;
    previous = close;
    const spread = (last.high - last.low) * .06;
    return {
      session: last.session, time: last.time + (13.5 + index / 2) * 3_600_000, open, close,
      high: Math.min(last.high, Math.max(open, close) + spread), low: Math.max(last.low, Math.min(open, close) - spread),
    };
  });
  return { series: { daily, intraday }, preview: true };
}
