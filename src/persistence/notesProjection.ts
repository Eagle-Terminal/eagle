import type { AssetAlert, Dashboard, Workspace } from '../workspace.ts';
import { allDashboards, initialWorkspace } from '../workspace.ts';
import { restoreJournalNotebook, validJournalNotebook, type NotebookEntry } from '../dashboard/journalLibrary.ts';
import { DEFAULT_MARKET, validTicker, type MarketData } from '../dashboard/marketData.ts';
import { NOTE_TOOL_IDS, type NoteBook, type NoteFolder, type NoteToolId } from '../dashboard/marketNotes.ts';
import { cleanNoteHtml } from '../dashboard/noteHtml.ts';
import { isWorkspaceKey, stableJson, type WorkspaceDocuments } from './workspaceProtocol.ts';

type Doc = Record<string, unknown>;
export class MissingNoteOwnerError extends Error {
  constructor() { super('Sync the workspace first. A dashboard or alert for these notes is missing.'); }
}

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid private notes.');
}

// Most owners have a UUID or a built-in ID. Legacy IDs can contain Unicode
// or exceed the key budget. Keep the original in the document and check it
// before use. The short suffix is only an index, never an identity.
function token(id: string) {
  check(typeof id === 'string' && id.length);
  if (/^[A-Za-z0-9:-]{1,90}$/.test(id)) return id;
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
  return '_' + hash.toString(36);
}

function folder({ id, name, parentId, favorite, color, colorTitle, pinned, pinOrder }: NoteFolder): NoteFolder {
  return { id, name, parentId, favorite, color, colorTitle, pinned, pinOrder };
}

function entry(note: NotebookEntry): NotebookEntry {
  const { title, text, html, rightText, rightHtml, favorite, folderId, createdOn, updatedOn, manualDate,
    dividerBefore, dividerAfter, flag, twoColumns, ticker, pinned, pinOrder, tags, template, trashed, sheet, snapshot } = note;
  return {
    title, text, rightText, favorite, folderId, createdOn, updatedOn, manualDate,
    dividerBefore, dividerAfter, flag, twoColumns, ticker, pinned, pinOrder, tags, template, trashed, sheet,
    html: html && cleanNoteHtml(html), rightHtml: rightHtml && cleanNoteHtml(rightHtml),
    // A snapshot is an explicit attachment captured by the author. Do not
    // copy market history, feed metadata or private extensions into it.
    snapshot: snapshot && {
      ticker: snapshot.ticker, capturedOn: snapshot.capturedOn,
      prices: snapshot.prices.map(({ date, value, candle }) => ({
        date, value, candle: candle && { open: candle.open, high: candle.high, low: candle.low },
      })),
    },
  };
}

function clean(book: NoteBook): NoteBook {
  check(validJournalNotebook(book));
  const { entries, folders, order } = restoreJournalNotebook(book);
  return JSON.parse(JSON.stringify({
    entries: Object.fromEntries(Object.entries(entries).map(([id, note]) => [id, entry(note)])),
    folders: folders.map(folder), order,
  }));
}

function favoriteTools(tools?: NoteToolId[]) {
  if (tools === undefined) return;
  check(Array.isArray(tools) && tools.length <= NOTE_TOOL_IDS.length &&
    tools.every(id => NOTE_TOOL_IDS.includes(id)) && new Set(tools).size === tools.length);
  return [...tools];
}

function validLegacy(symbol: string, text: unknown): asserts text is string {
  check(validTicker(symbol) && typeof text === 'string' && text.length <= 5000);
}

function hasNotes(data?: MarketData) {
  return !!data && (data.noteBook !== undefined || data.favoriteNoteTools !== undefined || Object.keys(data.notes).length);
}

export function projectNotes(state: Workspace): WorkspaceDocuments {
  const docs: WorkspaceDocuments = {};
  function write(key: string, doc: Doc) {
    check(isWorkspaceKey(key) && !Object.hasOwn(docs, key));
    docs[key] = doc;
  }
  function book(key: string, source: NoteBook, owner?: string) {
    const { entries, folders, order } = clean(source);
    for (const [id, note] of Object.entries(entries)) write(key + '.item.' + id, owner ? { ...note, owner } : note);
    // JSONB can reorder object properties. The entry index also preserves
    // insertion order for same-day journal entries and pre-order notebooks.
    return { entries: Object.keys(entries), folders, ...(order && { order }) };
  }
  if (state.journalNotebook) write('notes.journal', book('notes.journal', state.journalNotebook));
  for (const { id, marketData: data } of allDashboards(state)) {
    if (!data || !hasNotes(data)) continue;
    const suffix = token(id);
    const key = 'notes.market.' + suffix;
    // Hashed owner IDs can collide. Bind their children to the exact ID so
    // the canonical check rejects a mixed set after a concurrent merge.
    const owner = suffix.startsWith('_') ? id : undefined;
    const legacy = Object.keys(data.notes);
    for (const symbol of legacy) {
      const text = data.notes[symbol];
      validLegacy(symbol, text);
      write(key + '.legacy.' + symbol, { text, ...(owner && { owner }) });
    }
    write(key, {
      dashboardId: id,
      ...(legacy.length && { legacy }),
      ...(data.noteBook && book(key, data.noteBook, owner)),
      ...(data.favoriteNoteTools && { favoriteNoteTools: favoriteTools(data.favoriteNoteTools) }),
    });
  }
  for (const { id, note } of state.assetAlerts ?? []) {
    if (note === undefined) continue;
    check(typeof note === 'string' && note.length <= 500);
    write('notes.alert.' + token(id), { id, note });
  }
  return docs;
}

// A missing parent can mean a device has not yet downloaded its dashboards.
// Never drop such a note, attach it by name, or fabricate an alert to host it.
export function assertNoteOwners(state: Workspace, docs: WorkspaceDocuments) {
  const dashboards = new Set(allDashboards(state).map(item => item.id));
  const alerts = new Set(state.assetAlerts?.map(item => item.id));
  for (const [key, doc] of Object.entries(docs)) {
    check(isWorkspaceKey(key) && doc && typeof doc === 'object' && !Array.isArray(doc));
    if (/^notes\.market\.[^.]+$/.test(key)) {
      check(typeof doc.dashboardId === 'string' && key === 'notes.market.' + token(doc.dashboardId));
      if (!dashboards.has(doc.dashboardId)) throw new MissingNoteOwnerError();
    }
    if (key.startsWith('notes.alert.')) {
      check(typeof doc.id === 'string' && key === 'notes.alert.' + token(doc.id));
      if (!alerts.has(doc.id)) throw new MissingNoteOwnerError();
    }
  }
}

function index(ids: unknown) {
  check(Array.isArray(ids) && ids.every(id => typeof id === 'string') && new Set(ids).size === ids.length);
  return ids as string[];
}

export function hydrateNotes(state: Workspace, docs: WorkspaceDocuments): Workspace {
  assertNoteOwners(state, docs);
  function book(key: string, doc: Doc): NoteBook {
    const entries = Object.fromEntries(index(doc.entries).map(id => [id, docs[key + '.item.' + id]]));
    return clean({ entries, folders: doc.folders, order: doc.order } as NoteBook);
  }
  function page(old: Dashboard): Dashboard {
    const key = 'notes.market.' + token(old.id);
    const doc = docs[key];
    if (!doc && !hasNotes(old.marketData)) return old;
    const data = { ...(old.marketData ?? DEFAULT_MARKET), notes: {} } as MarketData;
    delete data.favoriteNoteTools;
    delete data.noteBook;
    if (doc) {
      check(doc.dashboardId === old.id);
      if (doc.entries !== undefined) data.noteBook = book(key, doc);
      if (doc.favoriteNoteTools !== undefined) data.favoriteNoteTools = favoriteTools(doc.favoriteNoteTools as NoteToolId[]);
      if (doc.legacy !== undefined) {
        data.notes = Object.fromEntries(index(doc.legacy).map(symbol => {
          const text = docs[key + '.legacy.' + symbol]?.text;
          validLegacy(symbol, text);
          return [symbol, text];
        }));
      }
    }
    return { ...old, marketData: data };
  }
  function alert(old: AssetAlert): AssetAlert {
    const doc = docs['notes.alert.' + token(old.id)];
    if (!doc && old.note === undefined) return old;
    const current = { ...old };
    delete current.note;
    if (doc) {
      check(doc.id === old.id && typeof doc.note === 'string' && doc.note.length <= 500);
      current.note = doc.note;
    }
    return current;
  }
  const next = { ...state };
  delete next.journalNotebook;
  if (docs['notes.journal']) next.journalNotebook = book('notes.journal', docs['notes.journal']);
  next.looseDashboards = state.looseDashboards.map(page);
  next.folders = state.folders.map(item => ({ ...item, dashboards: item.dashboards.map(page) }));
  if (state.assetAlerts) next.assetAlerts = state.assetAlerts.map(alert);
  // Reject orphaned documents, unknown extensions, non-canonical HTML and
  // malformed or incomplete references before returning a value to persist.
  check(stableJson(projectNotes(next)) === stableJson(docs));
  return next;
}

// A confirmed baseline can still refer to objects intentionally removed on
// this device. Validate its wire format in isolation without creating any
// actual dashboard/alert or allowing a download with missing owners.
export function validateNotes(docs: WorkspaceDocuments): void {
  const state = initialWorkspace();
  state.folders = [];
  state.looseDashboards = [];
  state.assetAlerts = [];
  for (const [key, doc] of Object.entries(docs)) {
    if (/^notes\.market\.[^.]+$/.test(key) && typeof doc?.dashboardId === 'string') {
      state.looseDashboards.push({ id: doc.dashboardId, name: '', bookmarked: false });
    } else if (key.startsWith('notes.alert.') && typeof doc?.id === 'string') {
      state.assetAlerts.push({ id: doc.id, symbol: '', price: 0, direction: 'above' });
    }
  }
  hydrateNotes(state, docs);
}
