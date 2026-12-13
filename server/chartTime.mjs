// Converts timestamps to exchange wall time on the history service.
// Chart times are New York wall-clock instants written as UTC seconds.
const marketClock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' });

function exchangeOffset(time) {
  const offset = marketClock.formatToParts(time * 1000).find(part => part.type === 'timeZoneName')?.value;
  return (Number(offset?.replace('GMT', '')) || 0) * 3600;
}

export const exchangeChartTime = time => time + exchangeOffset(time);
