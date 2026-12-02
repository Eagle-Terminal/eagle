const ONE_DAY = 86400;
const BAR_COUNT = 360;
const LAST_DAY = Date.UTC(2026, 10, 27) / 1000;

/** Bounded, repeatable OHLCV for the chart migration preview. */
export function demoBars(symbol: string) {
  let seed = 5381;
  for (const character of symbol) seed = (Math.imul(seed, 33) ^ character.charCodeAt(0)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  const days: number[] = [];
  for (let time = LAST_DAY; days.length < BAR_COUNT; time -= ONE_DAY) {
    const weekday = new Date(time * 1000).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(time);
  }

  let previous = 45 + random() * 65;
  return days.reverse().map((time, index) => {
    const open = previous * (1 + (random() - 0.5) * 0.016);
    const change = (random() - 0.48) * 0.043 + Math.sin(index / 18) * 0.0045;
    const close = open * (1 + change);
    previous = close;
    return {
      time, open, close,
      high: Math.max(open, close) * (1 + random() * 0.017),
      low: Math.min(open, close) * (1 - random() * 0.017),
      volume: Math.round(300000 + random() * 900000 + Math.abs(change) * 35000000),
    };
  });
}
