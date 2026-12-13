import { calendarUTC, validCalendarDate } from './calendarDates.ts';
import { WATCH_FLAG_IDS } from './marketData.ts';
import { priceBarDate } from './marketHistory.ts';
import type { MarketHistory } from './marketHistory.ts';
import { validNoteBook } from './marketNotes.ts';
import type { MarketNote, NoteFolder } from './marketNotes.ts';

export type JournalPoint = { date: string; value: number; candle?: { open: number; high: number; low: number } };
export type JournalSnapshot = { ticker: string; capturedOn: string; prices: JournalPoint[] };
export type NotebookEntry = MarketNote & { tags?: string[]; template?: true; trashed?: true; snapshot?: JournalSnapshot };
export type JournalNotebook = { entries: Record<string, NotebookEntry>; folders: NoteFolder[] };
export type ModelExample = { id: string; title: string; notes: string; tags: string[]; snapshot?: JournalSnapshot };
export type ModelBook = { id: string; title: string; description: string; examples: ModelExample[] };
export const emptyNotebook: JournalNotebook = { entries: {}, folders: [] };
export const emptyModelBooks: ModelBook[] = [];
export const validJournalSymbol = (value: string) => typeof value === 'string' && /^[A-Z0-9.-]{1,12}$/.test(value);
export const journalTags = (input: string) => [...new Set(input.split(',').map(tag => tag.trim()).filter(Boolean))]
  .slice(0, 12).map(tag => tag.slice(0, 40));
export const validJournalTags = (tags: string[]) => Array.isArray(tags) && tags.length <= 12 &&
  tags.every(tag => typeof tag === 'string' && tag.length > 0 && tag.length <= 40);

export function journalPrices(history: MarketHistory | undefined, symbol: string): JournalPoint[] {
  const points = new Map<string, JournalPoint>();
  for (const [date, value] of Object.entries(history?.priceHistory?.[symbol] ?? {})) {
    if (validCalendarDate(date) && Number.isFinite(value) && value > 0) points.set(date, { date, value });
  }
  for (const bar of history?.priceBars?.[symbol]?.daily ?? []) {
    const { open, high, low, close: value } = bar;
    const date = priceBarDate(bar);
    if (!validCalendarDate(date) || !Number.isFinite(value) || value <= 0) continue;
    const candle = open === undefined || high === undefined || low === undefined ? undefined : { open, high, low };
    if (candle && validJournalCandle(candle, value)) points.set(date, { date, value, candle });
    else if (!points.has(date)) points.set(date, { date, value });
  }
  return [...points.values()].sort((left, right) => left.date.localeCompare(right.date));
}

function validJournalCandle(candle: NonNullable<JournalPoint['candle']>, close: number) {
  return !!candle && [candle.open, candle.high, candle.low].every(value => Number.isFinite(value) && value > 0) &&
    candle.high >= Math.max(candle.open, close) && candle.low <= Math.min(candle.open, close);
}

export function validJournalSnapshot(snapshot: JournalSnapshot) {
  return !!snapshot && validJournalSymbol(snapshot.ticker) && validCalendarDate(snapshot.capturedOn) &&
    (!('demo' in snapshot) || snapshot.demo === true) &&
    Array.isArray(snapshot.prices) && snapshot.prices.length > 0 && snapshot.prices.length <= 200 &&
    snapshot.prices.every((point, index) => point && validCalendarDate(point.date) &&
      Number.isFinite(point.value) && point.value > 0 && (point.candle === undefined || validJournalCandle(point.candle, point.value)) &&
      (index === 0 || point.date > snapshot.prices[index - 1].date));
}

export function validJournalNotebook(value: JournalNotebook) {
  return validNoteBook(value, validCalendarDate, flag => WATCH_FLAG_IDS.includes(flag)) &&
    Object.values(value.entries).every(entry =>
      (entry.tags === undefined || validJournalTags(entry.tags)) &&
      (entry.template === undefined || entry.template === true) &&
      (entry.trashed === undefined || entry.trashed === true) &&
      (entry.snapshot === undefined || validJournalSnapshot(entry.snapshot)));
}

const validId = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9.-]{1,80}$/.test(id);
const validText = (text: string, limit: number) => typeof text === 'string' && text.length <= limit;

export function validModelBooks(books: ModelBook[]) {
  return Array.isArray(books) && books.length <= 100 && books.every(book =>
    book && validId(book.id) && validText(book.title, 120) && !!book.title.trim() && validText(book.description, 4000) &&
    Array.isArray(book.examples) && book.examples.length <= 100 && book.examples.every(example =>
      example && validId(example.id) && validText(example.title, 120) && !!example.title.trim() &&
      validText(example.notes, 4000) && validJournalTags(example.tags) &&
      (example.snapshot === undefined || validJournalSnapshot(example.snapshot))) &&
    new Set(book.examples.map(example => example.id)).size === book.examples.length) &&
    new Set(books.map(book => book.id)).size === books.length;
}

function retiredJournalSnapshot(snapshot: unknown) {
  return !!snapshot && typeof snapshot === 'object' && 'demo' in snapshot && snapshot.demo === true;
}

export function restoreJournalNotebook<T extends JournalNotebook>(notebook: T): T {
  if (!Object.values(notebook.entries).some(entry => retiredJournalSnapshot(entry.snapshot))) return notebook;
  const entries = Object.fromEntries(Object.entries(notebook.entries).map(([id, entry]) =>
    [id, retiredJournalSnapshot(entry.snapshot) ? { ...entry, snapshot: undefined } : entry]));
  return { ...notebook, entries };
}

export function restoreModelBooks(books: ModelBook[]): ModelBook[] {
  return books.map(book => ({ ...book, examples: book.examples.flatMap(example => {
    const snapshot = example.snapshot;
    if (!snapshot || !retiredJournalSnapshot(snapshot)) return [example];
    const autoTitle = example.title === snapshot.ticker;
    if (autoTitle && !example.notes && !example.tags.length) return [];
    return [{ ...example, title: autoTitle ? 'Untitled' : example.title, snapshot: undefined }];
  }) }));
}

export function journalDateLabel(date: string) {
  return shortDate.format(calendarUTC(date));
}

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
