import { initialWorkspace, parseWorkspace, type Workspace } from '../workspace.ts';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { hydrateJournal, projectJournal } from './journalProjection.ts';
import { assertNoteOwners, hydrateNotes, projectNotes, validateNotes } from './notesProjection.ts';
import { mergeAdditions } from './workspaceNavigation.ts';
import { stableJson, type WorkspaceDocuments } from './workspaceProtocol.ts';
import type { SyncCodec } from './workspaceSync.ts';

const meta = { version: 1 };

function project(state: Workspace): WorkspaceDocuments {
  // Retain a schema marker when the last private document is deleted.
  return { 'journal.meta': meta, ...projectJournal(state), ...projectNotes(state) };
}

function split(documents: WorkspaceDocuments) {
  const journal: WorkspaceDocuments = {};
  const notes: WorkspaceDocuments = {};
  if (stableJson(documents['journal.meta']) !== stableJson(meta)) throw Error('Unsupported private journal version.');
  for (const [key, value] of Object.entries(documents)) {
    if (key === 'journal.meta') continue;
    if (key.startsWith('journal.')) journal[key] = value;
    else if (key.startsWith('notes.')) notes[key] = value;
    else throw Error('Unexpected private journal document.');
  }
  return { journal, notes };
}

type Index = Record<string, unknown>;

// Only weave independent insertions. Edits to the same entry, folder moves,
// reorders and removals must go through the ordinary conflict checks.
function mergeIndex(before: Index | undefined, left: Index, right: Index, lists: string[]) {
  const result = { ...left };
  for (const field of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (stableJson(left[field]) === stableJson(right[field])) continue;
    if (!lists.includes(field)) return;
    const a = before?.[field] ?? [], b = left[field], c = right[field];
    if (!Array.isArray(a) || !Array.isArray(b) || !Array.isArray(c) ||
        ![a, b, c].every(list => list.every(id => typeof id === 'string'))) return;
    const order = mergeAdditions(a, b, c);
    if (!order) return;
    result[field] = order;
  }
  return result;
}

export const journalCodec: SyncCodec = {
  scope: 'journal',
  empty: initialWorkspace,
  recovery: serializeWorkspace,
  project,
  hydrate(state, documents) {
    const { journal, notes } = split(documents);
    const next = hydrateNotes(hydrateJournal(state, journal), notes);
    const parsed = parseWorkspace(serializeWorkspace(next));
    if (!parsed || stableJson(project(parsed)) !== stableJson(documents)) throw Error('Incomplete private journal.');
    return next;
  },
  validate(state, documents) {
    const { journal, notes } = split(documents);
    hydrateJournal(state, journal);
    validateNotes(notes);
  },
  assertInitial(state, documents) {
    assertNoteOwners(state, split(documents).notes);
  },
  combine(base, mine, theirs) {
    for (const [key, left] of Object.entries(mine)) {
      const right = theirs[key];
      if (!left || !right) continue;
      const fields = key.startsWith('journal.order.') ? ['ids']
        : key === 'notes.journal' || /^notes\.market\.[^.]+$/.test(key) ? ['entries', 'legacy', 'order'] : null;
      if (!fields) continue;
      const result = mergeIndex(base[key], left, right, fields);
      if (result) {
        mine[key] = result;
        delete theirs[key];
      }
    }
  },
};
