import '../../../test/dom.mjs';
import { act, createElement } from 'react';
import { byLabel, render } from '../../../test/render.mjs';
import { AppStudio } from '../../dashboard/AppStudio.tsx';
import { setAccountStorageScope, clearAccountStorageScope } from '../../accountStorage.ts';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { newPublishDraft } from '../publishDraft.ts';
import { initialWorkspace } from '../../workspace.ts';
import { eagleLibraryFetch, setAccessTokenProvider } from '../../eagleFetch.ts';
import { fetchCatalog, hostedLibrary } from './hostedLibrary.ts';
import { emptyLibrary, libraryKey, readLibrary, serializeLibrary } from './libraryStore.ts';
import type { CommitBuilderProject } from '../../useWorkspace.ts';

const actor = crypto.randomUUID(), id = crypto.randomUUID(), other = crypto.randomUUID();
const file = { type: 'Metric', name: 'PRIVATE_NAME', source: 'PRICE / MA200', id: 'my-script', section: 'RESEARCH' } as const;
const draft = { ...newPublishDraft(file), description: 'Public', name: 'Relative price' };
const thumbnail = 'data:image/png;base64,Zm9v';
const signal = new AbortController().signal;

async function fixture(t: TestContext, author = actor, hidden = false, community = true) {
  const calls: { url: URL; method: string; body: Record<string, unknown> }[] = [];
  setAccessTokenProvider(async () => 'verified', { url: 'https://test.invalid', key: 'public' });
  t.after(() => { setAccessTokenProvider(null); localStorage.clear(); });
  const reply: Record<string, unknown[]> = {
    library_my_projects: author === actor ? [{ publication_id: id, project_key: file.id }] : [],
    library_latest: [{ publication_id: id, draft: { ...draft, protected: hidden }, revision: 1, thumbnail_path: thumbnail }],
    library_publications: [{ id, author_id: author, kind: file.type, protected: hidden }],
    library_releases: [{ publication_id: id, revision: 1, released_at: new Date().toISOString(), note: 'Initial' }],
    library_sources: [{ source: file.source }], library_publish: [{ publication_id: id, revision: 2 }],
    library_authors: [{ user_id: author, username: 'Publisher' }],
    library_comments: [{ id: 'first', publication_id: id, user_id: author, created_at: new Date().toISOString(), body: 'Hello' }],
    library_counts: [{ publication_id: id, installs: 2, stars: 4 }], library_favorites: [], library_follows: [],
  };
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    const url = new URL(String(path));
    assert.equal(url.origin, 'https://test.invalid');
    assert.equal(init?.headers.get('Authorization'), 'Bearer verified');
    assert.equal(init?.headers.get('apikey'), 'public');
    const endpoint = url.pathname.split('/').at(-1)!;
    calls.push({ url, method: init.method, body: init.body && JSON.parse(init.body) });
    assert.ok(Object.hasOwn(reply, endpoint));
    return Response.json(reply[endpoint]);
  });
  const catalog = await fetchCatalog(actor, community, signal);
  let state = initialWorkspace();
  state.looseDashboards.push({ id: 'test', name: 'Test dashboard', bookmarked: false });
  state.activeDashboardId = 'test';
  const commit: CommitBuilderProject = async (key, prepare) => {
    const change = prepare(state);
    localStorage.setItem(key, change.value);
    state = change.state;
  };
  const make = () => hostedLibrary(readLibrary(), state, commit, catalog, async () => {});
  const repository = make();
  return { calls, repository, make, item: repository.view.items[0] };
}

test('Builder loads only own links and drafts and publishes only the submitted release', async t => {
  const { calls, repository } = await fixture(t, actor, false, false);
  assert.deepEqual(calls.map(c => c.url.pathname), ['/rest/v1/rpc/library_my_projects', '/rest/v1/library_latest']);
  assert.equal(calls[1].url.searchParams.get('publication_id'), 'in.(' + id + ')');
  assert.equal(repository.published.get(file.id)?.thumbnail, thumbnail);
  await assert.rejects(repository.publish({ file, draft }), /changed/);
  const version = await repository.publish({ file, draft, expectedVersion: '1.0.0', note: 'Second', thumbnail });
  assert.equal(version, '1.0.1');
  const sent = calls.at(-1)!;
  assert.equal(sent.url.pathname, '/rest/v1/rpc/library_publish');
  assert.equal(sent.body.expected_revision, 1);
  assert.equal(sent.body.source, file.source);
  assert.ok(!JSON.stringify(sent.body).includes('PRIVATE_NAME'));
  assert.equal(localStorage.getItem(libraryKey), null);
  await assert.rejects(eagleLibraryFetch('library_sources', 'DELETE', {}));
  await assert.rejects(eagleLibraryFetch('../other', 'GET', {}));
});

test('protected publications never read source, install or copy for other members', async t => {
  const { calls, item, repository } = await fixture(t, other, true);
  assert.equal(item.source, '');
  assert.equal(item.author, 'Publisher');
  assert.equal(item.owned, false);
  const forged = { ...item, owned: true, protected: false, source: file.source };
  await assert.rejects(repository.actions.loadSource!(forged, signal), /Only the author/);
  await assert.rejects(repository.actions.install(forged, file.section), /Only the author/);
  assert.throws(() => repository.copySource(forged), /Only the author/);
  assert.throws(() => repository.originalSource(forged), /Only the author/);
  assert.equal(calls.some(c => c.url.pathname.endsWith('library_sources')), false);
  assert.equal(localStorage.getItem(libraryKey), null);
});

test('private originals remain editable by the author, with no protected copy action', async t => {
  const { item, repository } = await fixture(t, actor, true);
  await repository.actions.loadSource!(item, signal);
  assert.equal(repository.originalSource(item).id, file.id);
  assert.throws(() => repository.copySource(item), /copying/);
});

test('installation uses the selected own revision and preserves local history and unrelated keys', async t => {
  const existing = emptyLibrary();
  existing.publications.push({ author: 'Legacy', id: 'legacy-id', type: 'Metric', projectId: file.id,
    releases: [{ draft, source: 'PRICE', version: '1.0.0', note: 'Old', date: new Date().toISOString() }] });
  localStorage.setItem(libraryKey, serializeLibrary(existing));
  const { calls, item, repository, make } = await fixture(t, other);
  assert.equal(repository.view.items[1].localOnly, true);
  assert.equal(repository.published.size, 0);
  assert.equal(calls.some(c => c.url.pathname.endsWith('library_publish')), false);
  await repository.actions.loadSource!(item, signal);
  assert.equal(calls.at(-1)?.url.searchParams.get('revision'), 'eq.1');
  assert.equal(repository.copySource(item).source, file.source);
  assert.throws(() => repository.originalSource(item), /Only the author/);
  await assert.rejects(repository.actions.install({ ...item, version: '1.0.2' }, file.section), /changed/);
  await repository.actions.install({ ...item, source: 'PRICE' }, file.section);
  const record = readLibrary().installations[0];
  assert.equal(record.source, file.source);
  assert.equal(record.id, 'library-' + id);
  assert.equal(make().view.installed[id].version, '1.0.0');
  await make().actions.install(item);
  assert.deepEqual(readLibrary(), existing);
  assert.ok(!calls.some(c => c.url.pathname.endsWith('library_installs')));
});

test('community actions use the signed-in user and cannot remove another author’s comment', async t => {
  const { repository, calls, item } = await fixture(t, other);
  assert.ok(!calls.some(call => call.url.pathname.endsWith('library_comments')));
  const details = await repository.view.loadDetails!(item, signal);
  assert.equal(details.comments[0].owned, false);
  assert.equal(details.updates[0].description, 'Initial');
  assert.equal(calls.find(call => call.url.pathname.endsWith('library_comments'))?.url.searchParams.get('publication_id'), 'eq.' + id);
  await assert.rejects(repository.actions.removeComment(id, 'first'), /Only the author/);
  await repository.actions.comment(id, '  Good  ');
  assert.deepEqual(calls.at(-1)?.body, { publication_id: id, body: 'Good' });
  await repository.actions.favorite(id, true);
  assert.deepEqual(calls.at(-1)?.body, { publication_id: id });
  await repository.actions.follow(other, false);
  assert.equal(calls.at(-1)?.method, 'DELETE');
  assert.equal(calls.at(-1)?.url.searchParams.get('author_id'), 'eq.' + other);
});

test('a concurrent first publication is handled as a revision conflict even without HTTP 409', async t => {
  const { repository } = await fixture(t, other);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: '23505' }, { status: 400 }));
  await assert.rejects(repository.publish({ file, draft }), /publication changed/);
});

test('community covers load only on demand and share preview and row requests', async t => {
  const { repository, calls, item } = await fixture(t, other);
  const latest = () => calls.filter(c => c.url.pathname.endsWith('library_latest'));
  assert.equal(latest()[0].url.searchParams.get('select'), 'publication_id,revision,draft');
  const cover = repository.view.loadCover!;
  assert.deepEqual(await Promise.all([cover(item), cover(item)]), [thumbnail, thumbnail]);
  assert.equal(await cover(item), thumbnail);
  assert.equal(latest().length, 2);
  assert.equal(latest()[1].url.searchParams.get('publication_id'), 'in.(' + id + ')');
});

test('Publish waits for the author’s release index before capturing the dialog version', async t => {
  const { calls } = await fixture(t);
  setAccountStorageScope('https://test.invalid', actor);
  const ready = Promise.withResolvers<string>();
  setAccessTokenProvider(() => ready.promise, { url: 'https://test.invalid', key: 'public' });
  const unexpected = () => { throw Error('Should not save'); };
  const page = await render(createElement(AppStudio, { page: 'builder',
    state: initialWorkspace(), commit: unexpected, openBuilder: unexpected }));
  try {
    const publish = () => page.container.querySelector<HTMLButtonElement>('.eb-publish')!;
    assert.ok(publish().disabled);
    await act(async () => { ready.resolve('verified'); });
    assert.equal(publish().disabled, false);
    assert.equal(calls.at(-1)?.url.pathname, '/rest/v1/library_latest');
    assert.ok(!calls.some(call => call.url.pathname.endsWith('library_publish')));
  } finally {
    await page.unmount();
    clearAccountStorageScope();
    sessionStorage.clear();
  }
});

test('authenticated Studio renders remote releases without installing scripts or modifying local data', async t => {
  setAccountStorageScope('https://test.invalid', actor);
  const { calls } = await fixture(t);
  calls.length = 0;
  const unexpected = () => { throw Error('Should not install or open a script'); };
  const page = await render(createElement(AppStudio, { page: 'public-library',
    state: initialWorkspace(), commit: unexpected, openBuilder: unexpected }));
  try {
    assert.match(page.container.textContent!, /Relative price/);
    assert.ok(!(byLabel('Edit original') as HTMLButtonElement).disabled);
    assert.ok(!(byLabel('Add to Screener') as HTMLButtonElement).disabled);
    assert.equal(calls.filter(c => c.url.pathname.endsWith('library_sources')).length, 1);
    assert.equal(localStorage.length, 0);
  } finally {
    await page.unmount();
    clearAccountStorageScope();
  }
});
