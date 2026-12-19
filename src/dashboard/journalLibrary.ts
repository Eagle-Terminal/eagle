import { calendarUTC, validCalendarDate } from './calendarDates.ts';
import { WATCH_FLAG_IDS } from './marketData.ts';
import type { MarketHistory } from './marketHistory.ts';
import { appendNoteContent, noteItemOrder, noteTicker, validNoteBook } from './marketNotes.ts';
import type { MarketNote, NoteBook, NoteItemKey } from './marketNotes.ts';

export type JournalPoint = { date: string; value: number; candle?: { open: number; high: number; low: number } };
export type JournalSnapshot = { ticker: string; capturedOn: string; prices: JournalPoint[]; demo?: true };
export type NotebookEntry = MarketNote & { tags?: string[]; template?: true; trashed?: true; snapshot?: JournalSnapshot };
export type JournalNotebook = Omit<NoteBook, 'entries'> & { entries: Record<string, NotebookEntry> };
export type ModelExample = { id: string; title: string; notes: string; tags: string[]; snapshot: JournalSnapshot };
export type ModelBook = { id: string; title: string; description: string; examples: ModelExample[] };
export const emptyNotebook: JournalNotebook = { entries: {}, folders: [] };
export const emptyModelBooks: ModelBook[] = [];

export function restoreInlineNotes(notebook: JournalNotebook): JournalNotebook {
  const entries = Object.entries(notebook.entries);
  if (!entries.some(([, note]) => note.clips)) return notebook;

  return { ...notebook, entries: Object.fromEntries(entries.map(([id, note]) => {
    const { clips, ...entry } = note;
    if (!clips?.length) return [id, entry];
    const body = clips.reduce(appendNoteContent, { text: note.text, html: note.html });
    return [id, { ...entry, ...body }];
  })) };
}

function availableNoteId(id: string, reserved: Set<string>) {
  if (!reserved.has(id)) { reserved.add(id); return id; }
  for (let index = 2; ; index++) {
    const suffix = `-migrated-${index}`;
    const candidate = id.slice(0, 80 - suffix.length) + suffix;
    if (!reserved.has(candidate)) { reserved.add(candidate); return candidate; }
  }
}

export function mergeNoteBooks(current: JournalNotebook, legacy: NoteBook): JournalNotebook {
  const entries = { ...current.entries };
  const reservedNotes = new Set(Object.keys(entries));
  const reservedFolders = new Set(current.folders.map(folder => folder.id));
  const existingFolders = new Map(current.folders.map(folder => [folder.id, folder]));
  const legacyFolders = new Map(legacy.folders.map(folder => [folder.id, folder]));
  const migratedFolders = new Map<string, NoteBook['folders'][number]>();
  function migrateFolder(original: NoteBook['folders'][number]): NoteBook['folders'][number] {
    const cached = migratedFolders.get(original.id);
    if (cached) return cached;
    const parent = original.parentId ? legacyFolders.get(original.parentId) : undefined;
    const folder = parent ? { ...original, parentId: migrateFolder(parent).id } : original;
    const existing = existingFolders.get(folder.id);
    const migrated = JSON.stringify(existing) === JSON.stringify(folder)
      ? folder : { ...folder, id: availableNoteId(folder.id, reservedFolders) };
    migratedFolders.set(original.id, migrated);
    return migrated;
  }

  const folders = [...current.folders, ...legacy.folders.map(migrateFolder).filter(folder => !existingFolders.has(folder.id))];
  const noteIds = new Map<string, string>();
  for (const [originalId, original] of Object.entries(legacy.entries)) {
    const note = { ...original, ...(original.folderId && { folderId: migratedFolders.get(original.folderId)?.id }) };
    if (JSON.stringify(entries[originalId]) === JSON.stringify(note)) {
      noteIds.set(originalId, originalId);
      continue;
    }
    const id = availableNoteId(originalId, reservedNotes);
    const ticker = noteTicker(originalId, note);
    entries[id] = id !== originalId && ticker ? { ...note, ticker } : note;
    noteIds.set(originalId, id);
  }
  const order = new Set<NoteItemKey>(noteItemOrder(current));
  for (const item of noteItemOrder(legacy)) {
    if (item.startsWith('note:')) order.add(`note:${noteIds.get(item.slice(5))!}`);
    else order.add(`folder:${migratedFolders.get(item.slice(7))!.id}`);
  }
  return { entries, folders, order: [...order] };
}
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
    const date = bar.session ?? new Date(bar.time).toISOString().slice(0, 10);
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
    (snapshot.demo === undefined || snapshot.demo === true) &&
    Array.isArray(snapshot.prices) && snapshot.prices.length > 0 && snapshot.prices.length <= 200 &&
    snapshot.prices.every((point, index) => point && validCalendarDate(point.date) &&
      Number.isFinite(point.value) && point.value > 0 && (point.candle === undefined || validJournalCandle(point.candle, point.value)) &&
      (index === 0 || point.date > snapshot.prices[index - 1].date));
}

export function validJournalNotebook(value: JournalNotebook) {
  return validNoteBook(value, validCalendarDate, flag => WATCH_FLAG_IDS.includes(flag), Infinity) &&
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
      validText(example.notes, 4000) && validJournalTags(example.tags) && validJournalSnapshot(example.snapshot)) &&
    new Set(book.examples.map(example => example.id)).size === book.examples.length) &&
    new Set(books.map(book => book.id)).size === books.length;
}

export function journalDateLabel(date: string) {
  return shortDate.format(calendarUTC(date));
}

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
