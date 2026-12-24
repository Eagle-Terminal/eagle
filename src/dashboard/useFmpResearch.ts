import { historyPilot } from '../chart/historyPilot.ts';
import { validAnalystRatingDays } from './analystRatings.ts';
import type { AnalystRatingDay } from './analystRatings.ts';
import { validEarningsEvents } from './earningsCalendar.ts';
import type { EarningsEvent } from './earningsCalendar.ts';
import { validEconomicEvents } from './economicCalendar.ts';
import type { EconomicEvent } from './economicCalendar.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { feedState, useDelivery } from '../monitor/delivery.ts';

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

const stateOf = (feed: { data?: Feed<unknown[]>; status: string; denied?: boolean }) =>
  feed.denied ? undefined : feedState(feed.status, !!feed.data?.data.length);

export function useFmpResearch(wants: { earnings: boolean; economic: boolean; ratings: boolean }, visible = wants) {
  const earnings = usePanelFeed(historyPilot && wants.earnings ? '/api/fmp-research?feed=earnings' : undefined, validEarnings, 1_800_000);
  const fmpEconomics = usePanelFeed(historyPilot && wants.economic ? '/api/fmp-research?feed=economic' : undefined, validEconomics, 600_000);
  const fallback = fmpEconomics.status === 'failed' || (fmpEconomics.status === 'ready' && !fmpEconomics.data?.data.length);
  const bea = usePanelFeed(fallback ? '/api/research?feed=bea' : undefined, validBea, 3_600_000);
  const economic = fallback && bea.status !== 'idle' ? bea : fmpEconomics;
  const ratings = usePanelFeed(historyPilot && wants.ratings ? '/api/fmp-research?feed=ratings' : undefined, validRatings, 1_800_000);
  useDelivery('fmpResearch', 'earnings-calendar', visible.earnings ? stateOf(earnings) : undefined, earnings.data);
  useDelivery('fmpResearch', 'upgrades-downgrades', visible.ratings ? stateOf(ratings) : undefined, ratings.data);
  // The calendar shows BEA in place of FMP's last events, so an FMP failure is not a delivery of older data here.
  useDelivery('fmpResearch', 'economic-calendar', !visible.economic ? undefined : fmpEconomics.status === 'failed' && !fmpEconomics.denied
    ? 'error' : stateOf(fmpEconomics), fmpEconomics.data);
  useDelivery('bea', 'economic-calendar', visible.economic ? stateOf(bea) : undefined, bea.data);
  return { earnings, economic, ratings };
}
