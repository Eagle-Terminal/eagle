import { atr } from '../chart/calc/atr.ts';
import { candlePatterns, CANDLE_PATTERNS } from '../chart/calc/candlePatterns.ts';
import { adrPercent, bollinger, yearHighLow } from '../chart/calc/indicators.ts';
import { movingAverage } from '../chart/calc/ma.ts';
import { pocketPivot, udRatio } from '../chart/calc/volume.ts';
import { groupDailyBars } from '../chart/barAggregation.ts';
import { sessionLimits } from '../chart/intraday.ts';
import type { Bar } from '../chart/barAggregation.ts';
import type { Metric } from './catalog.ts';
import { change, day, delta, finite, mean, number, numeric, ratio, sum } from './inputs.ts';
import type { MetricInputs, MetricValue } from './inputs.ts';

const DAY = 86_400;
const high = (bars: readonly Bar[]) => bars.length ? Math.max(...bars.map(bar => bar.high)) : undefined;
const low = (bars: readonly Bar[]) => bars.length ? Math.min(...bars.map(bar => bar.low)) : undefined;
const compare = (a: unknown, b: unknown, operator: string) => {
  if (!finite(a) || !finite(b)) return undefined;
  return operator === '>' ? a > b : operator === '<' ? a < b : Math.abs(a - b) <= 1e-6;
};
const countryCalendar = (date: Date, months: number) => {
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(last, date.getUTCDate()));
  return first.getTime() / 1000;
};
const window = <T>(bars: readonly T[], n: number, end = bars.length) =>
  n > 0 && end >= n ? bars.slice(end - n, end) : [];
const priceAt = (bars: readonly Bar[], time: number) => bars.findLast(bar => bar.time <= time)?.close;
const flag = (curr: Bar | undefined, previous: Bar | undefined, relation: string) => {
  if (!curr || !previous) return undefined;
  if (relation.includes('Inside')) return curr.high < previous.high && curr.low > previous.low;
  if (relation.includes('Bullish')) return curr.low < previous.low && curr.close > previous.high;
  if (relation.includes('Bearish')) return curr.high > previous.high && curr.close < previous.low;
  return curr.high > previous.high && curr.low < previous.low;
};
const aggregated = (rows: readonly Bar[]) => rows.length ? {
  time: rows[0].time, open: rows[0].open, close: rows.at(-1)!.close, high: high(rows)!, low: low(rows)!,
  volume: rows.reduce((total, bar) => total + bar.volume, 0),
} : undefined;
const sessionOf = (bar: Bar) => {
  const minute = (bar.time % DAY) / 60;
  const date = Math.floor(bar.time / DAY) * DAY;
  const limits = sessionLimits(date, 'regular'), extended = sessionLimits(date, 'extended');
  if (!limits || !extended || minute < extended.start || minute >= extended.end) return undefined;
  return minute < limits.start ? 'Pre' : minute >= limits.end ? 'Post' : 'Regular';
};
const candleByName = new Map<string, keyof typeof CANDLE_PATTERNS>(
  Object.entries(CANDLE_PATTERNS).map(([key, [name]]) => [name, key as keyof typeof CANDLE_PATTERNS]));

export function priceEvaluator(input: MetricInputs) {
  const bars = [...(input.bars ?? [])];
  const b = bars.at(-1);
  if (!b) return (_metric: Metric): MetricValue | undefined => undefined;
  const prev = bars.at(-2);
  const c = b.close;
  const at = b.time;
  const date = new Date(at * 1000);
  const weekly = groupDailyBars(bars, '1W');
  const monthly = groupDailyBars(bars, '1M');
  const week = weekly.at(-1);
  const month = monthly.at(-1);
  const close = bars.map(bar => bar.close);
  const byTime = new Map(input.benchmark?.map(bar => [day(bar.time), bar.close]));
  const pairs = bars.flatMap(bar => {
    const benchmark = byTime.get(day(bar.time));
    return finite(benchmark) && benchmark > 0 ? [{ bar, benchmark, rs: bar.close / benchmark }] : [];
  });
  const aligned = pairs.at(-1)?.bar.time === at;
  const ranges = yearHighLow(bars);
  const yHigh = ranges.high.at(-1), yLow = ranges.low.at(-1);
  const atrCache = new Map<number, number[]>();
  const averages = new Map<string, number[]>();
  let detected: ReturnType<typeof candlePatterns>[number] | undefined;
  function atrSeries(n: number) {
    if (!atrCache.has(n)) atrCache.set(n, atr(bars, n));
    return atrCache.get(n)!;
  }
  function avg(n: number, type: 'EMA' | 'SMA' = 'SMA', w = false, offset = 0) {
    const key = `${type}:${n}:${w}`;
    if (!averages.has(key)) averages.set(key, movingAverage(type, w ? weekly.map(bar => bar.close) : close, n));
    return averages.get(key)?.at(-1 - offset);
  }
  const adr = (n: number) => mean(window(bars, n).map(row => row.high - row.low));
  const vma = (n: number, w = false, dollars = false) => {
    const rows = w ? weekly : bars;
    return mean(window(rows, n, rows.length - 1).map(bar => dollars ? bar.volume * bar.close : bar.volume));
  };
  const firstPeriod = (period: string) => {
    if (period === 'WTD') return week?.time ?? at;
    if (period === 'MTD') return month?.time ?? at;
    if (period === 'QTD') return Date.UTC(date.getUTCFullYear(), Math.floor(date.getUTCMonth() / 3) * 3, 1) / 1000;
    if (period === 'YTD') return Date.UTC(date.getUTCFullYear(), 0, 1) / 1000;
    return Math.floor(at / DAY) * DAY;
  };
  const intraday = [...(input.intraday ?? [])];
  const today = input.asOf ?? day(at);
  const todayRows = intraday.filter(row => day(row.time) === today);
  const regular = aggregated(todayRows.filter(row => sessionOf(row) === 'Regular'));
  const cut = (which: 'Pre' | 'Post') => aggregated(todayRows.filter(row => sessionOf(row) === which));
  const before = (timestamp: number) => bars.findLast(bar => bar.time < timestamp)?.close;
  function vwap(period: string) {
    const start = firstPeriod(period);
    if (!intraday.length || day(intraday[0].time) > day(start)) return undefined;
    const slice = intraday.filter(row => row.time >= start && sessionOf(row) === 'Regular');
    return ratio(sum(slice.map(row => (row.high + row.low + row.close) / 3 * row.volume)), sum(slice.map(row => row.volume)));
  }
  function rsEvent(n: number, isLow: boolean, beforePrice: boolean) {
    if (!aligned || pairs.length < n) return undefined;
    const last = pairs.at(-1)!;
    const past = pairs.slice(-n, -1);
    const extreme = isLow ? Math.min(...past.map(row => row.rs)) : Math.max(...past.map(row => row.rs));
    const hit = isLow ? last.rs < extreme : last.rs > extreme;
    return hit && (!beforePrice || last.bar.close <= Math.max(...past.map(row => row.bar.close)));
  }
  function regress(rows: readonly { bar: Bar; benchmark: number }[], n: number, minimum: number) {
    const series = window(rows, Math.min(n + 1, rows.length));
    if (series.length <= minimum) return undefined;
    const x = series.slice(1).map((row, i) => change(row.benchmark, series[i].benchmark));
    const y = series.slice(1).map((row, i) => change(row.bar.close, series[i].bar.close));
    if (!numeric(x) || !numeric(y)) return undefined;
    const xs: readonly number[] = x, ys: readonly number[] = y;
    const xm = mean(xs)!, ym = mean(ys)!;
    const variance = xs.reduce((s, v) => s + (v - xm) ** 2, 0);
    if (variance === 0) return undefined;
    const beta = xs.reduce((s, v, i) => s + (v - xm) * (ys[i] - ym), 0) / variance;
    return { beta, alpha: ym - beta * xm };
  }
  function rangePosition(row: Bar | undefined) {
    return row && ratio(row.close - row.low, row.high - row.low, 100);
  }
  function extended(metric: Metric) {
    const which = metric.name.startsWith('Pre') ? 'Pre' : 'Post';
    const selected = cut(which);
    if (!selected) return undefined;
    const reference = which === 'Pre' ? (today === day(at) ? prev?.close : c) : regular?.close ?? (today === day(at) ? c : undefined);
    const key = metric.name.split(' ').at(-1);
    if (metric.family === 'Variação de preço' || metric.family === 'Gap') {
      const current = metric.family === 'Gap' ? selected.open : selected.close;
      return key === '%' ? change(current, reference) : delta(current, reference);
    }
    if (metric.family === 'Volume relativo') return ratio(selected.volume, vma(metric.name.includes('20d') ? 20 : 50), 100);
    if (metric.family === 'Giro do float') return ratio(selected.volume, input.profile?.floatShares, 100);
    return { Last: selected.close, Open: selected.open, High: selected.high, Low: selected.low, Volume: selected.volume }[key ?? ''];
  }
  function volatilityPercent(n: number) {
    return ratio(atrSeries(n).at(-1), c, 100);
  }
  function returns(metric: Metric) {
    const name = metric.name;
    const ago = name.match(/(\d+)d Ago/);
    if (/Yesterday|d Ago/.test(name)) {
      const offset = Number(ago?.[1] ?? 1);
      return change(close.at(-1 - offset), close.at(-2 - offset));
    }
    const d = name.match(/(\d+)d$/);
    const months = name.match(/(\d+)M$/);
    const years = name.match(/([\d.]+) Yrs?$/);
    const period = name.match(/\b(WTD|MTD|QTD|YTD)\b/)?.[1];
    let ref = prev?.close;
    if (d) ref = close.at(-1 - Number(d[1]));
    else if (months || years) ref = priceAt(bars, countryCalendar(date, months ? Number(months[1]) : Number(years?.[1]) * 12));
    else if (period || name.includes('Current Week')) ref = before(firstPeriod(period ?? 'WTD'));
    else if (name.includes("Week's Open")) ref = week?.open;
    else if (name.endsWith('From Open')) ref = b?.open;
    else if (name.endsWith('From High')) ref = b?.high;
    else if (name.endsWith('From Low')) ref = b?.low;
    else if (name.endsWith('- IPO')) ref = input.historyFromListing ? bars[0]?.close : undefined;
    else if (name.includes('Last Earnings')) {
      const event = input.earnings?.filter(row => row.date <= day(at) && finite(row.eps)).sort((a, z) => z.date.localeCompare(a.date))[0];
      ref = event && bars.find(row => day(row.time) === event.date)?.close;
    }
    return name.startsWith('$') ? delta(c, ref) : change(c, ref);
  }
  function ms(id: number) {
    if (id === 79 || id === 80 || id === 81) return undefined; // MS benchmark/period distinguished from the Lab variant.
    if (id >= 97 && id <= 99) return compare(b!.volume, (() => {
      const past = window(bars, [5, 10, 20][id - 97], bars.length - 1);
      return past.length ? Math.max(...past.map(row => row.volume)) : undefined;
    })(), '>');
    if (id >= 100 && id <= 103) {
      const n = [30, 21, 30, 50][id - 100];
      const rows = window(bars, n + 1, bars.length - 1);
      return mean(rows.slice(1).map((bar, i) => id === 100
        ? Math.max(bar.high - bar.low, Math.abs(bar.high - rows[i].close), Math.abs(bar.low - rows[i].close))
        : 100 * Math.max(bar.high - bar.low, Math.abs(bar.high - rows[i].close), Math.abs(bar.low - rows[i].close)) / rows[i].close));
    }
    if ((id === 104 || id === 105) && input.profile?.benchmarkId === 'SPX') {
      const currentWeek = week?.time ?? at;
      const fit = regress(pairs.filter(item => item.bar.time < currentWeek), 260, 130);
      return id === 104 ? fit?.alpha : fit?.beta;
    }
    if (id === 84) return change(c, before(firstPeriod('WTD')));
    if (id === 92 && input.profile?.regularClosed === true) return change(b?.volume, vma(50));
    if (id === 93 && input.profile?.weekClosed === true) return change(week?.volume, vma(10, true));
    if (id === 94) {
      const rows = window(bars, 52, bars.length - 1);
      if (!rows.length) return undefined;
      const up = rows.slice(1).filter((bar, i) => bar.close >= rows[i].close);
      const down = rows.slice(1).filter((bar, i) => bar.close < rows[i].close);
      return ratio(up.reduce((total, bar) => total + bar.volume, 0), down.reduce((total, bar) => total + bar.volume, 0));
    }
    if (id === 166) return weekly.at(-2)?.high;
    return undefined;
  }
  return (metric: Metric): MetricValue | undefined => {
    if (metric.id.startsWith('MS-')) return ms(Number(metric.id.slice(3)));
    if (metric.category === 'Pre/Post Market') return extended(metric);
    const f = metric.family, n = metric.name;
    const look = Number(n.match(/\b(\d+)\s*[dw]\b/i)?.[1] ?? 0);
    const row = n.startsWith('Weekly') ? week : n.startsWith('Monthly') ? month : b;
    switch (f) {
      case 'Último preço': return n === 'Live Price' ? number(input.profile, 'livePrice') : c;
      case 'Abertura': return row?.open;
      case 'Máxima': return row?.high;
      case 'Mínima': return row?.low;
      case 'Volume': return n === 'Total Volume' ? number(input.profile, 'totalVolume') : row?.volume;
      case 'Variação de preço':
      case 'Variação de sessão passada': return returns(metric);
      case 'Closing range': return rangePosition(n === 'DCR' ? b : n === 'WCR' ? week : month);
      case 'VWAP':
      case 'Distância do VWAP':
      case 'Preço acima do VWAP': {
        const period = /WTD|Week/.test(n) ? 'WTD' : /MTD|Month/.test(n) ? 'MTD' : /YTD|Year/.test(n) ? 'YTD' : 'D';
        const value = vwap(period);
        return f === 'VWAP' ? value : f === 'Distância do VWAP' ? change(c, value) : compare(c, value, '>');
      }
      case 'Gap':
      case 'Gap em aberto': {
        if (!prev || f === 'Gap em aberto' && b.low <= prev.close && b.high >= prev.close) return undefined;
        return n.endsWith('%') ? change(b.open, prev.close) : delta(b.open, prev.close);
      }
      case 'Máxima histórica ou em janela': return n.includes('All Time') ? input.historyFromListing ? high(bars) : undefined : yHigh;
      case 'Mínima histórica ou em janela': return n.includes('All Time') ? input.historyFromListing ? low(bars) : undefined : yLow;
      case 'Evento de nova máxima': return compare(n.includes('Week') && n.includes('This') ? week?.high : b.high,
        n.includes('All Time') ? input.historyFromListing ? high(bars) : undefined : yHigh, '=');
      case 'Evento de nova mínima': return compare(n.includes('This Week') ? week?.low : b.low,
        n.includes('All Time') ? input.historyFromListing ? low(bars) : undefined : yLow, '=');
      case 'Distância da máxima': return change(c, n.includes('All Time') ? input.historyFromListing ? high(bars) : undefined : yHigh);
      case 'Distância da mínima': return change(c, n.includes('All Time') ? input.historyFromListing ? low(bars) : undefined : yLow);
      case 'Preço vs SMA': return change(c, avg(look, 'SMA', /\dw/.test(n)));
      case 'Preço vs EMA': return change(c, avg(look, 'EMA'));
      case 'Volume financeiro': return c * b.volume;
      case 'Volume financeiro médio': return vma(look, false, true);
      case 'Volume médio': return vma(look, /\dw/.test(n));
      case 'Razão volume de alta/baixa': return udRatio(bars, look).at(-1);
      case 'Volume relativo': {
        const w = n.startsWith('Weekly');
        const current = w ? week?.volume : b.volume;
        const reference = n.endsWith('Last Week') ? weekly.at(-2)?.volume : n.endsWith('Yesterday') ? prev?.volume : vma(look, w);
        return n.startsWith('RV ') ? ratio(current, reference) : change(current, reference);
      }
      case 'Volume projetado': return input.profile?.regularClosed === true ? b.volume : number(input.profile, 'projectedVolume' + look);
      case 'Run Rate de volume': return ratio(input.profile?.regularClosed === true ? b.volume :
        number(input.profile, 'projectedVolume' + look), vma(look), 100);
      case 'Giro do float': return ratio(b.volume, input.profile?.floatShares, 100);
      case 'Giro médio do float': return undefined; // Requires historical float observations at each bar.
      case 'Evento de maior volume': {
        const periods = n === 'HV1' ? bars.filter(bar => bar.time > at - 365 * DAY)
          : n === 'HVE' || n === 'HVIPO' ? input.historyFromListing ? n === 'HVE' ? bars : bars.slice(1) : []
            : bars.filter(bar => typeof input.profile?.lastEarningsDate === 'string' && day(bar.time) >= input.profile.lastEarningsDate);
        return periods.length ? b.volume >= Math.max(...periods.map(bar => bar.volume)) : undefined;
      }
      case 'Movimento implícito': {
        const premium = n.startsWith('Weekly') ? input.optionMoves?.weekly : input.optionMoves?.monthly;
        return n.endsWith('%') ? ratio(premium, c, 100) : premium;
      }
      case 'Beta': return regress(pairs, 252, 126)?.beta;
      case 'Comparações de OHLC com sessão anterior': {
        const compareParts = /^(Close|High|Low) ([<>]) Yesterday (Close|High|Low)$/.exec(n);
        if (!compareParts || !prev) return undefined;
        const field = (x: string) => x.toLowerCase() as 'close' | 'high' | 'low';
        return compare(b[field(compareParts[1])], prev[field(compareParts[3])], compareParts[2]);
      }
      case 'Abertura igual a extremo': return compare(b.open, n.endsWith('High') ? b.high : b.low, '=');
      case 'Inside Bar':
      case 'Double Inside Bar':
      case 'Outside Bar': {
        const series = n.endsWith('Week') ? weekly : bars;
        const first = flag(series.at(-1), series.at(-2), n);
        const second = f === 'Double Inside Bar' ? flag(series.at(-2), series.at(-3), n) : true;
        return first === undefined || second === undefined ? undefined : first && second;
      }
      case 'Ordem das médias móveis': {
        const a = [...n.matchAll(/(\d+) Day/g)].map(match => avg(Number(match[1])));
        if (!numeric(a)) return undefined;
        const values: readonly number[] = a;
        return values.slice(1).every((older, i) => values[i] > older);
      }
      case 'Média móvel vs valor histórico': {
        const sides = n.split(' > ').map(side => Number(side.match(/(\d+) Months? Ago/)?.[1] ?? 0));
        return compare(avg(200, 'SMA', false, sides[0] * 21), avg(200, 'SMA', false, sides[1] * 21), '>');
      }
      case 'Inclinação da SMA em %': return change(avg(Number(n.match(/(\d+) SMA/)?.[1])), avg(Number(n.match(/(\d+) SMA/)?.[1]), 'SMA', false, 1));
      case 'Inclinação da SMA em ADR': {
        const length = Number(n.match(/(\d+) SMA/)?.[1]);
        return ratio(delta(avg(length), avg(length, 'SMA', false, 1)), adr(20));
      }
      case 'Retorno relativo ao S&P 500': {
        const start = pairs.findLast(item => item.bar.time <= at - 182 * DAY);
        return aligned && start ? delta(change(c, start.bar.close), change(pairs.at(-1)?.benchmark, start.benchmark)) : undefined;
      }
      case 'Dias de força relativa': {
        const chosen = aligned ? window(pairs, look + 1) : [];
        if (!chosen.length) return undefined;
        const count = chosen.slice(1).filter((item, i) => item.rs > chosen[i].rs).length;
        return n.includes('%') ? 100 * count / look : count;
      }
      case 'Fase de RS': {
        const reference = aligned ? pairs.at(-22) : undefined;
        if (!reference) return undefined;
        return `RS ${pairs.at(-1)!.rs >= reference.rs ? 'alta' : 'baixa'} / preço ${c >= reference.bar.close ? 'alta' : 'baixa'}`;
      }
      case 'Novas máximas de RS':
      case 'Novas máximas de RS antes do preço':
      case 'Novas mínimas de RS': return rsEvent(21 * Number(n.match(/(\d+) month/i)?.[1]), f === 'Novas mínimas de RS', f.includes('antes'));
      case 'Proximidade da máxima da linha RS': {
        const selected = aligned ? window(pairs, 252) : [];
        if (!selected.length) return undefined;
        return change(selected.at(-1)?.rs, Math.max(...selected.map(row => row.rs)))! >= -Number(n.match(/(\d+)%/)?.[1]);
      }
      case 'ADR': return n.includes('%') ? adrPercent(bars, look).at(-1) : adr(look);
      case 'ATR': return n.includes('%') ? volatilityPercent(look) : atrSeries(look).at(-1);
      case 'ATR% em múltiplos da média': return ratio(delta(c, avg(50)), atrSeries(14).at(-1));
      case 'Distância da banda de Bollinger': {
        const bands = bollinger(close, 20, 2);
        return change(c, n.includes('Lower') ? bands.lower.at(-1) : bands.upper.at(-1));
      }
      case 'Distância em ATR': return ratio(delta(c, n.includes('LOD') ? b.low : b.open), atrSeries(14).at(-1), 100);
      case 'Distância em ADR': return ratio(delta(c, b.low), adr(20), 100);
      case 'Faixa anterior em ATR': return ratio(delta(prev?.high, prev?.low), atrSeries(14).at(-2), 100);
      case 'Faixa anterior em ADR': return ratio(delta(prev?.high, prev?.low), mean(window(bars, 20, bars.length - 1).map(bar => bar.high - bar.low)), 100);
      case 'Faixa anterior abaixo de ATR': return compare(delta(prev?.high, prev?.low), atrSeries(14).at(-2), '<');
      case 'Faixa anterior abaixo de ADR': return compare(delta(prev?.high, prev?.low), mean(window(bars, 20, bars.length - 1).map(bar => bar.high - bar.low)), '<');
      case 'RMV': {
        const values = window(bars, look + 2).slice(2).map((bar, i) => {
          const sample = bars.slice(bars.length - look - 2 + i, bars.length - look + i + 1);
          return ratio(delta(high(sample), low(sample)), bar.close);
        });
        if (!numeric(values)) return undefined;
        const resolved: readonly number[] = values;
        const floor = Math.min(...resolved), width = Math.max(...resolved) - floor;
        return width <= 1e-12 ? 0 : Math.round(100 * (resolved.at(-1)! - floor) / width);
      }
      case 'Pocket Pivots': {
        const history = window(bars, 11, bars.length - 1);
        const downs = history.slice(1).filter((bar, i) => bar.close < history[i].close);
        return downs.length && prev ? pocketPivot(bars, 10).at(-1) && b.volume > 1.2 * Math.max(...downs.map(bar => bar.volume)) : undefined;
      }
      case 'Volume Dry Up': {
        const history = window(bars, 10, bars.length - 1);
        return history.length ? b.volume < Math.min(...history.map(bar => bar.volume)) : undefined;
      }
      default: {
        const candle = candleByName.get(n);
        if (!candle) return undefined;
        detected ??= candlePatterns(bars).at(-1) ?? [];
        return detected.includes(candle);
      }
    }
  };
}
