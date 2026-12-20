import { periodKey, type Feed } from '../builder/pineMarket.ts';
import { createTaStep } from '../builder/pineTa.ts';
import { completeBars, type Member } from '../builder/program/universe.ts';
import type { Bar } from '../builder/series.ts';

type Source = Member | Feed;
type Window = 'W' | 'M' | 'Q' | 'Y';
type Close = Pick<Bar, 'close'>;
type Extreme = 'high' | 'low' | 'volume';
const day = 86400000;
type Grouped = { bars: readonly Bar[]; partialFirst: boolean; full?: readonly Bar[] };
type Pair = { value:number; close:number; benchmark:number };
// Compartilhado pelos leitores de uma sessão. Só o ativo em avaliação
// precisa reter as séries derivadas. O motor guarda os resultados escalares.
export type WorkingSeries = { source?: Source; W?: Grouped; M?: Grouped; rs?: Pair[] };

// Os arquivos e as séries do Eagle usam UTC. Jamais interpretar rótulos dd/mm como datas.
function date(bar?: Bar) {
  const time = bar?.openTime;
  return time != null && Number.isSafeInteger(time) && Math.abs(time) <= 8640000000000000
    ? Math.floor(time / day) * day : NaN;
}

function boundary(time: number, interval: Window) {
  const d = new Date(time);
  if (interval === 'W') return time - ((d.getUTCDay() + 6) % 7) * day;
  const months = interval === 'M' ? 1 : interval === 'Q' ? 3 : 12;
  return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / months) * months, 1);
}

function monthOffset(time: number, months: number) {
  const d = new Date(time);
  const year = d.getUTCFullYear(), month = d.getUTCMonth() - months;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(last, d.getUTCDate()));
}

function atOrBefore(bars: readonly Bar[], time: number) {
  let low = 0, high = bars.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (date(bars[mid]) <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

// Ausência numérica interna propaga-se nas fórmulas. A fronteira do SDK a converte em null.
function change(price: number, base: number, percent = true) {
  if (!percent) return price - base;
  return base === 0 ? NaN : 100 * (price - base) / Math.abs(base);
}
function ratio(amount: number, base: number) {
  return base > 0 ? amount / base : NaN;
}
function mean<T>(bars: readonly T[], n: number, pick: (bar: T) => number, offset = 0) {
  const end = bars.length - offset;
  if (end < n) return NaN;
  let sum = 0;
  for (let i = end - n; i < end; i++) sum += pick(bars[i]);
  return sum / n;
}
const sma = (bars: readonly Close[], n: number, offset = 0) => mean(bars, n, b => b.close, offset);
const range = (b: Bar) => b.high - b.low;

// Retém somente o trecho necessário para as médias e comparações semanais e mensais.
// Uma primeira barra truncada não pode representar uma semana ou um mês inteiro.
function aggregate(daily: readonly Bar[], interval: 'W' | 'M'): Grouped {
  const groups: Bar[] = [];
  let partialFirst = false;
  for (let i = Math.max(0, daily.length - 1827); i < daily.length; i++) {
    const bar = daily[i], time = date(bar);
    if (!Number.isFinite(time)) return { bars: [], partialFirst: false };
    const start = boundary(time, interval);
    const current = groups.at(-1);
    if (!current || current.openTime !== start) {
      groups.push({ ...bar, openTime: start });
      if (groups.length === 1) partialFirst = start !== time;
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.volume += bar.volume;
      current.close = bar.close;
      current.closeTime = bar.closeTime;
    }
  }
  return { bars: groups, partialFirst };
}

// Modelo aproximado de 30 semanas da especificação do Lab. Não substitui o replay 10/40.
function weinstein(weeks: readonly Close[]) {
  function stage(offset: number) {
    const current = sma(weeks, 30, offset);
    const slope = change(current, sma(weeks, 30, offset + 4));
    if (!Number.isFinite(slope)) return null;
    const close = weeks.at(-1 - offset)!.close;
    if (slope > 1) return close > current ? 2 : 3;
    if (slope < -1) return close < current ? 4 : 1;
    const previous = sma(weeks, 30, offset + 13);
    return Number.isFinite(previous) ? (current >= previous ? 3 : 1) : null;
  }
  const current = stage(0);
  if (current === null) return null;
  for (let i = 1; i <= 7; i++) {
    const previous = stage(i);
    if (previous === null) break;
    if (previous !== current) return 'S' + current + 'A';
  }
  return 'S' + current;
}

// Um único SPY diário, com o mesmo calendário observado pelo ativo. Nunca substituir o
// índice por outro ticker ou comparar as últimas barras sem conferir as datas.
type Benchmark = { bars: readonly Bar[]; index: Map<number, number> };
export function spyLookup(sources: Iterable<Source>) {
  let feed: Feed | undefined;
  let matches = 0;
  for (const source of sources) {
    if (!('bars' in source) || !/(?:^|:)SPY$/.test(source.symbol) || periodKey(source.period) !== 'D') continue;
    if (source.symbol === 'SPY') {
      feed = source;
      break;
    }
    // Mais de uma bolsa, sem preferência segura. Um SPY exato ainda tem prioridade.
    feed = ++matches === 1 ? source : undefined;
  }
  let benchmark: Benchmark | undefined;
  return () => {
    if (!feed || benchmark) return benchmark;
    const index = new Map<number, number>();
    for (const [i, bar] of feed.bars.entries()) {
      const time = date(bar);
      if (Number.isFinite(time)) index.set(time, i);
    }
    return benchmark = { bars: feed.bars, index };
  };
}

export class MarketMetrics {
  readonly source: Source;
  readonly period: string;
  readonly daily: readonly Bar[];
  private cache?: Map<string, unknown>;
  private readonly spy: () => Benchmark | undefined;
  private readonly working: WorkingSeries;

  constructor(source: Source, spy: () => Benchmark | undefined, working: WorkingSeries = {}) {
    this.source = source;
    this.spy = spy;
    this.working = working;
    this.period = 'weeks' in source ? 'W' : periodKey(source.period);
    this.daily = 'bars' in source && this.period === 'D' ? source.bars : [];
  }

  private memo<T>(key: string, compute: () => T): T {
    const cache = this.cache ??= new Map();
    if (!cache.has(key)) cache.set(key, compute());
    return cache.get(key) as T;
  }

  private current() {
    const working = this.working;
    if (working.source !== this.source) {
      working.source = this.source;
      working.W = working.M = working.rs = undefined;
    }
    return working;
  }

  private grouped(interval: 'W' | 'M'): Grouped {
    const working = this.current();
    const cached = working[interval];
    if (cached) return cached;
    if (this.period === interval && 'bars' in this.source) return working[interval] = { bars: this.source.bars, partialFirst: false };
    if (interval==='W' && 'weeks' in this.source && completeBars(this.source.weeks)) return working.W = {bars:this.source.weeks,partialFirst:false};
    return working[interval] = aggregate(this.daily, interval);
  }

  series(interval: 'D' | 'W' | 'M'): readonly Bar[] {
    if (interval === 'D') return this.daily;
    const group = this.grouped(interval);
    return group.partialFirst ? group.full ??= group.bars.slice(1) : group.bars;
  }

  private weekly(complete: boolean): readonly Close[] {
    if ('weeks' in this.source) return this.source.weeks;
    const { bars } = this.grouped('W');
    if (!complete || this.period === 'W' || !bars.length) return bars;
    const time = date(this.daily.at(-1));
    return time >= boundary(time, 'W') + 4 * day ? bars : bars.slice(0, -1);
  }

  stage30() { return weinstein(this.weekly(true)); }

  weeklySignal(tight: boolean) {
    const closes = this.weekly(true).slice(tight ? -3 : -6).map(b => b.close);
    if (closes.length < (tight ? 3 : 6)) return NaN;
    if (!tight) return Number(closes.every((v, i) => !i || v > closes[i - 1]));
    const low = Math.min(...closes);
    return low > 0 ? Number(Math.max(...closes) <= low * 1.01) : NaN;
  }

  closingRange(interval: 'D' | 'W' | 'M') {
    const b = this.series(interval).at(-1);
    return b ? 100 * ratio(b.close - b.low, range(b)) : NaN;
  }

  dailyChange(base: 'open' | 'high' | 'low' | number, pct: boolean, offset = 0) {
    const bar = this.daily.at(-1 - offset);
    if (!bar) return NaN;
    const reference = typeof base === 'number' ? this.daily.at(-1 - offset - base)?.close : bar[base];
    return change(bar.close, reference ?? NaN, pct);
  }

  fromWeekOpen(pct: boolean) {
    const week = this.series('W').at(-1);
    return week ? change(week.close, week.open, pct) : NaN;
  }

  calendarChange(window: Window | number, pct = true) {
    if ((window === 'W' || window === 'M') && window === this.period) {
      const bars = window === 'W' ? this.weekly(false) : this.series('M');
      return bars.length >= 2 ? change(bars.at(-1)!.close, bars.at(-2)!.close, pct) : NaN;
    }
    const end = date(this.daily.at(-1));
    if (!Number.isFinite(end)) return NaN;
    const target = typeof window === 'number' ? monthOffset(end, window) : boundary(end, window) - day;
    const reference = this.daily[atOrBefore(this.daily, target)];
    if (!reference || (typeof window !== 'number' && date(reference) < boundary(target, window))) return NaN;
    return change(this.daily.at(-1)!.close, reference.close, pct);
  }

  gap(pct: boolean, unfilled: boolean) {
    const prev = this.daily.at(-2), current = this.daily.at(-1);
    if (!prev || !current) return NaN;
    if (unfilled && current.low <= prev.close && current.high >= prev.close) return NaN;
    return change(current.open, prev.close, pct);
  }

  vwap(interval: 'D' | 'W' | 'M' | 'Y', mode: 'price' | 'above' | 'distance') {
    const intraday = /^[1-9]\d{0,3}$/.test(this.period) && +this.period < 1440;
    const bars = intraday && 'bars' in this.source ? this.source.bars : this.daily;
    const current = bars.at(-1);
    if (!current) return NaN;
    const value = this.memo('vwap' + interval, () => {
      let first = bars.length - 1;
      if (intraday || interval !== 'D') {
        const start = interval === 'D' ? date(current) : boundary(date(current), interval);
        const earliest = intraday ? bars[0].openTime ?? NaN : date(bars[0]);
        if (!(earliest <= start)) return NaN;
        first = atOrBefore(bars, start - day) + 1;
      }
      let volume = 0, amount = 0;
      for (let i = first; i < bars.length; i++) {
        const bar = bars[i];
        amount += (bar.high + bar.low + bar.close) / 3 * bar.volume;
        volume += bar.volume;
      }
      return ratio(amount, volume);
    });
    if (!Number.isFinite(value)) return NaN;
    if (mode === 'price') return value;
    return mode === 'above' ? Number(current.close > value) : change(current.close, value);
  }

  private annual(field: Extreme) {
    return this.memo('annual' + field, () => {
      const end = date(this.daily.at(-1));
      if (!(end - date(this.daily[0]) >= 364 * day)) return NaN;
      const first = atOrBefore(this.daily, end - 365 * day) + 1;
      let result = this.daily[first][field];
      for (let i = first + 1; i < this.daily.length; i++) {
        if (!Number.isFinite(date(this.daily[i]))) return NaN;
        result = field === 'low' ? Math.min(result, this.daily[i][field]) : Math.max(result, this.daily[i][field]);
      }
      return result;
    });
  }

  extreme(field: Extreme, mode: 'value' | 'distance' | 'today' | 'week') {
    const value = this.annual(field);
    if (!Number.isFinite(value) || mode === 'value') return value;
    const bar = this.series(mode === 'week' ? 'W' : 'D').at(-1);
    if (!bar) return NaN;
    return mode === 'distance' ? change(bar.close, value) : Number(bar[field] === value);
  }

  priceVs(method: 'sma' | 'ema', period: number, weekly: boolean) {
    const bars = weekly ? this.weekly(false) : this.daily;
    if (bars.length < period) return NaN;
    let average = sma(bars, period);
    if (method === 'ema') {
      const step = createTaStep('ta.ema', period);
      for (const bar of bars) average = step(bar.close, true) ?? NaN;
    }
    return change(bars.at(-1)!.close, average);
  }

  ordered(periods: readonly number[]) {
    if (this.daily.length < Math.max(...periods)) return NaN;
    const values = periods.map(n => sma(this.daily, n));
    return Number(values.every((v, i) => !i || values[i - 1] > v));
  }

  aboveHistorical(recent: number, prior: number) {
    if (this.daily.length < 200 + 21 * prior) return NaN;
    return Number(sma(this.daily, 200, recent * 21) > sma(this.daily, 200, prior * 21));
  }

  slope(period: number, adr: boolean) {
    const current = sma(this.daily, period), prev = sma(this.daily, period, 1);
    return adr ? ratio(current - prev, this.adr(20, false)) : change(current, prev);
  }

  volume(n: number, weekly: boolean, method: 'average' | 'relative' | 'vs' | 'runRate' | 'amount') {
    const bars = this.series(weekly ? 'W' : 'D');
    const avg = mean(bars, n, b => method === 'amount' ? b.close * b.volume : b.volume, 1);
    if (method === 'average' || method === 'amount') return avg;
    const rv = ratio(bars.at(-1)?.volume ?? NaN, avg);
    if (method === 'relative') return rv;
    return method === 'vs' ? 100 * (rv - 1) : 100 * rv;
  }

  volumeRecord(n: number) {
    if (this.daily.length <= n) return NaN;
    const current = this.daily.at(-1)!.volume;
    return Number(this.daily.slice(-n - 1, -1).every(bar => current > bar.volume));
  }

  upDown(n: number) {
    if (this.daily.length <= n) return NaN;
    let up = 0, down = 0;
    for (let i = this.daily.length - n; i < this.daily.length; i++) {
      const bar = this.daily[i], previous = this.daily[i - 1].close;
      if (bar.close > previous) up += bar.volume;
      if (bar.close < previous) down += bar.volume;
    }
    return ratio(up, down);
  }

  adr(n: number, pct: boolean, offset = 0) {
    return mean(this.daily, n, b => pct ? 100 * ratio(range(b), b.low) : range(b), offset);
  }

  atr(n: number, pct: boolean, offset = 0) {
    const result = this.memo('atr' + n, () => {
      const step = createTaStep('ta.atr', n);
      let latest = NaN, previous = NaN;
      for (let i = 0; i < this.daily.length; i++) {
        const bar = this.daily[i], prior = this.daily[i - 1]?.close;
        const tr = i === 0 ? range(bar) : Math.max(range(bar), Math.abs(bar.high - prior), Math.abs(bar.low - prior));
        previous = latest;
        latest = step(tr, true) ?? NaN;
      }
      return [latest, previous];
    })[offset];
    return pct ? 100 * ratio(result, this.daily.at(-1 - offset)?.close ?? NaN) : result;
  }

  distance(method: 'atr' | 'adr', base: 'low' | 'open' | 'sma50') {
    const bar = this.daily.at(-1);
    if (!bar) return NaN;
    const reference = base === 'sma50' ? sma(this.daily, 50) : bar[base];
    const scale = method === 'adr' ? this.adr(20, false) : this.atr(14, false);
    return (base === 'sma50' ? 1 : 100) * ratio(bar.close - reference, scale);
  }

  previousRange(method: 'atr' | 'adr', pct: boolean) {
    const bar = this.daily.at(-2);
    const scale = method === 'adr' ? this.adr(20, false, 1) : this.atr(14, false, 1);
    if (!bar || !Number.isFinite(scale)) return NaN;
    return pct ? 100 * ratio(range(bar), scale) : Number(range(bar) < scale);
  }

  bollinger(direction: 1 | -1) {
    if (this.daily.length < 20) return NaN;
    const center = sma(this.daily, 20);
    const std = Math.sqrt(mean(this.daily, 20, b => (b.close - center) ** 2));
    return change(this.daily.at(-1)!.close, center + direction * 2 * std);
  }

  compareYesterday(left: 'close' | 'high' | 'low', above: boolean, right: 'close' | 'high' | 'low') {
    const current = this.daily.at(-1), previous = this.daily.at(-2);
    if (!current || !previous) return NaN;
    return Number(above ? current[left] > previous[right] : current[left] < previous[right]);
  }

  openingAt(extreme: 'low' | 'high') {
    const current = this.daily.at(-1);
    return current ? Number(Math.abs(current.open - current[extreme]) <= 1e-6) : NaN;
  }

  pattern(weekly: boolean, kind: 'inside' | 'doubleInside' | 'outside' | 'outsideBullish' | 'outsideBearish') {
    const bars = this.series(weekly ? 'W' : 'D');
    const current = bars.at(-1), prev = bars.at(-2), before = bars.at(-3);
    if (!current || !prev) return NaN;
    const inside = (a: Bar, b: Bar) => a.high < b.high && a.low > b.low;
    switch (kind) {
      case 'inside': return Number(inside(current, prev));
      case 'doubleInside': return before ? Number(inside(current, prev) && inside(prev, before)) : NaN;
      case 'outside': return Number(current.high > prev.high && current.low < prev.low);
      case 'outsideBullish': return Number(current.low < prev.low && current.close > prev.high);
      case 'outsideBearish': return Number(current.high > prev.high && current.close < prev.low);
    }
  }

  rmv(n: number) {
    if (this.daily.length < n + 2) return NaN;
    let high = -Infinity, low = Infinity, value = NaN;
    for (let i = this.daily.length - n; i < this.daily.length; i++) {
      const a = this.daily[i - 2], b = this.daily[i - 1], c = this.daily[i];
      value = ratio(Math.max(a.high, b.high, c.high) - Math.min(a.low, b.low, c.low), c.close);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    return high === low ? 0 : Math.round(100 * (value - low) / (high - low));
  }

  relative() {
    const working = this.current();
    if (working.rs) return working.rs;
    const spy = this.spy();
    const pairs: Pair[] = [];
    if (!spy) return working.rs = pairs;
    // O beta semanal requer pelo menos 53 fechamentos de semana.
    for (let i = Math.max(0, this.daily.length - 380); i < this.daily.length; i++) {
      const bar = this.daily[i], j = spy.index.get(date(bar));
      if (j === undefined || !(bar.close > 0) || !(spy.bars[j].close > 0)) {
        pairs.length = 0;
        continue;
      }
      if (i && date(spy.bars[j - 1]) !== date(this.daily[i - 1])) pairs.length = 0;
      const benchmark = spy.bars[j].close;
      pairs.push({ value: bar.close / benchmark, close: bar.close, benchmark });
    }
    return working.rs = pairs;
  }

  beta() {
    const pairs = this.relative();
    if (pairs.length < 127) return NaN;
    const first = Math.max(0, pairs.length - 253);
    let meanX = 0, meanY = 0, covariance = 0, variance = 0;
    for (let i = first + 1; i < pairs.length; i++) {
      const x = change(pairs[i].benchmark, pairs[i - 1].benchmark);
      const y = change(pairs[i].close, pairs[i - 1].close);
      const deltaX = x - meanX;
      meanX += deltaX / (i - first);
      meanY += (y - meanY) / (i - first);
      covariance += deltaX * (y - meanY);
      variance += deltaX * (x - meanX);
    }
    return ratio(covariance, variance);
  }

  rsExtreme(n: number, kind: 'high' | 'low' | 'before') {
    const pairs = this.relative();
    if (pairs.length < n) return NaN;
    const current = pairs.at(-1)!;
    let before = false;
    for (let i = pairs.length - n; i < pairs.length - 1; i++) {
      if (kind === 'low' ? pairs[i].value <= current.value : pairs[i].value >= current.value) return 0;
      if (pairs[i].close >= current.close) before = true;
    }
    return Number(kind !== 'before' || before);
  }

  nearRsHigh(pct: number) {
    const pairs = this.relative();
    if (pairs.length < 252) return NaN;
    let high = -Infinity;
    for (let i = pairs.length - 252; i < pairs.length; i++) high = Math.max(high, pairs[i].value);
    return Number(pairs.at(-1)!.value >= high * (1 - pct / 100));
  }
}
