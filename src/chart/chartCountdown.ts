import { exchangeChartTime, nextTimeframeStart } from './barAggregation.ts';
import type { Bar } from './barAggregation.ts';
import { isIntraday, timeframeCount, timeframeSeconds } from './timeframes.ts';
import type { Timeframe } from './timeframes.ts';
import { intradayBucket } from './intraday.ts';
import type { SessionMode } from './intraday.ts';

const ONE_DAY = 86400;
const MARKET_OPEN = 9.5 * 3600;
const MARKET_CLOSE = 16 * 3600;
const AFTER_HOURS_END = 20 * 3600;

export function formatCountdown(seconds: number) {
  const left = Math.max(0, Math.floor(seconds));
  const days = Math.floor(left / ONE_DAY);
  const hours = Math.floor((left % ONE_DAY) / 3600);
  const minutes = Math.floor((left % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${left % 60}s`;
}

/**
 * Quanto falta para a barra atual fechar, como no Lab: no intradiário até o fim da própria barra
 * (sem passar do fechamento do pregão), no diário até as 16h, e no semanal até a sexta — que no
 * pós-mercado de segunda a quinta continua contando.
 */
export function chartCountdown(timeframe: Timeframe, bars: Bar[], nowSeconds: number, session?: SessionMode): string | null {
  const last = bars.at(-1);
  if (!last) return null;
  if (session === 'continuous') {
    // A crypto bar closes on the UTC clock, at the end of its own period, any day of the week.
    const end = isIntraday(timeframe) ? last.time + timeframeSeconds(timeframe)
      : timeframe === '1D' ? last.time + ONE_DAY : nextTimeframeStart(last.time, timeframe, true);
    return nowSeconds >= last.time && nowSeconds < end ? formatCountdown(end - nowSeconds) : null;
  }
  const now = exchangeChartTime(nowSeconds);
  const today = Math.floor(now / ONE_DAY) * ONE_DAY;
  const clock = now - today;
  const weekday = new Date(today * 1000).getUTCDay();
  if (isIntraday(timeframe)) {
    if (session) {
      const bucket = intradayBucket(last.time, timeframeSeconds(timeframe) / 60, session);
      return bucket && now >= bucket.start && now < bucket.end ? formatCountdown(bucket.end - now) : null;
    }
    const barDay = Math.floor(last.time / ONE_DAY) * ONE_DAY;
    const barClock = last.time - barDay;
    let end = last.time + timeframeSeconds(timeframe);
    if (barClock >= MARKET_OPEN && barClock < MARKET_CLOSE) end = Math.min(end, barDay + MARKET_CLOSE);
    return now >= last.time && now < end ? formatCountdown(end - now) : null;
  }
  const weekly = timeframe.endsWith('W');
  const toFriday = (5 - weekday) * ONE_DAY + MARKET_CLOSE - clock;
  if (weekly && weekday >= 1 && weekday <= 4 && clock >= MARKET_CLOSE && clock < AFTER_HOURS_END) return formatCountdown(toFriday);
  if (weekday === 0 || weekday === 6 || clock < MARKET_OPEN || clock >= MARKET_CLOSE) return null;
  if (weekly) return formatCountdown(toFriday);
  if (timeframe.endsWith('M')) {
    const date = new Date(today * 1000);
    const months = timeframeCount(timeframe);
    const nextMonth = Math.floor(date.getUTCMonth() / months) * months + months;
    return formatCountdown(Date.UTC(date.getUTCFullYear(), nextMonth, 1) / 1000 - ONE_DAY + MARKET_CLOSE - now);
  }
  return Math.floor(last.time / ONE_DAY) * ONE_DAY === today ? formatCountdown(MARKET_CLOSE - clock) : null;
}
