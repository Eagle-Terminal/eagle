import type { MarketData } from './marketData.ts';
import { noteItemOrder } from './marketNotes.ts';

// Signatures identify retired presets without bundling their tickers or note contents.
function sampleSignature(value: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  return value.length + ':' + (hash >>> 0).toString(16);
}

export function matchesRetiredSymbols(symbols: string[], kind: 'favorites' | 'screener') {
  return sampleSignature(symbols.join(',')) === (kind === 'favorites' ? '9:666ce4c2' : '29:b9fd79eb');
}

const retiredSymbols = new Set(['4:237b8ade', '4:e7c63fdd']);
const retiredNotes = new Set(['82:12d6ba79', '69:eb1d51f1']);

export function removeRetiredSamples(data: MarketData, universeListId: string): MarketData {
  const clean = (symbols: string[]) => symbols.filter(symbol => !retiredSymbols.has(sampleSignature(symbol)));
  const lists = data.lists.map(list => {
    if (list.id !== universeListId) return list;
    const history = list.history && Object.fromEntries(Object.entries(list.history).map(([day, symbols]) => [day, clean(symbols)]));
    return { ...list, symbols: clean(list.symbols), ...(history && { history }) };
  });
  const selected = data.symbol;
  const clearSelection = selected && retiredSymbols.has(sampleSignature(selected)) && !lists.some(list => list.symbols.includes(selected));
  return { ...data, hasEmptyMarketDefaults: true, lists, ...(clearSelection && { symbol: undefined }) };
}

// The browser used to save preview feeds alongside workspace preferences.
// Match their signatures so actual workspace entries and other data are preserved.
const retiredSnapshots = new Set([
  '124:7fad8122', '105:6cce5915', '113:e4cd45e8', '120:4b1171d4', '106:6ec9d8d9', '132:7a3f5cfe',
  '626:7f182d6a', '626:d5f0dff1', '626:a85cac02', '626:910db422', '626:30e6eb61', '626:e0c211cd',
  '202:a1b6349', '236:d0010c08', '236:40ce844a', '236:7e865bea', '237:afe4f539', '236:1d39fa91',
  '190:218fc97a', '223:516f0ce4', '223:c462898b', '223:608a658f', '223:96b71648', '223:dde36b87',
  '704:ecf7d0c', '719:d5c9932b', '717:afd57c5c', '720:16418045', '717:85685ef2', '719:29907976',
  '281:de853f2d', '280:68561615', '282:7ef39b5b', '282:ab113c6d', '283:4441e464', '281:4aa7b79',
]);

function isRetiredSnapshot(symbol: string, field: string, entry: unknown) {
  const canonical = JSON.stringify([symbol, field, entry], (_, value) => {
    if (typeof value === 'number') return Number(value.toPrecision(14));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  return retiredSnapshots.has(sampleSignature(canonical));
}

function removeRetiredNotes(data: MarketData): MarketData {
  const book = data.noteBook;
  const entries = book && Object.fromEntries(Object.entries(book.entries).filter(([id, note]) =>
    !retiredNotes.has(sampleSignature([id, note.title, note.text].join('\0'))) ||
    Object.keys(note).some(key => key !== 'title' && key !== 'text' && key !== 'favorite')));
  if (!book || !entries || Object.keys(entries).length === Object.keys(book.entries).length) return data;
  const noteBook = { ...book, entries };
  return { ...data, noteBook: { ...noteBook, ...(book.order && { order: noteItemOrder(noteBook) }) } };
}

export function removeRetiredMarketSnapshots(data: MarketData): MarketData {
  data = removeRetiredNotes(data);
  const symbols = new Set<string>();
  for (const [symbol, company] of Object.entries(data.companies ?? {})) {
    if (isRetiredSnapshot(symbol, 'companies', company.history)) symbols.add(symbol);
  }
  for (const [symbol, results] of Object.entries(data.financialResults ?? {})) {
    for (const period of ['quarter', 'annual'] as const) {
      const rows = results[period]?.slice(0, 3).map(({ period: _period, ...row }) => row);
      if (rows?.length === 3 && isRetiredSnapshot(symbol, period, rows)) symbols.add(symbol);
    }
  }
  for (const field of ['fundamentals', 'priceHistory', 'watchMetrics'] as const) {
    for (const [symbol, entry] of Object.entries(data[field] ?? {})) {
      if (isRetiredSnapshot(symbol, field, entry)) symbols.add(symbol);
    }
  }
  if (!symbols.size) return data;

  const keep = (tickers: string[]) => tickers.filter(ticker => !symbols.has(ticker));
  const cleanEntries = <T>(entries: Record<string, T> | undefined) =>
    entries && Object.fromEntries(Object.entries(entries).filter(([ticker]) => !symbols.has(ticker)));
  const linkSymbols = data.linkSymbols && Object.fromEntries(Object.entries(data.linkSymbols).filter(([, ticker]) => !symbols.has(ticker)));
  return { ...data, companies: cleanEntries(data.companies), fundamentals: cleanEntries(data.fundamentals),
    financialResults: cleanEntries(data.financialResults), priceHistory: cleanEntries(data.priceHistory),
    priceBars: cleanEntries(data.priceBars), watchMetrics: cleanEntries(data.watchMetrics),
    symbol: data.symbol && symbols.has(data.symbol) ? undefined : data.symbol,
    linkSymbols, flags: cleanEntries(data.flags),
    comparisonSymbols: data.comparisonSymbols && keep(data.comparisonSymbols),
    pinnedWatchSymbols: data.pinnedWatchSymbols && keep(data.pinnedWatchSymbols),
    lists: data.lists.map(list => ({ ...list, symbols: keep(list.symbols),
      ...(list.history && { history: Object.fromEntries(Object.entries(list.history).map(([date, tickers]) => [date, keep(tickers)])) }),
      ...(list.columns && { columns: list.columns.map(column => column.booleanValues
        ? { ...column, booleanValues: cleanEntries(column.booleanValues) } : column) }),
    })),
  };
}
