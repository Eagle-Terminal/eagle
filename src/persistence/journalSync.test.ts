import '../../test/dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { pair } from '../../test/syncPair.ts';
import { initialWorkspace } from '../workspace.ts';
import { journalCodec, resolveLinkedNotes } from './journalSync.ts';
import { MissingNoteOwnerError } from './notesProjection.ts';
import { exchangeWorkspace } from './workspaceSync.ts';

const position = (id: string) => ({ id, ticker: 'AAPL', shares: 12, averagePrice: 124, side: 'long' as const });
const book = (id: string) => ({ entries: { [id]: { title: id, text: id } }, folders: [] });

for (const scenario of ['clean', 'offline layout edit', 'conflicting note']) {
  test('a linked alert replacement preserves offline edits, ' + scenario, async () => {
    const conflict = scenario === 'conflicting note';
    const offline = scenario === 'offline layout edit';
    const layout = pair(), journal = pair(journalCodec);
    const alert = { id: 'first', symbol: 'AAPL', direction: 'above' as const, price: 250, note: 'before' };
    layout.a.state.assetAlerts = [alert];
    journal.a.state = layout.a.state;
    await layout.a.run();
    await journal.a.run();
    await layout.b.run();
    journal.b.state = layout.b.state;
    await journal.b.run();
    layout.b.state = journal.b.state;
    layout.b.state.openPositions = [position('offline')];
    if (offline) layout.b.state.favoriteFlags = ['blue'];
    if (conflict) layout.b.state.assetAlerts![0].note = 'local';
    layout.a.state.assetAlerts = [{ ...alert, id: 'second', note: 'after' }];
    await layout.a.run();
    await journal.a.run();
    assert.equal((await layout.b.run()).state, 'protected');
    const raw = layout.b.read().saved;
    const replace = layout.b.replace.bind(layout.b);
    const result = await exchangeWorkspace('test', {
      read: layout.b.read.bind(layout.b), replace,
      resolveLinked: (state, expected, remote) => resolveLinkedNotes('test', state, expected, remote,
        layout.b.store, journal.b.store, journal.api, replace, raw!),
    }, layout.b.store, layout.api);
    assert.equal(result?.state, conflict ? 'linkedConflict' : offline ? 'pending' : 'synced');
    assert.equal(layout.b.state.assetAlerts![0].note, conflict ? 'local' : 'after');
    assert.deepEqual(layout.b.state.openPositions, [position('offline')]);
    if (!conflict) {
      journal.b.state = layout.b.state;
      assert.equal((await journal.b.run()).state, 'synced');
      await journal.a.run();
      assert.deepEqual(journal.a.state.openPositions, [position('offline')]);
      assert.equal((await layout.b.run()).state, 'synced');
      if (offline) {
        await layout.a.run();
        assert.deepEqual(layout.a.state.favoriteFlags, ['blue']);
      }
    }
  });
}

test('private journal has its own queue, receipt, checkpoint and last-item deletion', async () => {
  const { a, b, disconnect, history } = pair(journalCodec);
  await a.run();
  assert.equal(history.length, 0);
  a.state.openPositions = [position('first')];
  a.state.journalNotebook = book('one');
  disconnect();
  await assert.rejects(a.run(), /Disconnected/);
  assert.equal((await a.store.load()).flight?.action, 'journalWrite');
  await a.run();
  assert.equal(history.length, 1);
  assert.ok(Object.keys(history[0].changes).every(k => /^(journal|notes)\./.test(k)));
  b.state.favoriteFlags = ['red'];
  assert.equal((await b.run()).state, 'synced');
  assert.deepEqual(b.state.openPositions, a.state.openPositions);
  assert.deepEqual(b.state.favoriteFlags, ['red']);
  assert.match((await b.store.recovery())!, /red/);
  delete b.state.openPositions;
  delete b.state.journalNotebook;
  await b.run();
  await a.run();
  assert.deepEqual(journalCodec.project(a.state), journalCodec.project(initialWorkspace()));
  assert.equal(a.state.looseDashboards.at(-1)?.name, 'Desk');
  assert.equal(history.length, 2);
});

test('two browsers adding positions and notes to an empty confirmed journal converge', async () => {
  const { a, b } = pair(journalCodec);
  await a.run();
  await b.run();
  a.state.openPositions = [position('a')];
  b.state.openPositions = [position('b')];
  a.state.journalNotebook = book('one');
  b.state.journalNotebook = book('two');
  await a.run();
  assert.equal((await b.run()).state, 'synced');
  await a.run();
  assert.deepEqual(a.state.openPositions, [position('a'), position('b')]);
  assert.deepEqual(Object.keys(a.state.journalNotebook!.entries), ['one', 'two']);
  assert.deepEqual(journalCodec.project(a.state), journalCodec.project(b.state));
});

test('same-item conflicts require a fresh decision and keep independent edits', async () => {
  const { a, b, history } = pair(journalCodec);
  a.state.openPositions = [position('same')];
  await a.run();
  await b.run();
  a.state.openPositions![0].shares = 15;
  b.state.openPositions![0].shares = 16;
  b.state.journalNotebook = book('independent');
  await a.run();
  const first = await b.run();
  assert.ok(first.state === 'conflict' && !first.whole);
  a.state.openPositions![0].shares = 17;
  await a.run();
  const result = await b.run({ collision: first, choice: 'local' });
  assert.equal(result.state, 'conflict');
  assert.equal(history.length, 3);
  assert.equal((await b.run({ collision: result, choice: 'remote' })).state, 'synced');
  await a.run();
  assert.equal(b.state.openPositions![0].shares, 17);
  assert.ok(a.state.journalNotebook!.entries.independent);
  assert.match((await b.store.recovery())!, /"shares":16/);
});

test('missing note owner prevents initial overwrite and retries once its alert exists', async () => {
  const { a, b, history } = pair(journalCodec);
  const alert = { id: 'm', symbol: 'MSFT', direction: 'above' as const, price: 250 };
  a.state.assetAlerts = [{ ...alert, note: 'Private' }];
  await a.run();
  b.state.openPositions = [position('local')];
  await assert.rejects(b.run(), MissingNoteOwnerError);
  assert.equal(history.length, 1);
  assert.equal(b.state.openPositions.length, 1);
  b.state.assetAlerts = [alert];
  const prompt = await b.run();
  assert.ok(prompt.state === 'conflict' && prompt.whole);
  await b.run({ collision: prompt, choice: 'remote' });
  assert.equal(b.state.assetAlerts[0].note, 'Private');
  assert.match((await b.store.recovery())!, /"local"/);
});

test('unknown journal format and cross-scope documents cannot be applied', () => {
  const state = initialWorkspace();
  const docs = journalCodec.project(state);
  for (const extra of [{ 'journal.meta': { version: 2 } }, { navigation: {} }, { 'notes.orphan': {} }]) {
    assert.throws(() => journalCodec.hydrate(state, { ...docs, ...extra }));
  }
});
