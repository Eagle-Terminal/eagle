// The size of the first intraday head of a panel's saved view, known before the chart code loads: the dashboard passes
// it to its preload, which the chart then joins. Keep this module free of the chart panel and the builder catalog.
import { DEFAULT_RIGHT_MARGIN } from './chartAppearance.ts';
import { availableIndicator, indicatorVisible } from './chartSettings.ts';
import type { ChartSettings } from './chartSettings.ts';
import { indicatorWarmup, openingView, validChartView, viewNeed } from './chartView.ts';
import type { ChartViews } from './chartView.ts';
import { sourceNeed, validHeadBars } from './historyPilot.ts';
import { historyIntervalOf, historyTimeframesFor, isCryptoSymbol } from './historyUniverse.ts';
import { isIntradayTimeframe } from './intraday.ts';
import type { SessionMode } from './intraday.ts';

/**
 * The `headBars` a chart of `symbol` (a history symbol) asks for when it opens on its saved view, as ChartPanel and
 * useChartRange work it out. Undefined, for the plain head, whenever the settings alone do not tell the size: no saved
 * view, a static chart, a timeframe without intraday bars or a builder indicator (its warm-up depends on the catalog).
 */
export function initialHeadBars(symbol: string, settings: ChartSettings, views?: ChartViews): number | undefined {
  const timeframe = historyTimeframesFor(symbol).find(item => item === settings.timeframe);
  const view = views?.[settings.timeframe];
  if (!timeframe || !isIntradayTimeframe(timeframe) || settings.staticMode || !view || !validChartView(view, timeframe)) return;
  const indicators = settings.indicators.filter(indicator => availableIndicator(indicator.kind));
  if (indicators.some(indicator => indicator.builder)) return;
  const margin = Number(settings.appearance.advanced?.rightMargin ?? DEFAULT_RIGHT_MARGIN);
  if (!Number.isFinite(margin) || margin < 0) return;
  const mode: SessionMode = isCryptoSymbol(symbol) ? 'continuous' :
    settings.appearance.advanced?.session === 'Extended' ? 'extended' : 'regular';
  const warmup = indicatorWarmup(indicators.filter(indicator => indicatorVisible(indicator, timeframe)), timeframe);
  const { need } = sourceNeed(viewNeed(openingView(view, margin), warmup), timeframe, mode);
  return validHeadBars(historyIntervalOf(timeframe), Math.ceil(need.bars));
}
