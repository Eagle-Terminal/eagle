import assert from 'node:assert/strict';
import { afterEach, it, mock } from 'node:test';
import { byLabel, cleanup, click, dispatch, render } from '../../test/render.mjs';
import JournalGuest, { JournalGuestDashboard } from './JournalGuest.tsx';
import { JournalCollaborators } from './JournalCollaborators.tsx';
import { setAccessTokenProvider } from '../eagleFetch.ts';
import { journalShareSnapshot, validJournalShare, type JournalShare } from './journalShare.ts';

afterEach(async () => { await cleanup(); mock.restoreAll(); });

const link = '00000000-0000-4000-8000-000000000001';
const notebookPanel = { id: 'notes', kind: 'journal-notebook', x: 0, y: 0, w: 15, h: 12 };
const snapshot: JournalShare = { name: 'Client Journal', theme: 'golden-hour', panels: [notebookPanel],
  data: { notebook: [{ id: 'visible', title: 'Market review', text: 'Approved summary' }] } };

it('projects only Journal panels and explicitly selected data, omitting trashed notes', () => {
  const saved = journalShareSnapshot('Client Journal', {
    id: 'manager', folderId: 'journal', name: 'Manager dashboard', theme: 'light', bookmarked: false,
    panels: [
      { ...notebookPanel, color: 'red' },
      { ...notebookPanel, id: 'private', kind: 'watchlist' },
      { ...notebookPanel, id: 'strategy', kind: 'strategies' },
      { ...notebookPanel, id: 'results', kind: 'strategy-results' },
    ],
  }, {
    theme: 'dark', trades: [{ id: 'private', ticker: 'AAPL', side: 'long', shares: 10, entryDate: '2026-01-02', entryPrice: 100, fees: 0 }],
    notebook: { folders: [], entries: {
      visible: { title: 'Market review', text: 'Approved summary', html: '<b>HTML is not shared</b>' },
      discarded: { title: 'Discarded draft', text: 'Private', trashed: true },
    } },
  }, new Set(['notebook']));
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), { ...snapshot, theme: 'light' });
  assert.equal(validJournalShare(saved), true);
  assert.equal(validJournalShare({ ...saved, panels: [{ ...notebookPanel, kind: 'team' }] }), false);
});

it('retired links stay hidden until a manager publishes a new snapshot', async t => {
  setAccessTokenProvider(async () => 'test-only', { url: 'https://example.invalid', key: 'public' });
  t.after(() => setAccessTokenProvider(null));
  const replacement = '00000000-0000-4000-8000-000000000002';
  mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.action === 'list') return Response.json([{ id: link, name:'Client', source:'desk', fields:['notebook'], disabled:true }]);
    assert.equal(body.action, 'publish');
    assert.equal(body.share, link);
    return Response.json(replacement);
  });
  const { container } = await render(<JournalCollaborators team="team" dashboards={[
    { id:'desk', name:'Desk', folderId:null, bookmarked:false, panels:[notebookPanel] },
  ]} journal={{ theme:'dark' }} />);
  assert.equal(container.querySelector('a, input[readonly]'), null);
  const button = (label: string) => [...container.querySelectorAll('button')].find(item => item.textContent === label)!;
  await click(button('Republish'));
  const layout = container.querySelector('select')!;
  assert.equal(layout.value, '');
  assert.ok(button('Publish update').disabled);
  assert.equal(container.querySelector('input:checked'), null);
  layout.value = 'desk';
  await dispatch(layout, new window.Event('change', { bubbles: true }));
  await click(button('Publish update'));
  assert.equal(container.querySelectorAll('a').length, 1);
  assert.ok(container.querySelector('a')?.href.includes(replacement));
  assert.doesNotMatch(container.textContent!, /Link disabled/);
});

it('opens one dashboard without an account and fetches only the requested snapshot', async () => {
  const request = mock.method(globalThis, 'fetch', async () => Response.json(snapshot));
  await render(<JournalGuest config={{ url: 'https://example.invalid', key: 'public' }} link={link} />);
  const [url, options] = request.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, 'https://example.invalid/rest/v1/rpc/eagle_guest_journal');
  assert.equal(options.body, JSON.stringify({ link }));
  assert.equal(options.credentials, 'omit');
  assert.equal(new Headers(options.headers).has('Authorization'), false);
  assert.ok(byLabel('Panels for Client Journal'));
  assert.equal(document.querySelector('[aria-label="Open pages and dashboards"], [aria-label="Profile picture"], [aria-label="Alerts"]'), null);
});

it('allows visitors to add Journal apps while retaining read-only data and a restricted catalog', async () => {
  await render(<JournalGuestDashboard snapshot={snapshot} />);
  assert.equal(document.documentElement.dataset.theme, 'golden-hour');
  assert.match(byLabel('Shared entries').textContent!, /Approved summary/);
  await click(document.querySelector('button.topbar-add-apps')!);
  const catalog = byLabel('Add Apps');
  assert.deepEqual([...catalog.querySelectorAll('h2')].map(heading => heading.textContent), ['Journal']);
  assert.equal(catalog.querySelector('[aria-label="Settings"]'), null);
  assert.doesNotMatch(catalog.textContent!, /Strategies|Strategy results/);
  await click([...catalog.querySelectorAll('button')].find(button => button.textContent === 'Trades')!);
  const trades = byLabel('Trades', byLabel('Panels for Client Journal'));
  assert.equal(trades.querySelector('[aria-label="Add Trade"], [aria-label="Trade actions"]'), null);
  assert.ok(byLabel('Trade history', trades));
});
