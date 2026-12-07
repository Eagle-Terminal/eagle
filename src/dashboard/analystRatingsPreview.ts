import type { AnalystRatingDay } from './analystRatings.ts';
import { calendarUTC, shiftCalendarDays } from './calendarDates.ts';

export function previewAnalystRatings(session: string): AnalystRatingDay[] {
  const previous = shiftCalendarDays(session, calendarUTC(session).getUTCDay() === 1 ? -3 : -1);
  return [{
    date: session,
    brief: [
      'Upgrades led the session. ORBX posted the largest target increase, from $48 to $59, as its rating moved from Neutral to Buy. VYNA was upgraded by two firms, with a higher target in both calls.',
      'QORA drew the largest target cut, from $43 to $30. NRTX was cut to Neutral even as the firm raised its target. A separate firm held its rating on NRTX and lowered its target.',
      'The positive balance came with mixed signals within individual names. ORBX had multiple upgrades, while ratings and targets on NRTX moved in different directions.',
    ],
    rows: [
      { id: '1', symbol: 'ORBX', company: 'Orbit Systems', action: 'Upgrade', firm: 'Example Research A',
        ratingFrom: 'Neutral', ratingTo: 'Buy', targetFrom: 48, targetTo: 59 },
      { id: '2', symbol: 'NRTX', company: 'Northstar Technologies', action: 'Downgrade', firm: 'Example Research B',
        ratingFrom: 'Buy', ratingTo: 'Neutral', targetFrom: 27, targetTo: 31 },
      { id: '3', symbol: 'QORA', company: 'Qora Dynamics', action: 'Initiate', firm: 'Example Research C',
        ratingTo: 'Outperform', targetTo: 32 },
      { id: '4', symbol: 'VYNA', company: 'Vyna Energy', action: 'Upgrade', firm: 'Example Research D',
        ratingFrom: 'Hold', ratingTo: 'Buy', targetFrom: 68, targetTo: 72 },
      { id: '5', symbol: 'NRTX', company: 'Northstar Technologies', action: 'Reiterate', firm: 'Example Research E',
        ratingFrom: 'Neutral', ratingTo: 'Neutral', targetFrom: 36, targetTo: 29 },
      { id: '6', symbol: 'QORA', company: 'Qora Dynamics', action: 'Downgrade', firm: 'Example Research A',
        ratingFrom: 'Outperform', ratingTo: 'Neutral', targetFrom: 43, targetTo: 30 },
      { id: '7', symbol: 'VYNA', company: 'Vyna Energy', action: 'Upgrade', firm: 'Example Research B',
        ratingFrom: 'Neutral', ratingTo: 'Overweight', targetFrom: 66, targetTo: 74 },
      { id: '8', symbol: 'ORBX', company: 'Orbit Systems', action: 'Upgrade', firm: 'Example Research C',
        ratingFrom: 'Hold', ratingTo: 'Buy', targetFrom: 52, targetTo: 60 },
      { id: '9', symbol: 'QORA', company: 'Qora Dynamics', action: 'Reiterate', firm: 'Example Research D',
        ratingFrom: 'Neutral', ratingTo: 'Neutral', targetFrom: 33, targetTo: 33 },
      { id: '10', symbol: 'NRTX', company: 'Northstar Technologies', action: 'Initiate', firm: 'Example Research A',
        ratingTo: 'Hold' },
      { id: '11', symbol: 'VYNA', company: 'Vyna Energy', action: 'Reiterate', firm: 'Example Research E',
        ratingFrom: 'Buy', ratingTo: 'Buy', targetFrom: 73, targetTo: 75 },
      { id: '12', symbol: 'NRTX', company: 'Northstar Technologies', action: 'Downgrade', firm: 'Example Research C',
        ratingFrom: 'Overweight', ratingTo: 'Equal Weight', targetFrom: 34, targetTo: 32 },
    ],
  }, {
    date: previous,
    brief: ['The session includes a target cut for ORBX and the start of coverage for NRTX.'],
    rows: [
      { id: '6', symbol: 'ORBX', company: 'Orbit Systems', action: 'Downgrade', firm: 'Example Research B',
        ratingFrom: 'Buy', ratingTo: 'Hold', targetFrom: 54, targetTo: 49 },
      { id: '7', symbol: 'NRTX', company: 'Northstar Technologies', action: 'Initiate', firm: 'Example Research D', ratingTo: 'Buy' },
    ],
  }];
}
