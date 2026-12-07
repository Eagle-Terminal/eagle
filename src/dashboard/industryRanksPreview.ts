import { industryLevels, industryMembers, industryPeriods } from './industryRanks.ts';
import type { IndustryPeriod, IndustryRankHistory, IndustryScores } from './industryRanks.ts';
import { PREVIEW_STAGE_BARS, PREVIEW_STAGE_COMPANIES } from './marketPreview.ts';

const lookback: Record<IndustryPeriod, number> = { '1D': 1, '1W': 5, '1M': 21, '3M': 63, '6M': 126, '12M': 252 };
const dates = [...new Set(Object.values(PREVIEW_STAGE_BARS).flatMap(bars => bars.slice(-2).map(bar => bar.date)))].sort();

function demoReturns(date?: string) {
  return Object.fromEntries(Object.entries(PREVIEW_STAGE_BARS).map(([ticker, bars]) => {
    const current = date ? bars.findLastIndex(bar => bar.date <= date) : -1;
    const readings = industryPeriods.flatMap(period => {
      const first = bars[current - lookback[period]];
      return current >= 0 && first && first.close > 0
        ? [[period, (bars[current].close / first.close - 1) * 100] as const] : [];
    });
    return [ticker, Object.fromEntries(readings) as Partial<Record<IndustryPeriod, number>>] as const;
  }));
}

function demoAverageReturns(returns: ReturnType<typeof demoReturns>): IndustryScores {
  return Object.fromEntries(industryLevels.map(level => [level, Object.fromEntries(
    Array.from(industryMembers(PREVIEW_STAGE_COMPANIES, level), ([name, tickers]) => [name, Object.fromEntries(
      industryPeriods.flatMap(period => {
        const readings = tickers.flatMap(ticker => {
          const value = returns[ticker]?.[period];
          return value === undefined ? [] : [value];
        });
        return readings.length ? [[period, readings.reduce((total, value) => total + value, 0) / readings.length]] : [];
      }),
    )]),
  )]));
}

const recent = demoReturns(dates.at(-1));
export const previewIndustryHistory: IndustryRankHistory = {
  current: demoAverageReturns(recent),
  previous: demoAverageReturns(demoReturns(dates.at(-2))),
};
export const previewIndustryMoves = Object.fromEntries(Object.entries(recent).flatMap(([ticker, values]) =>
  values['1D'] === undefined ? [] : [[ticker, { PCT_D: values['1D'] }]]));
