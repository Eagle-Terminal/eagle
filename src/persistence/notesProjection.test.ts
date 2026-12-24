import '../../test/dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MARKET } from '../dashboard/marketData.ts';
import { initialWorkspace, parseWorkspace, type Workspace } from '../workspace.ts';
import { assertNoteOwners, hydrateNotes, MissingNoteOwnerError, projectNotes, validateNotes } from './notesProjection.ts';
import { isWorkspaceKey, stableJson } from './workspaceProtocol.ts';

function fresh() {
  const local = initialWorkspace();
  local.looseDashboards.push({ id: 'my-page', name: 'Research', bookmarked: true });
  local.assetAlerts = [{ id: 'threshold', symbol: 'AAPL', direction: 'above', price: 250 }];
  return local;
}

function example() {
  const local = fresh();
  local.journalNotebook = {
    entries: {
      zz: { title: 'Review', text: 'Notes', html: '<b>Notes</b>', rightHtml: '<i>Other</i>', rightText: 'Other',
        twoColumns: true, favorite: true, folderId: 'ideas', tags: ['OK'], template: true, pinned: true, pinOrder: 2,
        snapshot: { ticker: 'AAPL', capturedOn: '2026-03-10', prices: [
          { date: '2026-03-09', value: 120, candle: { open: 100, low: 99, high: 123 } },
        ] } },
      aa: { title: 'Plan', text: '', trashed: true, sheet: { C1: '=A1+B1' } },
    },
    folders: [{ id: 'ideas', name: 'Ideas' }],
  };
  local.looseDashboards[0].marketData = {
    ...structuredClone(DEFAULT_MARKET), notes: { AAPL: 'Legacy' }, favoriteNoteTools: ['italic', 'color'],
    noteBook: {
      entries: {
        'BRK.B': { title: 'Berkshire', text: 'Watch', folderId: 'watch', createdOn: '2026-01-02', flag: 'blue' },
        'note-1': { title: 'Level', text: 'Follow up', ticker: 'META', manualDate: true },
      },
      folders: [{ id: 'main', name: 'Main' }, { id: 'watch', name: 'Watch', parentId: 'main', color: 'blue' }],
      order: ['folder:main', 'note:note-1', 'folder:watch', 'note:BRK.B'],
    },
  };
  local.assetAlerts![0].note = 'Alert detail';
  return local;
}

const roundTrip = (state: Workspace) => JSON.parse(stableJson(projectNotes(state)));

test('notebooks, legacy market notes, tool favorites and alert notes stay ordered across JSONB round-trips', () => {
  const source = example();
  const next = hydrateNotes(fresh(), roundTrip(source));
  assert.deepEqual(next, source);
  assert.deepEqual(Object.keys(next.journalNotebook!.entries), ['zz', 'aa']);
  assert.deepEqual(parseWorkspace(JSON.stringify(next)), source);
  assert.deepEqual(projectNotes(next), projectNotes(source));
  const before = projectNotes(next);
  next.journalNotebook!.entries.aa.title = 'Revised';
  next.looseDashboards[0].marketData!.noteBook!.entries['BRK.B'].text = 'Now';
  const after = projectNotes(next);
  assert.deepEqual(Object.keys(after).filter(key => stableJson(after[key]) !== stableJson(before[key])),
    ['notes.journal.item.aa', 'notes.market.my-page.item.BRK.B']);
});

test('only explicit fields travel and changing notes leaves local data and source state untouched', () => {
  const source = example();
  const note = source.journalNotebook!.entries.zz;
  Object.assign(note, { script: 'secret' });
  Object.assign(note.snapshot!.prices[0].candle!, { api: 'secret' });
  Object.assign(source.journalNotebook!.folders[0], { token: 'secret' });
  const local = example();
  local.profile = { name: 'secret' };
  const page = local.looseDashboards[0];
  const data = page.marketData!;
  data.symbol = 'META';
  data.watchMetrics = { META: { PRICE: 12345 } };
  data.customWatchMetrics = { PRIVATE: 'secret' };
  local.catalogApps = [{ kind: 'custom:private', name: 'Private', section: 'TOOLS', source: 'secret' }];
  const before = structuredClone(local);
  assert.doesNotMatch(JSON.stringify(projectNotes(local)), /secret|12345|watchMetrics|catalogApps/);
  assert.doesNotMatch(JSON.stringify(projectNotes(source)), /secret/);
  const cleared = hydrateNotes(local, {});
  assert.deepEqual(projectNotes(cleared), {});
  assert.deepEqual(cleared.catalogApps, local.catalogApps);
  assert.deepEqual(cleared.looseDashboards[0].marketData?.watchMetrics, data.watchMetrics);
  assert.deepEqual(cleared.assetAlerts, fresh().assetAlerts);
  assert.deepEqual(local, before);
});

test('malformed sheets, dangling entries, noncanonical HTML and foreign fields are rejected before restore', () => {
  const local = example();
  const before = structuredClone(local);
  function reject(change: (docs: ReturnType<typeof roundTrip>) => void) {
    const docs = roundTrip(local);
    change(docs);
    assert.throws(() => validateNotes(docs));
    assert.throws(() => hydrateNotes(local, docs));
  }
  reject(docs => delete docs['notes.journal.item.zz']);
  reject(docs => docs['notes.journal.item.aa'].sheet.ZZ99 = 'not a cell');
  reject(docs => docs['notes.market.my-page.item.BRK.B'].folderId = 'absent');
  reject(docs => docs['notes.market.my-page'].order.push('note:no-item'));
  reject(docs => docs['notes.market.my-page'].favoriteNoteTools = ['color', 'color']);
  reject(docs => docs['notes.journal.item.zz'].html = '<img src="https://invalid.example/photo">');
  reject(docs => docs['notes.journal.item.zz'].rightHtml = '<script>alert(1)</script>');
  reject(docs => docs['notes.journal.item.zz'].snapshot.prices[0].candle.hidden = 'secret');
  reject(docs => docs['notes.alert.threshold'].note = 'x'.repeat(501));
  reject(docs => docs['notes.journal.item.orphan'] = { title: 'orphan', text: '' });
  reject(docs => docs['journal.trades'] = {});
  assert.deepEqual(local, before);
});

test('same HTML filter as the editor preserves embedded note photos and removes active content before upload', () => {
  const local = example();
  const note = local.journalNotebook!.entries.zz;
  note.html = '<b onclick="hidden()">Hello</b><script>hidden()</script><img src="data:image/png;base64,QUJD">';
  note.rightHtml = '<i>Keep</i><img src="https://invalid.example/photo">';
  const docs = roundTrip(local);
  const item = docs['notes.journal.item.zz'];
  assert.match(item.html, /^<b>Hello<\/b><img src="data:image\/png;base64,QUJD"/);
  assert.doesNotMatch(item.html, /onclick|script|hidden/);
  assert.equal(item.rightHtml, '<i>Keep</i>');
  assert.deepEqual(projectNotes(hydrateNotes(fresh(), docs)), docs);
});

test('owner references use exact IDs, never display names, including nonstandard identifiers', () => {
  const source = example();
  const docs = projectNotes(source);
  const target = fresh();
  target.looseDashboards[0].id = 'another';
  assert.doesNotThrow(() => validateNotes(docs));
  assert.throws(() => assertNoteOwners(target, docs), MissingNoteOwnerError);
  target.looseDashboards[0].id = 'my-page';
  target.assetAlerts = [];
  assert.throws(() => hydrateNotes(target, docs), MissingNoteOwnerError);
  source.looseDashboards[0].id = target.looseDashboards[0].id = '研究.á'.repeat(80);
  target.assetAlerts = structuredClone(fresh().assetAlerts);
  source.assetAlerts![0].id = target.assetAlerts![0].id = 'alert:legacy.user';
  const unusual = projectNotes(source);
  assert.ok(Object.keys(unusual).every(isWorkspaceKey));
  assert.deepEqual(hydrateNotes(target, unusual), source);
  const child = Object.keys(unusual).find(key => key.endsWith('.item.BRK.B'))!;
  unusual[child].owner = 'another';
  assert.throws(() => hydrateNotes(target, unusual));
});
