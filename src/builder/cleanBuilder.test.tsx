import { afterEach, it } from 'node:test';
import assert from 'node:assert/strict';
import { byLabel, cleanup, click, render } from '../../test/render.mjs';
import { initialWorkspace, parseWorkspace } from '../workspace.ts';
import { AppStudio } from '../dashboard/AppStudio.tsx';
import { serializeWorkspace } from '../dashboard/workspaceCompatibility.ts';
import { watchFieldNames } from '../dashboard/watchFormula.ts';
import { catalogDemand } from '../metrics/useMetrics.ts';
import { createEagle } from '../eagle/sdk.ts';
import { emptyPanelData, symbols } from './panelData.ts';
import { emptyLibrary, libraryKey, readLibrary, serializeLibrary } from './library/libraryStore.ts';
import { checkSource, initialSession, kinds, newScript, projectKey, readProjects } from './scripts.ts';

afterEach(async () => {
  await cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

const unexpected = () => { throw Error('Unexpected write or navigation'); };

it('opens an empty editor without writing private projects, publishing, or requesting market data', async t => {
  const network = t.mock.method(globalThis, 'fetch', unexpected);
  assert.deepEqual(readProjects(), []);
  const session = initialSession();
  assert.equal(session.files.length, 1);
  assert.equal(session.files[0].source, '');
  await render(<AppStudio page="builder" state={initialWorkspace()} commit={unexpected} openBuilder={unexpected}/>);
  const editor = () => byLabel('Source code') as HTMLTextAreaElement;
  assert.equal(editor().value, '');
  for (const kind of kinds) {
    await click(byLabel('New ' + kind.toLowerCase()));
    assert.equal(editor().value, '');
    assert.ok(await checkSource(newScript(kind, [])));
  }
  assert.equal(localStorage.getItem(projectKey), null);
  assert.equal(localStorage.getItem(libraryKey), null);
  assert.equal(network.mock.callCount(), 0);
});

it('opens the actual library empty and offers the path back to the Builder', async () => {
  let opened = false;
  const {container} = await render(<AppStudio page="public-library" state={initialWorkspace()}
    commit={unexpected} openBuilder={() => { opened = true; }}/>);
  assert.match(container.textContent ?? '', /No publications yet/);
  const open = [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Open Builder');
  assert.ok(open);
  await click(open);
  assert.ok(opened);
  assert.equal(localStorage.getItem(libraryKey), null);
  const empty = emptyLibrary();
  assert.deepEqual(readLibrary(serializeLibrary(empty)), empty);
});

it('lists the three saved project types privately in Public Library without publishing', async () => {
  const projects = kinds.map(type => newScript(type, [], 'close'));
  localStorage.setItem(projectKey, JSON.stringify(projects));
  let opened = false;
  const { container } = await render(<AppStudio page="public-library" state={initialWorkspace()}
    commit={unexpected} openBuilder={() => { opened = true; }}/>);
  for (const project of projects) assert.ok(byLabel('Preview ' + project.name));
  const filters = byLabel('Filter publications');
  const buttons = [...filters.querySelectorAll('button')];
  assert.deepEqual(buttons.map(button => button.textContent), ['Apps', 'Indicators', 'Metrics']);
  const rows = () => [...container.querySelectorAll('.el-publications .eb-script-row strong')].map(row => row.textContent);
  for (const [index, button] of buttons.entries()) {
    await click(button);
    assert.deepEqual(rows(), [projects[index].name]);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
  }
  await click(buttons[2]);
  assert.deepEqual(rows(), projects.map(project => project.name));
  assert.match(container.textContent!, /Private/);
  assert.equal(localStorage.getItem(libraryKey), null);
  await click(byLabel('Preview ' + projects[1].name));
  await click(byLabel('Open in Builder'));
  assert.equal(opened, true);
  assert.equal(initialSession().active, projects[1].id);
  assert.equal(localStorage.getItem(libraryKey), null);
});

it('has no seeded universe, history or templates and keeps catalog dependencies explicit', () => {
  const data = emptyPanelData();
  assert.deepEqual(data.bars, []);
  assert.deepEqual(data.feeds, []);
  assert.equal(data.symbol, '');
  const sdk = createEagle(data);
  assert.deepEqual(sdk.templates(), []);
  assert.deepEqual(sdk.universe(), []);
  const [symbol] = symbols;
  const selected = createEagle(emptyPanelData(symbol));
  assert.deepEqual(selected.universe(), [symbol]);
  assert.equal(selected.get(symbol, 'price'), null);
  assert.deepEqual([...watchFieldNames('1e-3')], []);
  assert.equal(catalogDemand(['1e-3']), false);
  assert.equal(catalogDemand(['metric:EPS']), 'profile');
});

it('keeps the existing native workspace readable without Builder data', () => {
  const state = initialWorkspace();
  assert.deepEqual(parseWorkspace(serializeWorkspace(state)), parseWorkspace(JSON.stringify(state)));
  assert.equal(readLibrary().publications.length, 0);
  assert.equal(readLibrary().installations.length, 0);
});
