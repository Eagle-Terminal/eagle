import type { Bar } from './series.ts';
import { fail } from './pine.ts';
import { aggregate } from './pineTimeframe.ts';

// An incomplete head remains useful for time-aligned studies, never as the current quote.
export type Feed = { symbol: string; period: string; bars: readonly Bar[]; incomplete?: boolean };
export type Market = {
  symbol: string; period: string; feeds: readonly Feed[];
  /** Exclusive end of local live coverage in UTC milliseconds, independent of the client clock. */
  liveThrough?: number;
  intraday?: (symbol: string, minutes: number) => readonly Bar[] | undefined;
  // The official chart knows the exchange calendar, trading session and loaded bases.
  // Only it can group an NYSE hourly bar at 09:30 rather than the UTC hour.
  localFrame?: (period: string) => readonly Bar[];
};
export type Frame = {
  bars: readonly Bar[]; lower: boolean; higher: boolean;
  first: Int32Array; last: Int32Array; confirmed: Int32Array;
};

// 1D e D são equivalentes. Um candle de 1440 minutos pode ter outro fechamento.
export function periodKey(tf: string) {
  return tf.replace(/^1([DWM])$/, '$1');
}

export function minutes(tf: string) {
  if (/^[1-9]\d{0,3}$/.test(tf) && +tf <= 1440) return +tf;
  if (/^[1-3]?D$/.test(tf)) return (Number(tf.slice(0, -1)) || 1) * 1440;
  if (/^[12]?W$/.test(tf)) return (Number(tf.slice(0, -1)) || 1) * 10080;
  if (/^([1-9]|1[0-2])?M$/.test(tf)) return (Number(tf.slice(0, -1)) || 1) * 43200;
  return fail('Intervalo sem suporte. Use minutos de 1 a 1440, D, W ou de 1M a 12M.');
}

export function validTimes(bars: readonly Bar[]) {
  let prev = -Infinity;
  for (const { openTime: open, closeTime: close } of bars) {
    if (open == null || close == null || !Number.isSafeInteger(open) || !Number.isSafeInteger(close) ||
        open <= prev || close < open || Math.abs(close) > 8640000000000000 || Math.abs(open) > 8640000000000000) {
      fail('Multi-timeframe exige horários de abertura e fechamento em ordem, em milissegundos.');
    }
    prev = close;
  }
}

// Os limites são inclusivos. Um candle que fecha após o fim da barra do gráfico não pode entrar nela.
function align(chart: readonly Bar[], bars: readonly Bar[], delta: number, liveThrough?: number): Frame {
  if (bars.length > 50000) fail('Limite de 50.000 barras por série.');
  validTimes(bars);
  const first = new Int32Array(chart.length).fill(-1), last = new Int32Array(chart.length).fill(-1);
  const confirmed = new Int32Array(chart.length).fill(-1);
  let next = 0;
  for (let i = 0; i < chart.length; i++) {
    const start = chart[i].openTime!;
    // A forming 15:55–16:00 candle must not release the day's close at 15:56.
    // Same-period requests can read the forming bar with its live flags.
    const end = delta !== 0 && liveThrough !== undefined && i === chart.length - 1
      ? Math.min(chart[i].closeTime!, liveThrough - 1) : chart[i].closeTime!;
    while (next < bars.length && bars[next].closeTime! < start) next++;
    if (delta > 0) {
      if (next < bars.length && bars[next].openTime! <= end) first[i] = next;
    } else {
      while (next < bars.length && bars[next].closeTime! <= end) {
        if (bars[next].openTime! >= start || delta === 0) {
          if (first[i] < 0) first[i] = next;
          last[i] = next;
        }
        next++;
      }
    }
    if (delta > 0) while (next < bars.length && bars[next].closeTime! <= end) next++;
    confirmed[i] = next - 1;
  }
  return { bars, first, last, confirmed, lower: delta < 0, higher: delta > 0 };
}

export function resolveFrame(chart: readonly Bar[], market: Market | undefined, symbol: string, period: string): Frame | undefined {
  validTimes(chart);
  const base = market ? minutes(market.period) : (chart[0].closeTime! - chart[0].openTime! + 1) / 60000;
  const requested = period === '' ? base : minutes(period);
  const local = symbol === (market?.symbol ?? '');
  const match = (bars: readonly Bar[]) => align(chart, bars, requested - base, local ? market?.liveThrough : undefined);
  const sources = market?.feeds.filter(feed => feed.symbol === symbol) ?? [];
  if (!local && !sources.length) return undefined;
  // Os fechamentos oficiais diários podem ser diferentes dos últimos negócios intradiários.
  const key = periodKey(period || market?.period || '');
  const exact = sources.find(feed => periodKey(feed.period) === key);
  if (exact) return match(exact.bars);
  if (local && requested === base && (!market || periodKey(market.period) === key)) return match(chart);
  if (local && market?.localFrame) return match(market.localFrame(key));
  if (requested < 1440 || key === '1440') {
    const generated = market?.intraday?.(symbol, requested);
    if (generated) return match(generated);
  }
  const eligible = sources.filter(f => {
    const n = minutes(f.period);
    return n < requested && (requested < 1440 ? requested % n === 0 : n <= 1440 || (n >= 43200 && requested % n === 0));
  }).sort((a,b) => minutes(b.period) - minutes(a.period));
  const source = local && base < requested ? chart : eligible[0]?.bars;
  if (!source) fail('Intervalo indisponível para ' + (symbol || 'o gráfico') + '. Carregue candles de ' + period + ' ou de um intervalo menor.');
  validTimes(source);
  const grouped = aggregate(source, period);
  return match(grouped.bars);
}
