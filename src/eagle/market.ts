import { periodKey, type Feed } from '../builder/pineMarket.ts';
import { atr } from '../chart/calc/atr.ts';
import { rsi } from '../chart/calc/indicators.ts';
import { ema } from '../chart/calc/ma.ts';
import { simpleWindow } from '../metrics/historyDepth.ts';
import { watchMetricId } from '../metrics/formulaKey.ts';
import { completeBars, maxWeeks, weekFriday, type Member } from '../builder/program/universe.ts';
import { latestStage } from '../stage/stage.ts';
import { marketFields, type BasicFieldId, type MarketField } from './fields.ts';
import { extraMetrics } from './metricFields.ts';
import { MarketMetrics, spyLookup, type WorkingSeries } from './marketMetrics.ts';
import { cutoff, type Context, type Snapshots } from './extension.ts';
import { extensionReaders } from './extensions.ts';
import { maxMarketSymbols, validateSnapshots } from './snapshots.ts';
import { change as changePercent, delta } from '../metrics/inputs.ts';

export { marketFields };

export type MarketData = Feed & { universe?: readonly Member[]; feeds?: readonly Feed[]; snapshots?: Snapshots };
type Filter = number | string | { gt?: number; gte?: number; lt?: number; lte?: number; eq?: number | string; contains?: string };
export type Query = {
  fields: readonly string[];
  universe?: readonly string[];
  filters?: Record<string, Filter>;
  sort?: string;
  order?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
};

type Source = Member | Feed;
type Value = number | string | null;
type Row = Record<string, Value>;
type Column = (index: number) => Value;
const cleanValue = (value: Value) => typeof value === 'number' && !Number.isFinite(value) ? null : value;

// These calculations only read OHLCV. Native chart bars and SDK bars have
// different clocks but can share these readers without copying their history.
type QuoteBar = Pick<Feed['bars'][number], 'open' | 'high' | 'low' | 'close' | 'volume'>;
type QuoteSource = Member | { bars: readonly QuoteBar[] };
const observations = (source: QuoteSource) => 'weeks' in source ? source.weeks : source.bars;
const lastBar = (source: QuoteSource) => observations(source).at(-1);
const candles = <T extends QuoteBar>(source: Member | { bars: readonly T[] }) =>
  'bars' in source ? source.bars : completeBars(source.weeks) ? source.weeks : [];

function change(source: QuoteSource, percent: boolean) {
  const series = observations(source);
  const current = series.at(-1)?.close, previous = series.at(-2)?.close;
  return (percent ? changePercent : delta)(current, previous) ?? null;
}

function averageVolume(source: QuoteSource) {
  const bars=candles(source);
  if (bars.length < 21) return null;
  let sum = 0;
  for (let i = bars.length - 21; i < bars.length - 1; i++) sum += bars[i].volume;
  return sum / 20;
}

// Only the latest window is requested. Sum it in the same chronological
// order on native, supplemental and batched reads without allocating a series.
export function lastSimpleAverage(bars: readonly Pick<QuoteBar, 'close'>[], period: number) {
  if (bars.length < period) return null;
  let sum = 0;
  for (let i = bars.length - period; i < bars.length; i++) sum += bars[i].close;
  return Number.isFinite(sum) ? sum / period : null;
}

function technical(method: 'sma' | 'ema' | 'rsi', period: number) {
  return (source: QuoteSource) => {
    const bars = observations(source);
    if (method === 'sma') return lastSimpleAverage(bars, period);
    if (bars.length < period) return null;
    // Market columns follow the native chart and Screener. Pine has its
    // own streaming semantics, including how it treats a flat RSI.
    const closes = bars.map(bar => bar.close);
    const calculate = method === 'ema' ? ema : rsi;
    const value = calculate(closes, period).at(-1);
    return value !== undefined && Number.isFinite(value) ? value : null;
  };
}

function atr14(source: Source) {
  return atr(candles(source), 14).at(-1) ?? null;
}

function stageAnalysis(source: Source) {
  if ('weeks' in source) return latestStage(source.weeks.map(week => week.close));
  const key = periodKey(source.period);
  if (key === 'W') return latestStage(source.bars.slice(-maxWeeks).map(bar => bar.close));
  if (key !== 'D') return null;
  const last = utcDay(source.bars.at(-1)?.openTime);
  if (last === null) return null;
  // Mesma sexta e mesmo corte do painel semanal. Só precisamos dos fechamentos,
  // sem formatar datas ou reconstruir candles OHLCV para todo o universo.
  const closes: number[] = [];
  let previous = Infinity;
  for (let i = source.bars.length - 1; i >= 0; i--) {
    const day = utcDay(source.bars[i].openTime);
    if (day === null) return null;
    if (closes.length >= maxWeeks) continue;
    const friday = weekFriday(day);
    if (friday > last || friday === previous) continue;
    closes.push(source.bars[i].close);
    previous = friday;
  }
  return latestStage(closes.reverse());
}

function utcDay(time?: number) {
  if (time == null || !Number.isSafeInteger(time) || Math.abs(time) > 8640000000000000) return null;
  return Math.floor(time / 86400000);
}

export const quoteReaders = {
  price: s => observations(s).at(-1)?.close ?? null,
  previousClose: s => observations(s).at(-2)?.close ?? null,
  open: s => lastBar(s)?.open ?? null,
  high: s => lastBar(s)?.high ?? null,
  low: s => lastBar(s)?.low ?? null,
  change: s => change(s, false),
  changePct: s => change(s, true),
  volume: s => lastBar(s)?.volume ?? null,
  avgVolume20: averageVolume,
  relativeVolume20: s => {
    const avg = averageVolume(s), volume = lastBar(s)?.volume;
    return avg != null && avg > 0 && volume != null ? volume / avg : null;
  },
  rsi14: technical('rsi', 14),
  sma20: technical('sma', 20),
  sma50: technical('sma', 50),
  sma200: technical('sma', 200),
  ema20: technical('ema', 20),
} satisfies Record<string, (source: QuoteSource) => number | null>;

type Reader = (source: Source, metrics: MarketMetrics) => Value;
const basic: Record<BasicFieldId, Reader> = {
  ...quoteReaders,
  symbol: s => s.symbol,
  sector: s => 'sector' in s ? s.sector : null,
  high52w: (_, m) => m.extreme('high', 'value'),
  low52w: (_, m) => m.extreme('low', 'value'),
  atr14: (s, m) => m.period === 'D' ? m.atr(14, false) : atr14(s),
  stageAnalysis,
};

const readers = new Map<string, Reader>(Object.entries(basic));
for (const metric of extraMetrics) readers.set(metric.id, (_, m) => metric.read(m));
const byId = new Map<string, MarketField>();
for (const field of marketFields) {
  byId.set(field.id, field);
  if (field.canonicalId) byId.set(field.canonicalId,field);
  for (const alias of field.aliases ?? []) byId.set(alias, field);
}
const maxRows = 500;
const maxExplicitSymbols = 500;
const collator = new Intl.Collator('pt-BR');

function checkSymbol(symbol: string) {
  if (typeof symbol !== 'string' || symbol.length > 60 || !symbol.trim()) throw Error('Use um símbolo de até 60 caracteres.');
  return symbol;
}

function record(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function predicate(field: MarketField, filter: Filter) {
  const rules: [string, unknown][] = record(filter) ? Object.entries(filter) : [['eq', filter]];
  if (!rules.length) throw Error('Filtro vazio para ' + field.id + '.');
  const checks = rules.map(([op, target]) => {
    if (op==='contains' && field.type==='string' && typeof target==='string' && target.length>0 && target.length<=256) {
      const needle=target.toLowerCase();
      return (value:string|number)=>typeof value==='string' && value.toLowerCase().includes(needle);
    }
    if (!['gt', 'gte', 'lt', 'lte', 'eq'].includes(op)) throw Error('Operador de filtro inválido para ' + field.id + '.');
    if (typeof target === 'string' && field.type === 'string' && op === 'eq' && target.length <= 256) {
      return (value: string | number) => value === target;
    }
    if (typeof target !== 'number' || field.type !== 'number' || !Number.isFinite(target)) {
      throw Error('Valor de filtro inválido para ' + field.id + '.');
    }
    return (value: string | number) => {
      if (typeof value !== 'number') return false;
      switch (op) {
        case 'gt': return value > target;
        case 'gte': return value >= target;
        case 'lt': return value < target;
        case 'lte': return value <= target;
        default: return value === target;
      }
    };
  });
  return (value: Value) => value !== null && checks.every(check => check(value));
}

function compare(a: Value, b: Value, descending: boolean) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const delta = typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b));
  return descending ? -delta : delta;
}

// CHANGE means an absolute move in the Registry, ADR denotes a security
// type. Their watchlist meanings use PCT_D and adrPct20d in the SDK.
const aliases = new Map(Object.entries({
  PREVIOUS_CLOSE: 'previousClose', PCT_D: 'changePct', PCT_WTD: 'changePctWtd',
  MA20: 'sma20', MA50: 'sma50', MA200: 'sma200', RSI: 'rsi14', ATR: 'atr14',
}));
export function marketFieldName(name: string) {
  const key = name.trim().toUpperCase();
  return aliases.get(key) ?? watchMetricId(key) ?? name;
}

function fieldResolver(resolveField?: (field: string) => string) {
  return (name: string) => {
    if (typeof name !== 'string' || name.length > 256 || !name.trim()) throw Error('Use um nome de campo de até 256 caracteres.');
    // The period is bounded by the daily history window. Only create a
    // descriptor for a requested period, never hundreds of Registry fields.
    const period = simpleWindow(name);
    if (period) {
      const id = 'sma' + period;
      return byId.get(id) ?? { id, name: 'SMA ' + period, type: 'number' as const,
        category: 'Indicadores', description: 'Média simples dos últimos ' + period + ' fechamentos.' };
    }
    const id = marketFieldName(name);
    const field = byId.get(resolveField ? resolveField(id) : id);
    if (!field) throw Error('Campo desconhecido ou indisponível no Eagle: ' + name + '.');
    return field;
  };
}

export function createMarket(data: MarketData, resolveField?: (field: string) => string) {
  const resolve = fieldResolver(resolveField);
  const sources: Source[] = [];
  const bySymbol = new Map<string, number>();
  function add(source: Source) {
    // Keep an explicitly listed symbol even when prices are missing. Its values stay null.
    if (!source.symbol.trim()) return;
    // Only the market projection needs a confirmed head. Keep the original
    // bars for history/security and prevent a stale benchmark feeding peers.
    if (source.incomplete) source = 'weeks' in source ? { ...source, weeks: [] } : { ...source, bars: [] };
    const index = bySymbol.get(source.symbol);
    if (index !== undefined) {
      // No universo semanal prevalece a última definição. Nos feeds prevalece o gráfico.
      if (data.universe !== undefined) sources[index] = source;
      return;
    }
    if (sources.length >= maxMarketSymbols) throw Error('Limite de 5.000 ativos por universo.');
    bySymbol.set(source.symbol, sources.length);
    sources.push(source);
  }
  if (data.universe !== undefined) {
    for (const member of data.universe) add(member);
  } else {
    add(data);
    const period = periodKey(data.period);
    for (const feed of data.feeds ?? []) if (periodKey(feed.period) === period) add(feed);
  }
  const spy = spyLookup(sources);
  const snapshots = data.snapshots === undefined ? undefined : validateSnapshots(data.snapshots);
  const groups = new Map<string, string[]>();
  const days = sources.map(source => {
    const date = cutoff(source);
    if (date) {
      if (!groups.has(date)) groups.set(date, []);
      groups.get(date)!.push(source.symbol);
    }
    return date;
  });

  const columns = new Map<string, Column>();
  const dependencies = new Map<string, Column>();
  const contexts: Context[] = [];
  const metrics: MarketMetrics[] = [];
  const working: WorkingSeries = {};
  const metricsAt = (i: number) => metrics[i] ??= new MarketMetrics(sources[i], spy, working);

  // As comparações usam apenas pares com a mesma data de corte. A fotografia
  // de outro dia não pode fornecer dividendos, sessões ou ratings a este corte.
  function snapshotAt(i: number) {
    const snapshot = snapshots?.[sources[i].symbol];
    return snapshot && days[i] === snapshot.asOf ? snapshot : undefined;
  }

  function context(i: number): Context {
    if (contexts[i]) return contexts[i];
    const source = sources[i], symbol = source.symbol, date = days[i];
    const matched = snapshotAt(i);
    const facts = matched?.values;
    function peerIndex(other: string) {
      const index = bySymbol.get(other);
      return date && index !== undefined && days[index] === date ? index : undefined;
    }
    function peer(other: string) {
      const index = peerIndex(other);
      return index === undefined ? undefined : context(index);
    }
    const ctx: Context = {
      symbol, source, metrics: metricsAt(i), asOf: matched?.asOf ?? null,
      symbols: date ? groups.get(date)! : [], peer,
      series(key) {
        const values = facts?.[key];
        return Array.isArray(values) ? values : [];
      },
      num(key, index, other = symbol) {
        if (other !== symbol) return peer(other)?.num(key, index) ?? null;
        const n = index === undefined ? facts?.[key] : ctx.series(key)[index];
        return typeof n === 'number' ? n : null;
      },
      text(key) {
        const text = facts?.[key];
        return typeof text === 'string' ? text : null;
      },
      get(id, other = symbol) {
        const index = other === symbol ? i : peerIndex(other);
        if (index === undefined) return null;
        // IDs internos do catálogo, sem guardar nomes arbitrários do usuário.
        let read = dependencies.get(id);
        if (!read) dependencies.set(id, read = column(resolve(id)));
        return read(index);
      },
    };
    return contexts[i] = ctx;
  }

  function reader(id: string): Column {
    const extension = extensionReaders.get(id);
    if (extension) return i => extension(context(i));
    if (id === 'sector') return i => {
      const sector = snapshotAt(i)?.values.sector;
      return typeof sector === 'string' ? sector : basic.sector(sources[i], metricsAt(i));
    };
    const read = readers.get(id);
    if (read) return i => read(sources[i], metricsAt(i));
    const period = simpleWindow(id);
    if (period) return i => lastSimpleAverage(observations(sources[i]), period);
    throw Error('Campo sem leitor no Eagle: ' + id + '.');
  }

  // Cada campo consultado compartilha seus valores escalares entre get, filtros,
  // ordenação e páginas. Um filtro de preço não cria contextos de fundamentos.
  function column(field: MarketField): Column {
    const cached = columns.get(field.id);
    if (cached) return cached;
    const values: Value[] = [];
    const read = reader(field.id);
    const value: Column = i => {
      if (i < 0) return null;
      const previous = values[i];
      if (previous !== undefined) return previous;
      return values[i] = cleanValue(read(i));
    };
    columns.set(field.id, value);
    return value;
  }

  const { select, page } = marketTable(sources.length, resolve, column, bySymbol);

  function get(symbol: string, fields: string): Value;
  function get(symbol: string, fields: readonly string[]): Row;
  function get(symbol: string, fields: string | readonly string[]): Value | Row;
  function get(symbol: string, fields: string | readonly string[]) {
    const index = !data.symbol && symbol === '' ? -1 : bySymbol.get(checkSymbol(symbol)) ?? -1;
    return typeof fields === 'string' ? column(resolve(fields))(index) : select(fields)(index);
  }

  const universe = () => [...bySymbol.keys()];
  const query = (options: Query) => page(options, maxRows).rows;
  const scan = (options: Query) => page(options, 100);
  const queryList = (options: Query, members: readonly string[]) => page(options, maxRows, members).rows;
  const scanList = (options: Query, members: readonly string[]) => page(options, 100, members);
  return { get, universe, query, scan, queryList, scanList };
}

// Batch rows are already restricted to the requested universe. Do not apply a
// second member selection supplied by the script or expose unrequested columns.
export function marketRowScanner(rows: readonly Row[], resolveField: (id: string) => string) {
  if (rows.length > maxMarketSymbols) throw Error('Limite de 5.000 ativos por universo.');
  const columns = new Map<string, Column>();
  const column = ({ id }: MarketField) => {
    let read = columns.get(id);
    if (!read) {
      read = i => cleanValue(rows[i][id] ?? null);
      columns.set(id, read);
    }
    return read;
  };
  const table = marketTable(rows.length, fieldResolver(resolveField), column);
  return (query: Omit<Query, 'universe'>) => table.page(query, 100);
}

function marketTable(size: number, resolve: (name: string) => MarketField, column: (field: MarketField) => Column,
  bySymbol?: ReadonlyMap<string, number>) {
  const indices = Array.from({ length: size }, (_, i) => i);
  function select(fields: readonly string[]) {
    if (!Array.isArray(fields) || !fields.length || fields.length > 64) throw Error('Informe de 1 a 64 campos em fields.');
    const selected = Array.from(fields, name => [name, column(resolve(name))] as const);
    return (i: number): Row => Object.fromEntries(selected.map(([name, read]) => [name, read(i)]));
  }

  // Retenha só a última ordenação. Páginas consecutivas reaproveitam os índices
  // somente se todos os membros e sua ordem de entrada continuarem idênticos.
  let lastSort: { read: Column; order: string; input: number[]; sorted: number[] } | undefined;
  function sortIndices(input: number[], read: Column, order: string) {
    const last = lastSort;
    if (last && last.read === read && last.order === order && (last.input === input ||
        (last.input.length === input.length && input.every((value, i) => value === last.input[i])))) {
      return last.sorted;
    }
    const sorted = input.slice().sort((a, b) => compare(read(a), read(b), order === 'desc'));
    lastSort = { read, order, input, sorted };
    return sorted;
  }

  function page(options: Query, defaultLimit: number, watchlist?: readonly string[]) {
    if (!record(options) || Object.keys(options).some(k => !['fields', 'universe', 'filters', 'sort', 'order', 'limit', 'offset'].includes(k))) {
      throw Error('Opções de consulta inválidas. Use fields, universe, filters, sort, order, limit e offset.');
    }
    const { fields, universe: requested, filters = {}, sort, order = 'asc', limit = defaultLimit, offset = 0 } = options;
    const project = select(fields);
    if (!Number.isInteger(limit) || limit < 1 || limit > maxRows) throw Error('Use limit inteiro de 1 a 500.');
    if (!Number.isInteger(offset) || offset < 0 || offset > maxMarketSymbols) throw Error('Use offset inteiro de 0 a 5.000.');
    if (order !== 'asc' && order !== 'desc') throw Error('Use asc ou desc em order.');
    if (requested !== undefined && (!Array.isArray(requested) || requested.length > maxExplicitSymbols)) {
      throw Error('Use uma lista de até 500 símbolos em universe.');
    }
    if (!record(filters) || Object.keys(filters).length > 32) throw Error('Use um objeto com até 32 filtros em filters.');
    const sortValue = sort === undefined ? undefined : column(resolve(sort));
    const tests = Object.entries(filters).map(([name, filter]) => {
      const field = resolve(name);
      const read = column(field);
      const matches = predicate(field, filter);
      return (i: number) => matches(read(i));
    });
    let matched = indices;
    const subset = requested ?? watchlist;
    if (subset) {
      if (!bySymbol) throw Error('O universo já foi selecionado para esta consulta.');
      const allowed = requested && watchlist ? new Set(watchlist) : undefined;
      const seen = new Set<number>();
      for (const symbol of subset) {
        const i = bySymbol.get(checkSymbol(symbol));
        if (i !== undefined && (!allowed || allowed.has(symbol))) seen.add(i);
      }
      matched = [...seen];
    }
    if (tests.length) matched = matched.filter(i => tests.every(test => test(i)));
    const total = matched.length;
    if (sortValue && offset < total) matched = sortIndices(matched, sortValue, order);
    const rows = matched.slice(offset, offset + limit).map(project);
    return { total, rows, offset };
  }

  return { select, page };
}
