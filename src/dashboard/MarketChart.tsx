import type { MarketHistory } from './marketHistory.ts';
import { comparedSymbols } from './marketHistory.ts';

const lineColors = ['var(--gold)', '#69a7f3', '#48ad87', '#d080c7', '#eb8068', '#afa0ee'];

export function MarketChart({ symbol, data }: { symbol: string; data: MarketHistory }) {
  const symbols = comparedSymbols(symbol, data);
  const series = symbols.map((ticker, index) => ({
    ticker,
    color: lineColors[index % lineColors.length],
    points: Object.entries(data.priceHistory?.[ticker] ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  }));
  const present = series.filter(item => item.points.length >= 2);
  const firstDates = present.map(item => item.points[0][0]).sort();
  const lastDates = present.map(item => item.points.at(-1)![0]).sort();
  const start = firstDates.at(-1);
  const end = lastDates[0];
  const times = present.map(item => new Set(item.points.map(([day]) => day)));
  const sharedStart = start && present[0].points.find(([day]) => day >= start && day <= end && times.every(dates => dates.has(day)))?.[0];
  const firstDay = sharedStart || present[0]?.points[0][0];
  const lastDay = sharedStart ? end : present[0]?.points.at(-1)?.[0];
  const active = sharedStart ? present : present.slice(0, 1);
  const lines = firstDay && lastDay ? active.flatMap(item => {
    const points = item.points.filter(([day]) => day >= firstDay && day <= lastDay);
    const base = points[0]?.[1];
    return base && points.length >= 2 ? [{ ...item, points: points.map(([day, close]) => [Date.parse(day), close / base * 100] as const) }] : [];
  }) : [];
  const values = lines.flatMap(item => item.points.map(([, value]) => value));
  const low = values.reduce((limit, value) => Math.min(limit, value), 99.5);
  const high = values.reduce((limit, value) => Math.max(limit, value), 100.5);
  const from = Date.parse(firstDay ?? '');
  const span = Date.parse(lastDay ?? '') - from;

  return <div className="market-line-chart">
    <div className="market-chart-legend">
      {series.map(item => <span key={item.ticker} style={{ color: item.color }}>{item.ticker}
        {!lines.some(line => line.ticker === item.ticker) && <small> · No comparable history</small>}
      </span>)}
    </div>
    {lines.length ? <svg viewBox="0 0 640 220" preserveAspectRatio="none" role="img" aria-label="Price comparison, indexed to 100">
      <path d="M12 12v196h616" fill="none" stroke="var(--line)" />
      {lines.map(item => <polyline key={item.ticker} fill="none" stroke={item.color} strokeWidth="2" vectorEffect="non-scaling-stroke"
        points={item.points.map(([time, value]) => `${12 + (time - from) / span * 616},${208 - (value - low) / (high - low) * 196}`).join(' ')} />)}
    </svg> : <p className="empty-list">No historical prices connected.</p>}
  </div>;
}
