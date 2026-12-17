import { marketExtremes } from './newHighsLows.ts';
import type { DailyMarketBar, DailyMarketHistory } from './newHighsLows.ts';
import { stageHistory } from './stageAnalysis.ts';
import type { Stage } from './stageAnalysis.ts';

type BreadthBar = DailyMarketBar & { open?: number; onVolume?: boolean };
export type BreadthHistory = Readonly<Record<string, readonly BreadthBar[]>>;
type Gauge = { label: string; upLabel: string; downLabel: string; up: number; down: number; available: boolean };
type StagePoint = { date: string; total: number; counts: Record<Stage, number> };

const gauge = (label: string, upLabel = 'Up', downLabel = 'Down'): Gauge => ({ label, upLabel, downLabel, up: 0, down: 0, available: false });
const validPrice = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value > 0;

function tally(pair: Gauge, direction: number) {
  pair.available = true;
  if (direction > 0) pair.up++;
  if (direction < 0) pair.down++;
}

export function marketBreadthGauges(histories: BreadthHistory) {
  const extremes = marketExtremes(histories);
  const highs = { ...gauge('New Highs vs New Lows', 'Highs', 'Lows'), up: extremes.highs.length, down: extremes.lows.length, available: extremes.hasHistory };
  const advance = gauge('Advance vs Decline', 'Advance', 'Decline');
  const fromOpen = gauge('Up from Open vs Down from Open');
  const volume = gauge('Up on Volume vs Down on Volume');
  const bigMoves = gauge('Up 4% vs Down 4%');
  const historiesBySymbol = Object.values(histories);
  const latest = historiesBySymbol.reduce((date, bars) => {
    const last = bars.at(-1)?.date ?? '';
    return last > date ? last : date;
  }, '');

  for (const bars of historiesBySymbol) {
    const last = bars.at(-1);
    if (!last || last.date !== latest || !validPrice(last.close)) continue;
    if (validPrice(last.open)) tally(fromOpen, last.close - last.open);

    const previous = bars.at(-2);
    if (!previous || !validPrice(previous.close)) continue;
    const change = last.close - previous.close;
    tally(advance, change);
    // Respect provider flags. Raw OHLCV bars qualify above the prior 50-session average.
    const baseline = bars.slice(-51, -1);
    const onVolume = last.onVolume ?? (baseline.length === 50 && baseline.every(bar => Number.isFinite(bar.volume)) &&
      Number.isFinite(last.volume) ? last.volume > baseline.reduce((sum, bar) => sum + bar.volume, 0) / 50 : undefined);
    if (onVolume !== undefined) tally(volume, onVolume ? change : 0);
    const move = last.close / previous.close - 1;
    const threshold = .04 - Number.EPSILON;
    tally(bigMoves, Math.abs(move) >= threshold ? move : 0);
  }
  return [highs, advance, fromOpen, volume, bigMoves];
}

export function bullishShare({ up, down }: Gauge) {
  return up + down === 0 ? undefined : up / (up + down);
}

export function marketStageHistory(histories: DailyMarketHistory) {
  const sessions = new Map<string, StagePoint>();
  for (const bars of Object.values(histories)) {
    for (const { date, stage } of stageHistory(bars)) {
      let point = sessions.get(date);
      if (!point) {
        point = { date, total: 0, counts: { 1: 0, 2: 0, 3: 0, 4: 0 } };
        sessions.set(date, point);
      }
      point.total++;
      if (stage !== undefined) point.counts[stage]++;
    }
  }
  const points = [...sessions.values()].sort((a, b) => a.date.localeCompare(b.date));
  const firstClassified = points.findIndex(point => Object.values(point.counts).some(count => count > 0));
  return firstClassified < 0 ? [] : points.slice(firstClassified);
}
