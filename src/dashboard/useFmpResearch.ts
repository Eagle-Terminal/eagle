import { historyPilot } from '../chart/historyPilot.ts';
import { validAnalystRatingDays } from './analystRatings.ts';
import type { AnalystRatingDay } from './analystRatings.ts';
import { validEarningsEvents } from './earningsCalendar.ts';
import type { EarningsEvent } from './earningsCalendar.ts';
import { validEconomicEvents } from './economicCalendar.ts';
import type { EconomicEvent } from './economicCalendar.ts';
import { usePanelFeed } from './usePanelFeed.ts';

type Feed<T> = { source: 'FMP' | 'BEA schedule'; data: T; from?: string; to?: string };
const hasFmpData = (value: unknown): value is Feed<unknown[]> =>
  !!value && typeof value === 'object' && 'source' in value && value.source === 'FMP' &&
  'data' in value && Array.isArray(value.data);
const validEarnings = (value: unknown): value is Feed<EarningsEvent[]> =>
  hasFmpData(value) && validEarningsEvents(value.data as EarningsEvent[]);
const validEconomics = (value: unknown): value is Feed<EconomicEvent[]> =>
  hasFmpData(value) && validEconomicEvents(value.data as EconomicEvent[]);
const validBea = (value: unknown): value is Feed<EconomicEvent[]> =>
  !!value && typeof value === 'object' && 'source' in value && value.source === 'BEA schedule' &&
  'data' in value && Array.isArray(value.data) && validEconomicEvents(value.data);
const validRatings = (value: unknown): value is Feed<AnalystRatingDay[]> =>
  hasFmpData(value) && validAnalystRatingDays(value.data as AnalystRatingDay[]);

export function useFmpResearch(wants: { earnings: boolean; economic: boolean; ratings: boolean }) {
  const earnings = usePanelFeed(historyPilot && wants.earnings ? '/api/fmp-research?feed=earnings' : undefined, validEarnings, 1_800_000);
  const fmpEconomics = usePanelFeed(historyPilot && wants.economic ? '/api/fmp-research?feed=economic' : undefined, validEconomics, 600_000);
  const fallback = fmpEconomics.status === 'failed' || (fmpEconomics.status === 'ready' && !fmpEconomics.data?.data.length);
  const bea = usePanelFeed(fallback ? '/api/research?feed=bea' : undefined, validBea, 3_600_000);
  const economic = fallback && bea.status !== 'idle' ? bea : fmpEconomics;
  const ratings = usePanelFeed(historyPilot && wants.ratings ? '/api/fmp-research?feed=ratings' : undefined, validRatings, 1_800_000);
  return { earnings, economic, ratings };
}
