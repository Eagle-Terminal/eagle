import type { WatchFlag } from './marketData.ts';

export const MAX_NOTE_HTML_LENGTH = 360_000;
export const NOTE_TOOL_GROUPS = [
  { label: 'Text', tools: ['bold', 'italic', 'underline', 'smaller', 'larger', 'color'] },
  { label: 'Lists', tools: ['numbered', 'bullet', 'checklist'] },
  { label: 'Layout', tools: ['left', 'center', 'right', 'columns'] },
  { label: 'Insert', tools: ['new', 'photo', 'eagle'] },
] as const;
export type NoteToolId = typeof NOTE_TOOL_GROUPS[number]['tools'][number];
export const NOTE_TOOL_IDS = NOTE_TOOL_GROUPS.flatMap<NoteToolId>(group => group.tools);
export type MarketNote = {
  title: string; text: string; html?: string; favorite?: boolean; folderId?: string;
  createdOn?: string; flag?: WatchFlag; twoColumns?: boolean; ticker?: string; pinned?: boolean;
};
export type NoteFolder = { id: string; name: string; parentId?: string; favorite?: boolean };
export type NoteBook = { entries: Record<string, MarketNote>; folders: NoteFolder[] };

const exampleNotes: Record<string, MarketNote> = {
  'tale-of-tape': { title: 'Tale of tape', text: 'Review the asset’s trend, volume, and relative strength.', favorite: true },
  checklist: { title: 'Checklist', text: 'Review fundamentals, technical context, and risk.', favorite: true },
};

export function removeUnchangedExampleNotes(book: NoteBook | undefined) {
  if (!book) return undefined;
  const entries = Object.entries(book.entries).filter(([id, note]) => {
    const sample = Object.hasOwn(exampleNotes, id) ? exampleNotes[id] : undefined;
    return !sample || note.title !== sample.title || note.text !== sample.text ||
      Object.keys(note).some(key => !Object.hasOwn(sample, key));
  });
  return entries.length === Object.keys(book.entries).length ? book : { ...book, entries: Object.fromEntries(entries) };
}

export function noteTicker(id: string, note?: MarketNote) {
  return note?.ticker ?? (/^[A-Z0-9.-]{1,12}$/.test(id) ? id : undefined);
}

export function readNoteBook(book: NoteBook | undefined, legacy: Record<string, string>): NoteBook {
  return book ?? { folders: [], entries: {
    ...Object.fromEntries(Object.entries(legacy).map(([ticker, text]) => [ticker, { title: '', text }])),
  } };
}

export function canMoveNoteFolder(folders: NoteFolder[], id: string, parentId?: string) {
  const visited = new Set([id]);
  while (parentId !== undefined) {
    if (visited.has(parentId)) return false;
    const parent = folders.find(folder => folder.id === parentId);
    if (!parent) return false;
    visited.add(parentId);
    parentId = parent.parentId;
  }
  return true;
}

export function validNoteBook(value: unknown, validDate: (date: string) => boolean, validFlag: (flag: WatchFlag) => boolean): value is NoteBook {
  if (!value || typeof value !== 'object') return false;
  const { entries, folders } = value as NoteBook;
  if (!Array.isArray(folders) || folders.length > 100 || !folders.every(folder => folder &&
    typeof folder.id === 'string' && folder.id.length <= 80 && typeof folder.name === 'string' &&
    folder.name.trim().length > 0 && folder.name.length <= 80 &&
    (folder.favorite === undefined || typeof folder.favorite === 'boolean') &&
    (folder.parentId === undefined || typeof folder.parentId === 'string'))) return false;
  const folderIds = new Set(folders.map(folder => folder.id));
  return folders.length === folderIds.size && folders.every(folder => canMoveNoteFolder(folders, folder.id, folder.parentId)) && !!entries && typeof entries === 'object' && !Array.isArray(entries) &&
    Object.entries(entries).every(([id, note]) => /^[a-zA-Z0-9.-]{1,80}$/.test(id) && note &&
      typeof note.title === 'string' && note.title.length <= 120 && typeof note.text === 'string' && note.text.length <= 5000 &&
      (note.html === undefined || typeof note.html === 'string' && note.html.length <= MAX_NOTE_HTML_LENGTH) &&
      (note.favorite === undefined || typeof note.favorite === 'boolean') &&
      (note.folderId === undefined || folderIds.has(note.folderId)) &&
      (note.createdOn === undefined || validDate(note.createdOn)) &&
      (note.flag === undefined || validFlag(note.flag)) &&
      (note.twoColumns === undefined || typeof note.twoColumns === 'boolean') &&
      (note.pinned === undefined || typeof note.pinned === 'boolean') &&
      (note.ticker === undefined || typeof note.ticker === 'string' && /^[A-Z0-9.-]{1,12}$/.test(note.ticker)));
}
