import type { Bar } from './series.ts';
import { fail } from './pine.ts';
import { minutes, periodKey, validTimes, type Feed } from './pineMarket.ts';

export const csvHeader = 'symbol,timeframe,openTime,closeTime,open,high,low,close,volume';

export function parseFeeds(text: string): Feed[] {
  const groups = new Map<string, { symbol: string; period: string; bars: Bar[] }>();
  const lines = text.trim().split(/\r?\n/);
  if (lines[0]?.trim() !== csvHeader) fail('O cabeçalho deve seguir o modelo CSV.');
  if (lines.length > 100001) fail('Limite de 100.000 candles por arquivo.');
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const [ticker, period, ...fields] = lines[i].split(',').map(s => s.trim());
    const symbol = ticker.toUpperCase();
    const [openTime, closeTime, open, high, low, close, volume] = fields.map(Number);
    if (!/^[A-Z0-9._!:-]{1,60}$/.test(symbol) || fields.length !== 7 ||
      fields.some(f => !f || !Number.isFinite(Number(f))) || volume < 0 ||
      low > Math.min(open, close) || high < Math.max(open, close) || closeTime < openTime ||
      !Number.isSafeInteger(openTime) || !Number.isSafeInteger(closeTime) ||
      Math.max(Math.abs(openTime),Math.abs(closeTime)) > 8640000000000000) fail('Candle inválido na linha ' + (i + 1) + '.');
    const duration = minutes(period);
    if ((duration < 1440 || period === '1440') && closeTime - openTime >= duration * 60000) fail('Duração incompatível na linha ' + (i + 1) + '.');
    const key = symbol + '/' + periodKey(period);
    let group = groups.get(key);
    if (!group) {
      if (groups.size >= 5000) fail('Limite de 5.000 séries por arquivo.');
      groups.set(key, group = { symbol, period, bars: [] });
    }
    if (group.bars.length >= 50000) fail('Limite de 50.000 candles por série.');
    const iso = new Date(openTime).toISOString();
    const date = iso.slice(8,10) + '/' + iso.slice(5,7) + (duration < 1440 ? ' ' + iso.slice(11,16) : '');
    group.bars.push({ date, openTime, closeTime, open, high, low, close, volume });
  }
  if (!groups.size) fail('CSV sem candles.');
  for (const { bars } of groups.values()) {
    bars.sort((a,b) => a.openTime! - b.openTime!);
    validTimes(bars);
  }
  return [...groups.values()];
}
