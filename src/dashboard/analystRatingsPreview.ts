import type { AnalystRatingDay } from './analystRatings.ts';
import { calendarUTC, shiftCalendarDays } from './calendarDates.ts';

export function previewAnalystRatings(session: string): AnalystRatingDay[] {
  const previous = shiftCalendarDays(session, calendarUTC(session).getUTCDay() === 1 ? -3 : -1);
  return [{
    date: session,
    brief: [
      'The two upgrades lift both ratings and price targets. ORBX has the larger target increase of the two.',
      'NRTX moves to Neutral even as its target rises. A separate firm reiterates its rating and lowers its target for the same company.',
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
