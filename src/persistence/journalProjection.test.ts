import assert from 'node:assert/strict';
import test from 'node:test';
import { initialWorkspace, parseWorkspace, type Workspace } from '../workspace.ts';
import { hydrateJournal, projectJournal } from './journalProjection.ts';
import { isWorkspaceKey, stableJson, type WorkspaceDocuments } from './workspaceProtocol.ts';

function sample(): Workspace {
  const at = '2026-01-05T12:15:00Z';
  const base = { created: at, updated: at, window: { unit: 'months', amount: 12 },
    universe: { kind: 'watchlist', id: 'my-list' } } as const;
  return {
    ...initialWorkspace(),
    journalDateRange: { from: '2025-01-01', to: '2026-12-31' },
    journalTrades: [
      { id: 'z', ticker: 'AAPL', side: 'long', shares: 12.5, entryDate: '2025-02-20', entryPrice: 125,
        stop: 110, fees: 1.15, exit: { date: '2025-02-26', price: 140 },
        review: { before: 'Ação\n  • Entrada', after: 'No fechamento', playbook: 'Setup',
          emotion: 'Calm', reviewed: true, tags: ['Setup', 'Breakout'] } },
      { id: 'a', ticker: 'MSFT', side: 'short', shares: 20, entryDate: '2025-04-04', entryPrice: 420, fees: 0 },
    ],
    openPositions: [{ id: 'z', ticker: 'TSLA', shares: 10, side: 'short', averagePrice: 313, currentPrice: 310, stop: 345 }],
    strategyFolders: [{ id: 'folder', name: 'Strategies', pinned: true }],
    strategies: [
      { ...base, id: 'coded', name: 'My Code', mode: 'code', code: 'plot(close > open)\n', entry: [], exit: [],
        folderId: 'folder', pinned: true, lastRun: { at, from: '2025-01-01', trades: 1, profit: 30, winRate: 1,
          maxDrawdown: -2, skipped: 0, symbols: 4 } },
      { ...base, id: 'rules', name: 'Rules', mode: 'rules', universe: { kind: 'symbol', symbol: 'MSFT' },
        code: '', entry: [{ left: 'close', op: '>', right: 'sma(20)' }], exit: [{ left: 'close', op: '<', right: 'sma(5)' }] },
      { ...base, id: 'manual', name: 'Manual', mode: 'manual', code: '', folderId: null, entry: [], exit: [] },
    ],
    journalTheses: [{ id: 'idea', title: 'Eagle', body: 'First\n  Second', template: 'brief', revision: 3,
      fields: ['Growth', 'Approved'], sectionTitles: ['Overview', 'Details', 'Final'],
      source: { id: 'local-notebook', title: 'Original' },
      audit: [{ id: 'audit-1', at, actor: 'Me', action: 'Created' }, { id: 'audit-2', at, actor: 'Me', action: 'Approved', comment: 'OK' }] }],
    journalModelBooks: [{ id: 'book', title: 'Setups', description: 'Breakouts', examples: [
      { id: 'ex', title: 'MSFT', notes: 'An example', tags: ['Breakout'],
        snapshot: { ticker: 'MSFT', capturedOn: '2025-02-28',
          prices: [{ date: '2025-02-21', value: 110, candle: { open: 100, low: 98, high: 114 } }] } },
    ] }],
  };
}

test('complete private journal round-trips through JSONB with order, formatting and bounded native snapshots', () => {
  const before = sample();
  const docs = projectJournal(before);
  assert.ok(Object.keys(docs).every(key => key.startsWith('journal.') && isWorkspaceKey(key)));
  assert.deepEqual(docs['journal.order.trades'], { ids: ['z', 'a'] });
  const result = hydrateJournal(initialWorkspace(), JSON.parse(stableJson(docs)));
  assert.deepEqual(result, before);
  assert.deepEqual(projectJournal(parseWorkspace(JSON.stringify(result))!), docs);
  result.journalTrades![0].review!.before = 'changed';
  const after = projectJournal(result);
  assert.deepEqual(Object.keys(after).filter(key => stableJson(after[key]) !== stableJson(docs[key])), ['journal.trades.z']);
  assert.deepEqual(before, sample());
});

test('missing collections and explicit empty lists remain distinct and other scopes remain local', () => {
  const local = sample();
  local.profile = { name: 'Me' };
  local.appearance = { theme: 'light', scale: 1 };
  local.catalogApps = [{ kind: 'custom:private', name: 'Panel', section: 'TOOLS', source: 'source' }];
  local.journalNotebook = { entries: { note: { title: 'Personal', text: 'Notes' } }, folders: [] };
  assert.deepEqual(projectJournal(initialWorkspace()), {});
  const empty = hydrateJournal(local, {});
  assert.deepEqual(empty, { ...initialWorkspace(), profile: local.profile, appearance: local.appearance,
    journalNotebook: local.journalNotebook, catalogApps: local.catalogApps });
  assert.equal(local.journalTrades?.length, 2);
  assert.deepEqual(hydrateJournal(local, { 'journal.order.trades': { ids: [] }, 'journal.range': {} }),
    { ...empty, journalTrades: [], journalDateRange: {} });
});

test('extensions, scripts, live prices and retired demo screenshots do not leak into synced content', () => {
  const original = sample();
  const state = sample();
  state.catalogApps = [{ kind: 'custom:secret', name: 'secret', section: 'TOOLS', source: 'secret' }];
  state.journalNotebook = { entries: { secret: { title: 'secret', text: 'secret' } }, folders: [] };
  for (const target of [state.journalDateRange!, state.journalTrades![0], state.journalTrades![0].review!,
    state.journalTheses![0].audit[0], state.openPositions![0], state.strategies![0].lastRun!,
    state.strategies![1].entry[0], state.journalModelBooks![0].examples[0].snapshot!.prices[0].candle!]) {
    Object.assign(target, { sourceCode: 'secret', cache: [1, 2, 3], credentials: 'secret' });
  }
  Object.assign(state.strategies![0].universe, { symbol: 'secret' });
  Object.assign(state.strategies![1].universe, { id: 'secret' });
  Object.assign(state.journalTrades![1], { currentPrice: 9999 });
  const snapshot = structuredClone(state.journalModelBooks![0].examples[0].snapshot!);
  Object.assign(snapshot, { demo: true });
  state.journalModelBooks![0].examples.push({ id: 'retired', title: 'MSFT', notes: '', tags: [], snapshot });
  assert.deepEqual(projectJournal(state), projectJournal(original));
  assert.equal(state.journalModelBooks![0].examples.length, 2);
});

test('invalid data, unknown keys and dangling relationships cannot silently replace records', () => {
  const local = sample();
  const reject = (change: (docs: WorkspaceDocuments) => void) => {
    const docs = projectJournal(local);
    change(docs);
    assert.throws(() => hydrateJournal(local, docs));
  };
  reject(docs => { docs['journal.trades.z'].shares = -1; });
  reject(docs => { docs['journal.trades.z'].id = 'a'; });
  reject(docs => { delete docs['journal.trades.z']; });
  reject(docs => { delete docs['journal.order.theses']; });
  reject(docs => { docs['journal.order.positions'].ids = ['z', 'z']; });
  reject(docs => { docs['journal.order.folders'].ids = []; delete docs['journal.folders.folder']; });
  reject(docs => { docs['journal.strategies.coded'].code = ''; });
  reject(docs => { docs['journal.strategies.manual'].code = 'plot(close)'; });
  reject(docs => { docs['journal.strategies.coded'].code = 'x'.repeat(100001); });
  reject(docs => { docs['journal.theses.idea'].audit = []; });
  reject(docs => { docs['journal.positions.z'].side = 'unknown'; });
  reject(docs => { docs['journal.books.book'].examples = [{ id: 'bad' }]; });
  reject(docs => { docs['journal.range'].from = '2026-02-30'; });
  reject(docs => { docs['journal.trades.z'].review = { ...local.journalTrades![0].review, source: 'script' }; });
  reject(docs => { docs['journal.meta'] = { version: 2 }; });
  reject(docs => { docs['journal.order.trades'].ids = ['z']; });
  reject(docs => { docs['journal.trades.ghost'] = { ...docs['journal.trades.z'], id: 'ghost' }; });
  assert.deepEqual(local, sample());
});

test('escaped legacy IDs remain unique and bad local input is refused before upload', () => {
  const local = sample();
  local.journalTrades![0].id = '/';
  local.journalTrades![1].id = '_002f';
  local.openPositions![0].id = 'posição legada'.repeat(30);
  const docs = projectJournal(local);
  assert.ok(Object.keys(docs).every(isWorkspaceKey));
  assert.deepEqual(hydrateJournal(initialWorkspace(), docs), local);
  local.journalTrades![0].id = '_002f';
  assert.throws(() => projectJournal(local));
  const invalid = sample();
  invalid.openPositions!.push(invalid.openPositions![0]);
  assert.throws(() => projectJournal(invalid));
  const legacy = 'long'.repeat(80);
  invalid.openPositions = [legacy + 'Aa', legacy + 'BB'].map(id => ({ ...local.openPositions![0], id }));
  assert.throws(() => projectJournal(invalid));
});
