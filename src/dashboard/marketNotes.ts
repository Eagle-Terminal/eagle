import { comparePins, validPinOrder } from '../pinOrder.ts';
import type { Pin } from '../pinOrder.ts';
import type { WatchFlag } from './marketData.ts';

const MAX_LEGACY_CLIPS_LENGTH = 360_000;
// Restoring an old note may combine its original body with escaped capture text and images.
export const MAX_NOTE_HTML_LENGTH = 2_200_000;
export const MAX_NOTE_TEXT_LENGTH = MAX_LEGACY_CLIPS_LENGTH + 5_000;
export const MAX_NOTE_IMAGE_LENGTH = 120_000;
export const MAX_CLIP_TEXT_LENGTH = 10_000;
export const MAX_CLIP_IMAGES = 4;
export type NoteCaptureContent = { text: string; images: string[] };
type LegacyNoteClip = NoteCaptureContent & { id: string; source: string };

export function validNoteImage(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_NOTE_IMAGE_LENGTH &&
    /^data:image\/(?:jpeg|png|webp);base64,[\da-z+/]+={0,2}$/i.test(value);
}

function validNoteClips(clips: LegacyNoteClip[]) {
  return Array.isArray(clips) && new Set(clips.map(clip => clip?.id)).size === clips.length && clips.every(clip => clip &&
    typeof clip.id === 'string' && /^[a-zA-Z0-9.-]{1,80}$/.test(clip.id) &&
    typeof clip.source === 'string' && clip.source.length <= 120 && typeof clip.text === 'string' && clip.text.length <= MAX_CLIP_TEXT_LENGTH &&
    Array.isArray(clip.images) && clip.images.length <= MAX_CLIP_IMAGES && clip.images.every(validNoteImage) &&
    (clip.text.trim().length > 0 || clip.images.length > 0)) && JSON.stringify(clips).length <= MAX_LEGACY_CLIPS_LENGTH;
}
export const NOTE_TOOL_GROUPS = [
  { label: 'Text', tools: ['bold', 'italic', 'underline', 'smaller', 'larger', 'color'] },
  { label: 'Lists', tools: ['numbered', 'bullet', 'checklist'] },
  { label: 'Layout', tools: ['left', 'center', 'right', 'columns'] },
  { label: 'Insert', tools: ['new', 'photo', 'eagle'] },
] as const;
export type NoteToolId = typeof NOTE_TOOL_GROUPS[number]['tools'][number];
export const NOTE_TOOL_IDS = NOTE_TOOL_GROUPS.flatMap<NoteToolId>(group => group.tools);
export const NOTE_SHEET_MAX_ROWS = 256;
export const NOTE_SHEET_MAX_COLUMNS = 128;

export function noteSheetColumn(index: number) {
  let label = '';
  for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26)) {
    label = String.fromCharCode(65 + (column - 1) % 26) + label;
  }
  return label;
}

export function noteSheetCoordinates(cell: string) {
  const match = /^([A-Z]{1,2})([1-9][0-9]{0,2})$/.exec(cell);
  if (!match) return undefined;
  const row = Number(match[2]);
  let column = 0;
  for (const letter of match[1]) column = column * 26 + letter.charCodeAt(0) - 64;
  return row <= NOTE_SHEET_MAX_ROWS && column <= NOTE_SHEET_MAX_COLUMNS ? { row, column } : undefined;
}

export type MarketNote = Pin & {
  title: string; text: string; clips?: LegacyNoteClip[]; sheet?: Record<string, string>; html?: string; rightText?: string; rightHtml?: string; favorite?: boolean; folderId?: string;
  createdOn?: string; updatedOn?: string; manualDate?: true; dividerBefore?: boolean; dividerAfter?: boolean; flag?: WatchFlag; twoColumns?: boolean; ticker?: string;
};
type NoteBody = Pick<MarketNote, 'text' | 'html'>;

function noteTextHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function appendNoteContent(body: NoteBody, capture: NoteCaptureContent): NoteBody {
  const text = [body.text, capture.text].filter(Boolean).join('\n');
  if (!body.html && !capture.images.length) return { text };
  const existing = body.html ?? noteTextHtml(body.text);
  const added = noteTextHtml(capture.text) + capture.images.map(image => '<img src="' + image + '">').join('');
  return { text, html: existing + '<div>' + added + '</div>' };
}

export type NoteFolder = Pin & { id: string; name: string; parentId?: string; favorite?: boolean; color?: WatchFlag; colorTitle?: boolean };
export type NoteItemKey = `note:${string}` | `folder:${string}`;
export type NoteBook = { entries: Record<string, MarketNote>; folders: NoteFolder[]; order?: NoteItemKey[] };

export function noteItemOrder({ entries, folders, order }: NoteBook): NoteItemKey[] {
  const keys = new Set<NoteItemKey>([
    ...Object.keys(entries).map(id => `note:${id}` as const),
    ...folders.map(({ id }) => `folder:${id}` as const),
  ]);
  return [...(order ?? []).filter(key => keys.delete(key)), ...keys];
}

export const exampleNotes: Record<string, MarketNote> = {
  'tale-of-tape': { title: 'Tale of tape', text: 'Review the asset’s trend, volume, and relative strength.', favorite: true },
  checklist: { title: 'Checklist', text: 'Review fundamentals, technical context, and risk.', favorite: true },
};

export function noteTicker(id: string, note?: MarketNote) {
  return note?.ticker ?? (/^[A-Z0-9.-]{1,12}$/.test(id) ? id : undefined);
}

export function restoreNotePins(book: NoteBook): NoteBook {
  const needsPinOrder = (item: Pin) => item.pinned && item.pinOrder === undefined;
  if (!Object.values(book.entries).some(needsPinOrder) && !book.folders.some(needsPinOrder)) return book;

  const items = new Map<NoteItemKey, Pin>([
    ...Object.entries(book.entries).map(([id, note]) => [`note:${id}`, note] as const),
    ...book.folders.map(folder => [`folder:${folder.id}`, folder] as const),
  ]);
  // Older saves have no recorded sequence. Keep their visible order when upgrading.
  const pinned = noteItemOrder(book).filter(key => items.get(key)?.pinned)
    .sort((first, second) => comparePins(items.get(first)!, items.get(second)!));
  const orderByKey = new Map(pinned.map((key, index) => [key, index + 1]));
  return {
    ...book,
    entries: Object.fromEntries(Object.entries(book.entries).map(([id, note]) =>
      [id, note.pinned ? { ...note, pinOrder: orderByKey.get(`note:${id}`) } : note])),
    folders: book.folders.map(folder =>
      folder.pinned ? { ...folder, pinOrder: orderByKey.get(`folder:${folder.id}`) } : folder),
  };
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

export function validNoteBook(value: unknown, validDate: (date: string) => boolean, validFlag: (flag: WatchFlag) => boolean, folderLimit = 100): value is NoteBook {
  if (!value || typeof value !== 'object') return false;
  const { entries, folders, order } = value as NoteBook;
  if (!Array.isArray(folders) || folders.length > folderLimit || !folders.every(folder => folder &&
    typeof folder.id === 'string' && folder.id.length <= 80 && typeof folder.name === 'string' &&
    folder.name.trim().length > 0 && folder.name.length <= 80 &&
    (folder.favorite === undefined || typeof folder.favorite === 'boolean') &&
    validPinOrder(folder) && (folder.pinned === undefined || typeof folder.pinned === 'boolean') &&
    (folder.color === undefined || validFlag(folder.color)) && (folder.colorTitle === undefined || typeof folder.colorTitle === 'boolean') &&
    (folder.parentId === undefined || typeof folder.parentId === 'string'))) return false;
  const folderIds = new Set(folders.map(folder => folder.id));
  const validOrder = order === undefined || Array.isArray(order) && order.every(key => typeof key === 'string' &&
    (key.startsWith('note:') && !!entries && Object.hasOwn(entries, key.slice(5)) || key.startsWith('folder:') && folderIds.has(key.slice(7)))) &&
    new Set(order).size === order.length;
  return validOrder && folders.length === folderIds.size && folders.every(folder => canMoveNoteFolder(folders, folder.id, folder.parentId)) && !!entries && typeof entries === 'object' && !Array.isArray(entries) &&
    Object.entries(entries).every(([id, note]) => /^[a-zA-Z0-9.-]{1,80}$/.test(id) && note &&
      typeof note.title === 'string' && note.title.length <= 120 && typeof note.text === 'string' && note.text.length <= MAX_NOTE_TEXT_LENGTH &&
      (note.clips === undefined || validNoteClips(note.clips)) &&
      (note.sheet === undefined || !!note.sheet && typeof note.sheet === 'object' && !Array.isArray(note.sheet) &&
        Object.entries(note.sheet).every(([cell, value]) => noteSheetCoordinates(cell) !== undefined && typeof value === 'string' && value.length <= 500)) &&
      (note.html === undefined || typeof note.html === 'string' && note.html.length <= MAX_NOTE_HTML_LENGTH) &&
      (note.rightText === undefined || typeof note.rightText === 'string' && note.rightText.length <= 5000) &&
      (note.rightHtml === undefined || typeof note.rightHtml === 'string' && note.rightHtml.length <= MAX_NOTE_HTML_LENGTH) &&
      (note.favorite === undefined || typeof note.favorite === 'boolean') &&
      (note.folderId === undefined || folderIds.has(note.folderId)) &&
      (note.createdOn === undefined || validDate(note.createdOn)) &&
      (note.updatedOn === undefined || validDate(note.updatedOn)) && (note.manualDate === undefined || note.manualDate === true) &&
      (note.dividerBefore === undefined || typeof note.dividerBefore === 'boolean') &&
      (note.dividerAfter === undefined || typeof note.dividerAfter === 'boolean') &&
      (note.flag === undefined || validFlag(note.flag)) &&
      (note.twoColumns === undefined || typeof note.twoColumns === 'boolean') &&
      validPinOrder(note) && (note.pinned === undefined || typeof note.pinned === 'boolean') &&
      (note.ticker === undefined || typeof note.ticker === 'string' && /^[A-Z0-9.-]{1,12}$/.test(note.ticker)));
}
