import { isTheme, type Theme } from '../appearance.ts';
import type { DashboardPanel, LocatedDashboard } from '../workspace.ts';
import { APP_CATALOG } from './catalog.ts';
import { DEFAULT_GRID } from './engine/core.ts';
import { validJournalTrades, type JournalTrade } from './journalTrades.ts';
import { validOpenPosition, type OpenPosition } from './openPositions.ts';
import { restoreModelBooks, validModelBooks, type JournalNotebook, type ModelBook } from './journalLibrary.ts';
import { readNoteBook, type MarketNote } from './marketNotes.ts';
import { DEFAULT_MARKET } from './marketData.ts';

// Only panels supported by the read-only snapshot and eagle_team_journal_shares.
const kinds = new Set<string>([
  'notes', 'open-positions', 'journal-trades', 'journal-notebook', 'journal-model-books',
  'journal-exposure', 'journal-open-risk', 'journal-recent-trades', 'journal-performance',
  'journal-pnl-curve', 'journal-calendar',
]);
export const isJournalShareApp = (kind: string) => kinds.has(kind);
export const journalShareApps = APP_CATALOG.filter(app => app.section === 'JOURNAL' && isJournalShareApp(app.kind));
export const validShareId = (id: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
export const journalShareFields = {
  trades: 'Journal trades and performance',
  positions: 'Open Positions',
  notes: 'Notes from this dashboard',
  notebook: 'Notebook notes',
  books: 'Model books',
} as const;
export type JournalShareField = keyof typeof journalShareFields;
export type JournalShareData = {
  trades?: JournalTrade[];
  positions?: OpenPosition[];
  notebook?: JournalShareNote[];
  notes?: JournalShareNote[];
  books?: ModelBook[];
};
type JournalShareNote = { id: string; title: string; text: string; rightText?: string; sheet?: Record<string, string> };
type JournalSharePanel = Pick<DashboardPanel, 'id' | 'kind' | 'x' | 'y' | 'w' | 'h'>;
export type JournalShare = { name: string; panels: JournalSharePanel[]; theme: Theme; data: JournalShareData };
export type JournalShareSources = { trades?: JournalTrade[]; positions?: OpenPosition[]; notebook?: JournalNotebook; books?: ModelBook[]; theme: Theme };
export type JournalShareSummary = { id: string; name: string; source: string; fields: JournalShareField[]; disabled?: boolean };

function shareNotes(entries: Record<string, MarketNote & { trashed?: true }>) {
  return Object.entries(entries).flatMap(([id, note]) => note.trashed ? [] : [{
    id, title: note.title, text: note.text, rightText: note.rightText, sheet: note.sheet,
  }]);
}

export function journalShareSnapshot(name: string, dashboard: LocatedDashboard, sources: JournalShareSources, fields: ReadonlySet<JournalShareField>): JournalShare {
  const { marketData = DEFAULT_MARKET } = dashboard;
  return {
    name: name.trim(), theme: dashboard.theme ?? sources.theme,
    panels: (dashboard.panels ?? []).flatMap(({ id, kind, x, y, w, h, wing }) =>
      !wing && isJournalShareApp(kind) ? [{ id, kind, x, y, w, h }] : []),
    data: {
      trades: fields.has('trades') ? (sources.trades ?? []).map(({ id, ticker, side, shares, stop, entryDate, entryPrice, exit, fees }) =>
        ({ id, ticker, side, shares, stop, entryDate, entryPrice, exit, fees })) : undefined,
      positions: fields.has('positions') ? (sources.positions ?? []).map(({ id, ticker, side, shares, averagePrice, currentPrice, stop }) =>
        ({ id, ticker, side, shares, averagePrice, currentPrice, stop })) : undefined,
      notes: fields.has('notes') ? shareNotes(readNoteBook(marketData.noteBook, marketData.notes).entries) : undefined,
      notebook: fields.has('notebook') ? shareNotes(sources.notebook?.entries ?? {}) : undefined,
      books: fields.has('books') ? restoreModelBooks(sources.books ?? []).map(({ id, title, description, examples }) => ({
        id, title, description, examples: examples.map(({ id, title, notes, tags, snapshot }) => ({ id, title, notes, tags, snapshot })),
      })) : undefined,
    },
  };
}

export function validJournalSharePanel(panel: JournalSharePanel) {
  return !!panel && typeof panel.id === 'string' && panel.id.length > 0 && panel.id.length <= 100 && isJournalShareApp(panel.kind) &&
    [panel.x, panel.y, panel.w, panel.h].every(Number.isSafeInteger) && panel.x >= 0 && panel.y >= 0 &&
    panel.w > 0 && panel.h > 0 && panel.x + panel.w <= DEFAULT_GRID.columns && panel.y + panel.h <= 1000;
}

export function validJournalShare(value: JournalShare) {
  const notes = (entries: JournalShareNote[]) => Array.isArray(entries) && entries.every(note =>
    !!note && typeof note.id === 'string' && typeof note.title === 'string' && typeof note.text === 'string' &&
    (note.rightText === undefined || typeof note.rightText === 'string') &&
    (note.sheet === undefined || !!note.sheet && typeof note.sheet === 'object' && !Array.isArray(note.sheet) &&
      Object.values(note.sheet).every(cell => typeof cell === 'string')));
  const { data } = value ?? {};
  return !!data && typeof data === 'object' && !Array.isArray(data) && typeof value.name === 'string' &&
    value.name.length <= 80 && !!value.name.trim() && isTheme(value.theme) &&
    Array.isArray(value.panels) && value.panels.length <= 60 && value.panels.every(validJournalSharePanel) &&
    new Set(value.panels.map(panel => panel.id)).size === value.panels.length &&
    (data.trades === undefined || validJournalTrades(data.trades)) &&
    (data.positions === undefined || Array.isArray(data.positions) && data.positions.every(validOpenPosition)) &&
    (data.notes === undefined || notes(data.notes)) && (data.notebook === undefined || notes(data.notebook)) &&
    (data.books === undefined || validModelBooks(data.books));
}

export function sharedJournalUrl(id: string) {
  return window.location.origin + '/#journal-share=' + id;
}
