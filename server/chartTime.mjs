// Same conversion as exchangeChartTime in src/chart/demoBars.ts, kept here so the service does not load the demo data.
// Chart times are New York wall-clock instants written as UTC seconds.
const marketClock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' });

function exchangeOffset(time) {
  const offset = marketClock.formatToParts(time * 1000).find(part => part.type === 'timeZoneName')?.value;
  return (Number(offset?.replace('GMT', '')) || 0) * 3600;
}

export const exchangeChartTime = time => time + exchangeOffset(time);
