import { useMemo } from 'react';
import { historyPilot } from '../chart/historyPilot.ts';
import { validAnalystRatingDays } from './analystRatings.ts';
import type { AnalystRatingDay } from './analystRatings.ts';
import { validEarningsEvents } from './earningsCalendar.ts';
import type { EarningsEvent } from './earningsCalendar.ts';
import { validEconomicEvents } from './economicCalendar.ts';
import type { EconomicEvent } from './economicCalendar.ts';
import { usePanelFeed } from './usePanelFeed.ts';

type Feed<T> = { source: string; data: T; from?: string; to?: string };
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
const validPublicRatings = (value: unknown): value is Feed<AnalystRatingDay[]> =>
  !!value && typeof value === 'object' && 'source' in value && value.source === 'Finviz · partial coverage' &&
  'data' in value && Array.isArray(value.data) && value.data.length > 0 && validAnalystRatingDays(value.data);
const validCalendar = (value: unknown): value is Feed<EconomicEvent[]> =>
  !!value && typeof value === 'object' && 'source' in value && value.source === 'Forex Factory · weekly schedule' &&
  'data' in value && Array.isArray(value.data) && value.data.length > 0 && validEconomicEvents(value.data);
const needsFallback = (feed: { status: string; data?: Feed<unknown[]> }) =>
  (feed.status === 'ready' || feed.status === 'failed' || feed.status === 'stale') && !feed.data?.data.length;

export function useFmpResearch(wants: { earnings: boolean; economic: boolean; ratings: boolean }) {
  const earnings = usePanelFeed(historyPilot && wants.earnings ? '/api/fmp-research?feed=earnings' : undefined, validEarnings, 1_800_000);
  const fmpEconomics = usePanelFeed(historyPilot && wants.economic ? '/api/fmp-research?feed=economic' : undefined, validEconomics, 600_000);
  const fallback = needsFallback(fmpEconomics);
  const bea = usePanelFeed(fallback ? '/api/research?feed=bea' : undefined, validBea, 3_600_000);
  const weekly = usePanelFeed(fallback ? '/api/research?feed=calendar' : undefined, validCalendar, 1_800_000);
  const combined = useMemo(() => {
    if (!weekly.data || !bea.data) return weekly.data ?? bea.data;
    const data = [...new Map([...bea.data.data, ...weekly.data.data].map(event =>
      [[event.time, event.country, event.name].join('|'), event])).values()];
    return { source: 'Forex Factory (week) + BEA schedule', data };
  }, [weekly.data, bea.data]);
  const economic = !fallback ? fmpEconomics : {
    ...weekly, data: combined,
    status: weekly.data ? weekly.status : bea.data ? bea.status :
      (bea.status === 'loading' ? bea.status : weekly.status),
    retry: () => { weekly.retry(); bea.retry(); fmpEconomics.retry(); },
  };
  const fmpRatings = usePanelFeed(historyPilot && wants.ratings ? '/api/fmp-research?feed=ratings' : undefined, validRatings, 1_800_000);
  const backup = usePanelFeed(needsFallback(fmpRatings) ? '/api/research?feed=ratings' : undefined, validPublicRatings, 1_800_000);
  const ratings = backup.status === 'idle' ? fmpRatings : backup;
  return { earnings, economic, ratings };
}
