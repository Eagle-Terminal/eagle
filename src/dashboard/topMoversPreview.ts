import { PREVIEW_DAILY_BARS } from './marketPreview.ts';
import type { TopMoverDay } from './topMovers.ts';

const barsBySymbol = Object.entries(PREVIEW_DAILY_BARS);
export const previewMoverDates = [...new Set(barsBySymbol.flatMap(([, bars]) => bars.slice(1).map(bar => bar.date)))].sort();

export function previewTopMoverDay(date: string): TopMoverDay | undefined {
  if (!previewMoverDates.includes(date)) return undefined;
  const regular = barsBySymbol.flatMap(([symbol, bars]) => {
    const index = bars.findIndex(bar => bar.date === date);
    return index > 0 ? [{ symbol, price: bars[index].close, referenceClose: bars[index - 1].close }] : [];
  });
  return { date, sessions: { Regular: regular } };
}
