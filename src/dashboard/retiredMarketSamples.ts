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
  const book = data.noteBook;
  const entries = book && Object.fromEntries(Object.entries(book.entries).filter(([id, note]) =>
    !retiredNotes.has(sampleSignature([id, note.title, note.text].join('\0'))) ||
    Object.keys(note).some(key => key !== 'title' && key !== 'text' && key !== 'favorite')));
  const noteBook = book && entries ? { ...book, entries } : undefined;
  return { ...data, hasEmptyMarketDefaults: true, lists,
    ...(noteBook && { noteBook: { ...noteBook, ...(noteBook.order && { order: noteItemOrder(noteBook) }) } }),
    ...(clearSelection && { symbol: undefined }) };
}
