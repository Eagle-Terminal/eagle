import { restoreModelBooks, validModelBooks } from '../dashboard/journalLibrary.ts';
import { validJournalTrades } from '../dashboard/journalTrades.ts';
import { validJournalRange } from '../dashboard/journalView.ts';
import { validOpenPosition } from '../dashboard/openPositions.ts';
import { validStrategies, validStrategyFolders } from '../dashboard/strategies.ts';
import { validTheses } from '../dashboard/theses.ts';
import type { Workspace } from '../workspace.ts';
import { isWorkspaceKey, stableJson, type WorkspaceDocuments } from './workspaceProtocol.ts';

function check(value: unknown): asserts value {
  if (!value) throw Error('Invalid private journal documents.');
}

// Collections keep separate order documents so an edit to one trade need
// not conflict with a concurrent edit to another one. Most IDs are UUIDs.
// Use a compact index for long legacy IDs. IDs in order and item documents
// must match exactly, so a key collision cannot replace a different record.
function itemKey(collection: string, id: string) {
  check(typeof id === 'string' && id.length > 0);
  const prefix = 'journal.' + collection + '.';
  let key = prefix + id.replace(/[^a-zA-Z0-9.:-]/g, c => '_' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  if (key.length > 200) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
    key = prefix + '__' + hash.toString(36);
  }
  check(isWorkspaceKey(key));
  return key;
}

const collections = {
  journalTrades: 'trades', journalTheses: 'theses', journalModelBooks: 'books',
  strategies: 'strategies', strategyFolders: 'folders', openPositions: 'positions',
} as const;

// Allow only native fields, even in nested arrays. In particular a saved
// strategy's authored code is private text, never an installed Builder app.
// A model example can contain its manually captured, bounded price snapshot.
type Fields = { [name: string]: true | Fields };
function fields(names: string, children: Fields = {}): Fields {
  return { ...Object.fromEntries(names.split(' ').map(key => [key, true])), ...children };
}

const rule = fields('left op right');
const shapes: Record<keyof typeof collections, Fields> = {
  journalTrades: fields('id ticker side shares stop entryDate entryPrice fees', {
    exit: fields('date price'), review: fields('before after playbook emotion tags reviewed'),
  }),
  journalTheses: fields('id title template body fields sectionTitles revision', {
    source: fields('id title'), audit: fields('id at actor action comment'),
  }),
  journalModelBooks: fields('id title description', {
    examples: fields('id title notes tags', {
      snapshot: fields('ticker capturedOn', { prices: fields('date value', { candle: fields('open high low') }) }),
    }),
  }),
  strategies: fields('id name mode code created updated folderId pinned', {
    entry: rule, exit: rule, window: fields('amount unit'), universe: fields('kind id symbol'),
    lastRun: fields('at from trades winRate profit maxDrawdown symbols skipped'),
  }),
  strategyFolders: fields('id name pinned'),
  openPositions: fields('id ticker side shares averagePrice currentPrice stop'),
};

function select(value: object, shape: Fields) {
  function copy(item: unknown, spec: Fields | true): unknown {
    if (Array.isArray(item)) return item.map(child => copy(child, spec));
    if (spec !== true) {
      check(item !== null && typeof item === 'object');
      return select(item, spec);
    }
    check(item === null || typeof item === 'string' || typeof item === 'boolean' || Number.isFinite(item));
    return item;
  }
  const doc: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined && Object.hasOwn(shape, key)) doc[key] = copy(item, shape[key]);
  }
  return doc;
}

function validate(state: Workspace) {
  const { journalTrades, journalTheses, journalModelBooks, strategies, strategyFolders, openPositions, journalDateRange } = state;
  if (journalDateRange !== undefined) check(validJournalRange(journalDateRange));
  if (journalTrades !== undefined) check(validJournalTrades(journalTrades));
  if (journalTheses !== undefined) check(validTheses(journalTheses));
  if (journalModelBooks !== undefined) check(validModelBooks(journalModelBooks));
  if (openPositions !== undefined) check(Array.isArray(openPositions) && openPositions.every(validOpenPosition));
  if (strategyFolders !== undefined) check(validStrategyFolders(strategyFolders));
  if (strategies !== undefined) {
    check(validStrategies(strategies));
    // A folder belongs to the same batch. Watchlists and notebook sources
    // are external references and can be unavailable on this device.
    const ids = new Set(strategyFolders?.map(folder => folder.id));
    check(strategies.every(strategy => strategy.folderId == null || ids.has(strategy.folderId)));
  }
}

const keys = Object.keys(collections) as (keyof typeof collections)[];

export function projectJournal(state: Workspace): WorkspaceDocuments {
  validate(state);
  const docs: WorkspaceDocuments = {};
  if (state.journalDateRange !== undefined) docs['journal.range'] = select(state.journalDateRange, fields('from to'));
  for (const key of keys) {
    const items = key === 'journalModelBooks' && state.journalModelBooks ? restoreModelBooks(state.journalModelBooks) : state[key];
    if (items === undefined) continue;
    const collection = collections[key];
    docs['journal.order.' + collection] = { ids: items.map(item => item.id) };
    for (const item of items) {
      const name = itemKey(collection, item.id);
      check(!Object.hasOwn(docs, name));
      const doc = select(item, shapes[key]);
      if (key === 'strategies') {
        const universe = doc.universe as Record<string, unknown>;
        delete universe[universe.kind === 'symbol' ? 'id' : 'symbol'];
      }
      docs[name] = doc;
    }
  }
  return docs;
}

export function hydrateJournal(state: Workspace, docs: WorkspaceDocuments): Workspace {
  check(docs && typeof docs === 'object' && !Array.isArray(docs));
  const result = { ...state };
  delete result.journalDateRange;
  if (Object.hasOwn(docs, 'journal.range')) result.journalDateRange = select(docs['journal.range'], fields('from to'));
  for (const key of keys) {
    delete result[key];
    const collection = collections[key];
    const order = 'journal.order.' + collection;
    if (!Object.hasOwn(docs, order)) continue;
    const { ids } = docs[order];
    check(Array.isArray(ids) && new Set(ids).size === ids.length);
    const items = ids.map(id => {
      const name = itemKey(collection, id);
      check(Object.hasOwn(docs, name) && docs[name]?.id === id);
      return select(docs[name], shapes[key]);
    });
    Object.assign(result, { [key]: items });
  }
  // Also runs domain validation. Reject unknown fields and extra items
  // instead of losing records after a stale or incomplete order update.
  check(stableJson(projectJournal(result)) === stableJson(docs));
  return result;
}
