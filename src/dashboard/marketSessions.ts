export const MARKETS = {
  us: { label: 'United States (NYSE)', zone: 'America/New_York', sessions: [[570, 960]] },
  europe: { label: 'Europe (Xetra)', zone: 'Europe/Berlin', sessions: [[540, 1050]] },
  brazil: { label: 'Brazil (B3)', zone: 'America/Sao_Paulo', sessions: [[600, 1075]] },
  asia: { label: 'Asia (Tokyo Stock Exchange)', zone: 'Asia/Tokyo', sessions: [[540, 690], [750, 930]] },
} as const;
export type MarketId = keyof typeof MARKETS;

export const CLOCK_ZONES = {
  local: 'Device time',
  'America/New_York': 'United States (New York)',
  'America/Los_Angeles': 'United States (Los Angeles)',
  'America/Sao_Paulo': 'Brazil (São Paulo)',
  'America/Toronto': 'Canada (Toronto)',
  'Europe/London': 'United Kingdom',
  'Europe/Berlin': 'Germany',
  'Europe/Paris': 'France',
  'Europe/Lisbon': 'Portugal',
  'Asia/Tokyo': 'Japan',
  'Asia/Hong_Kong': 'Hong Kong',
  'Asia/Shanghai': 'China (Shanghai)',
  'Asia/Kolkata': 'India',
  'Asia/Singapore': 'Singapore',
  'Australia/Sydney': 'Australia (Sydney)',
} as const;
export type ClockZone = keyof typeof CLOCK_ZONES;

// Official cash-equity calendars, in each exchange's local date. Weekend closures are implicit.
// NYSE: https://www.nyse.com/trade/hours-calendars
// Xetra: https://www.cashmarket.deutsche-boerse.com/cash-en/trading/trading-calendar-and-trading-hours
// B3: 2026 annual calendar and circular 057/2026-VNC for 2027.
// Tokyo: https://www.jpx.co.jp/english/corporate/about-jpx/calendar/
const holidays: Record<MarketId, Record<number, string[]>> = {
  us: {
    2026: '01-01 01-19 02-16 04-03 05-25 06-19 07-03 09-07 11-26 12-25'.split(' '),
    2027: '01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24'.split(' '),
  },
  europe: {
    2026: '01-01 04-03 04-06 05-01 12-24 12-25 12-26 12-31'.split(' '),
    2027: '01-01 03-26 03-29 05-01 12-24 12-25 12-26 12-31'.split(' '),
  },
  brazil: {
    2026: '01-01 02-16 02-17 04-03 04-21 05-01 06-04 09-07 10-12 11-02 11-20 12-24 12-25 12-31'.split(' '),
    2027: '01-01 02-08 02-09 03-26 04-21 05-27 09-07 10-12 11-02 11-15 12-24 12-31'.split(' '),
  },
  asia: {
    2026: '01-01 01-02 01-12 02-11 02-23 03-20 04-29 05-04 05-05 05-06 07-20 08-11 09-21 09-22 09-23 10-12 11-03 11-23 12-31'.split(' '),
    2027: '01-01 01-11 02-11 02-23 03-22 04-29 05-03 05-04 05-05 07-19 08-11 09-20 09-23 10-11 11-03 11-23 12-31'.split(' '),
  },
};
const earlyClose: Partial<Record<MarketId, Record<string, number>>> = {
  us: { '2026-11-27': 780, '2026-12-24': 780, '2027-11-26': 780 },
  europe: { '2026-12-30': 840 },
};

/**
 * NYSE regular close, in New York minutes, for a New York date (YYYY-MM-DD): null when the exchange is closed,
 * undefined for a year outside the calendar above.
 */
export function usRegularClose(date: string): number | null | undefined {
  const calendarDay = new Date(date + 'T12:00:00Z');
  const holiday = holidays.us[calendarDay.getUTCFullYear()];
  if (!holiday) return undefined;
  if (calendarDay.getUTCDay() === 0 || calendarDay.getUTCDay() === 6 || holiday.includes(date.slice(5))) return null;
  return earlyClose.us?.[date] ?? MARKETS.us.sessions[0][1];
}

const minute = 60_000;
const day = 1440 * minute;
const formatters = new Map<string, Intl.DateTimeFormat>();

function localTimestamp(instant: number, timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    formatters.set(timeZone, formatter);
  }
  const fields = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, Number(part.value)]));
  return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute);
}

export function marketStatus(market: MarketId, now: Date): { open: boolean; changesAt?: number } | undefined {
  const { zone, sessions } = MARKETS[market];
  const instant = now.getTime();
  const firstDay = Math.floor(localTimestamp(instant, zone) / day) * day;
  for (let calendarDay = firstDay; calendarDay <= firstDay + 7 * day; calendarDay += day) {
    const date = new Date(calendarDay);
    const holiday = holidays[market][date.getUTCFullYear()];
    if (!holiday) return calendarDay === firstDay ? undefined : { open: false };
    const key = date.toISOString().slice(0, 10);
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6 || holiday.includes(key.slice(5))) continue;

    // On trading days the zone offset at UTC noon also applies during the session.
    const noon = calendarDay + 720 * minute;
    const zoneOffset = localTimestamp(noon, zone) - noon;
    for (const [open, close] of sessions) {
      const lateOpen = market === 'brazil' && (key === '2026-02-18' || key === '2027-02-10') ? 780 : open;
      const brazilSummerClose = market === 'brazil' && localTimestamp(noon, 'America/New_York') - noon === -240 * minute;
      const closing = earlyClose[market]?.[key] ?? (brazilSummerClose ? 1015 : close);
      const opensAt = calendarDay + lateOpen * minute - zoneOffset;
      const closesAt = calendarDay + closing * minute - zoneOffset;
      if (instant < opensAt) return { open: false, changesAt: opensAt };
      if (instant < closesAt) return { open: true, changesAt: closesAt };
    }
  }
  return { open: false };
}
