import { allByLabel, byLabel, click, cleanup, dataTransfer, dispatch, dragEvent, key, pointer, render, setBox } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { App } from '../App.tsx';
import { initialWorkspace } from '../workspace.ts';
import { DEMO_MARKET, watchSymbolsFor } from './marketData.ts';
import { APP_CATALOG } from './catalog.ts';
import type { DashboardPanel, Workspace } from '../workspace.ts';

// Grade de 1080 px: 30 px por coluna. Sem medir a área visível (jsdom), o passo vertical é de 28 px.
const storageKey = 'eagle.workspace.v1';

const dashboardId = 'grid-test';

function seed(panels?: DashboardPanel[]) {
  const dashboard = { id: dashboardId, name: 'Grid Test', bookmarked: false, ...(panels ? { panels } : {}) };
  const initial = initialWorkspace();
  const state: Workspace = { ...initial, looseDashboards: [...initial.looseDashboards, dashboard], activeDashboardId: dashboard.id };
  localStorage.setItem(storageKey, JSON.stringify(state));
}

function savedPanels() {
  const state = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
  return state.looseDashboards.find(dashboard => dashboard.id === dashboardId)!.panels;
}

async function open() {
  await render(<App />);
  const grid = byLabel('Painéis de Grid Test');
  setBox(grid, 1080, 1012);
  return grid;
}

function catalog() {
  return document.getElementById('apps-catalog')!;
}

function category(name: string) {
  return [...catalog().querySelectorAll<HTMLButtonElement>('.apps-section-heading button')].find(button => button.textContent === name)!;
}

async function catalogItem(name: string) {
  const section = category(APP_CATALOG.find(app => app.name === name)!.section);
  if (section.getAttribute('aria-expanded') !== 'true') await click(section);
  return [...catalog().querySelectorAll<HTMLButtonElement>('.apps-catalog-item')].find(item => item.textContent === name)!;
}
const panelsIn = (grid: Element) => grid.querySelectorAll('.grid-panel');

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('grade do dashboard no Eagle', () => {
  it('aplica preferências nessa página ou em todos os dashboards, sem regravar a geometria', async () => {
    const original = [{ id: 'chart', kind: 'chart', x: 1, y: 1, w: 8, h: 8 }];
    seed(original);
    const grid = await open();
    await click(allByLabel('Add Apps')[0]);
    const gear = byLabel('Settings', catalog());
    async function choose(group: string, option: string, scope: string) {
      await click(gear);
      await click(keylessButton(group, byLabel('Add Apps settings', catalog())));
      await click(keylessButton(option, byLabel(group, catalog())));
      await click(keylessButton(scope, byLabel('Aplicar configuração', catalog())));
    }
    await choose('Caixas', 'Caixas unidas', 'Somente nesta página');
    assert.equal(grid.getAttribute('data-joined'), 'true');
    assert.equal(grid.querySelector('.grid-panel-resize'), null);
    await click(byLabel('Options for Chart', grid));
    assert.doesNotMatch(byLabel('Actions for Chart', grid).textContent!, /Delete/);
    await click(byLabel('Options for Chart', grid));
    await click(await catalogItem('Watchlist'));
    assert.equal(panelsIn(grid).length, 1);
    await choose('Limite da página', 'Permitir rolagem vertical', 'Todas as páginas');
    assert.equal(grid.parentElement?.getAttribute('data-scroll'), 'true');
    await choose('Widgets', 'Relógio', 'Todas as páginas');
    assert.ok(byLabel('Relógio'));
    await choose('Caixas', 'Caixas separadas', 'Todas as páginas');
    assert.equal(grid.hasAttribute('data-joined'), false);
    assert.deepEqual(savedPanels(), original);
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.deepEqual(saved.dashboardDefaults, { verticalScroll: true, clock: true, joined: false });
    assert.equal(saved.looseDashboards.find(dashboard => dashboard.id === dashboardId)?.preferences, undefined);
  });

  it('abre as quatro seções de Settings pelo perfil e mostra Settings no menu do Eagle durante a visita', async () => {
    seed();
    await open();
    await click(byLabel('Foto de perfil'));
    const profile = document.getElementById('topbar-dropdown')!;
    assert.deepEqual([...profile.querySelectorAll('button')].map(item => item.textContent), ['Perfil', 'Assinatura', 'Tell a friend', 'Themes']);
    await click(keylessButton('Themes', profile));
    const settings = document.querySelector('.settings-page')!;
    assert.equal(settings.querySelector('section')?.getAttribute('aria-label'), 'Themes');
    await click(keylessButton('Perfil', settings));
    assert.equal(settings.querySelector('section')?.getAttribute('aria-label'), 'Perfil');
    await click(byLabel('Abrir páginas e dashboards'));
    const workspaceMenu = document.getElementById('workspace-dropdown')!;
    assert.ok(keylessButton('Settings', workspaceMenu));
    await click(keylessButton('Home', workspaceMenu));
    assert.equal(document.querySelector('.settings-page'), null);
    await click(byLabel('Alertas'));
    await click(byLabel('Configurações de alertas'));
    assert.ok(byLabel('Widgets'));
  });

  it('começa vazia e cada clique no catálogo cria exatamente um painel, gravado na hora', async () => {
    seed();
    const grid = await open();
    assert.equal(panelsIn(grid).length, 0);
    const [toolbar, empty] = allByLabel('Add Apps');
    assert.ok(toolbar.closest('.topbar') && grid.contains(empty));

    await click(empty);
    assert.equal(empty.getAttribute('aria-expanded'), 'true');
    await click(await catalogItem('Chart'));
    assert.ok(catalog());
    assert.equal(panelsIn(grid).length, 1);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);

    await click(await catalogItem('Watchlist'));
    assert.equal(panelsIn(grid).length, 2);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart' }, { kind: 'watchlist', x: 8, y: 0, w: 6, h: 8 }]);
  });

  it('a busca abre resultados e abas personalizadas podem ser excluídas pelo menu de ações', async () => {
    seed();
    let grid = await open();
    await click(allByLabel('Add Apps')[0]);
    assert.ok([...catalog().querySelectorAll('.apps-section-heading button')].every(button =>
      button.getAttribute('aria-expanded') === 'true'));
    await click(category('CORE'));
    assert.equal(category('CORE').getAttribute('aria-expanded'), 'false');
    const search = document.getElementById('apps-search') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(search, 'watch');
    await dispatch(search, new window.Event('input', { bubbles: true }));
    assert.equal(category('CORE').getAttribute('aria-expanded'), 'true');
    assert.equal(category('TOOLS'), undefined);

    const settings = byLabel('Settings', catalog());
    assert.equal(settings.parentElement?.className, 'search-row');
    assert.equal(catalog().querySelector('.apps-create-button'), null);
    assert.equal(allByLabel('Criar caixa', catalog()).length, 0);
    await click(settings);
    await click(byLabel('Add Apps settings', catalog()).querySelector('[role=menuitem]'));
    assert.equal(allByLabel('Add Apps settings', catalog()).length, 0);
    assert.equal(byLabel('Criar caixa', catalog()).previousElementSibling?.className, 'search-row');
    const name = byLabel('Nome da aba') as HTMLInputElement;
    setValue.call(name, 'Mapa de opções');
    await dispatch(name, new window.Event('input', { bubbles: true }));
    const section = byLabel('Seção da aba') as HTMLSelectElement;
    section.value = 'RESEARCH';
    await dispatch(section, new window.Event('change', { bubbles: true }));
    await click(byLabel('Criar caixa').querySelector('button[type=submit]'));
    assert.equal(category('RESEARCH').getAttribute('aria-expanded'), 'true');
    const added = [...catalog().querySelectorAll<HTMLButtonElement>('.apps-catalog-item')].find(item => item.textContent === 'Mapa de opções')!;
    await click(added);
    assert.equal(panelsIn(grid)[0].getAttribute('aria-label'), 'Mapa de opções');

    await cleanup();
    grid = await open();
    assert.equal(panelsIn(grid)[0].getAttribute('aria-label'), 'Mapa de opções');

    await click(allByLabel('Add Apps')[0]);
    await catalogItem('Watchlist');
    assert.equal(allByLabel('Opções de Watchlist').length, 0);
    if (category('RESEARCH').getAttribute('aria-expanded') === 'true') await click(category('RESEARCH'));
    const freshSearch = document.getElementById('apps-search') as HTMLInputElement;
    setValue.call(freshSearch, 'research opcoes');
    await dispatch(freshSearch, new window.Event('input', { bubbles: true }));
    assert.equal(category('RESEARCH').getAttribute('aria-expanded'), 'true');
    assert.equal(category('CORE'), undefined);
    const options = byLabel('Opções de Mapa de opções');
    await click(options);
    const actions = () => byLabel('Ações de Mapa de opções').querySelector('[role=menuitem]');
    await click(actions());
    const confirmation = () => byLabel('Excluir Mapa de opções');
    await click(confirmation().querySelector('button[type=button]'));
    assert.equal(document.activeElement, options);
    assert.equal(panelsIn(grid).length, 1);

    await click(options);
    await click(actions());
    await click(confirmation().querySelector('button[type=submit]'));
    assert.equal(allByLabel('Opções de Mapa de opções').length, 0);
    assert.equal(panelsIn(grid).length, 0);
    assert.deepEqual(savedPanels(), []);
    assert.deepEqual((JSON.parse(localStorage.getItem(storageKey)!) as Workspace).catalogApps, []);
  });

  it('move abas, salva atalhos em Favorites e restaura as seções abertas', async () => {
    seed();
    await open();
    await click(allByLabel('Add Apps')[0]);
    const sections = [...catalog().querySelectorAll('.apps-section-heading button')];
    assert.deepEqual(sections.map(button => button.textContent), ['FAVORITES', 'CORE', 'VISUALIZATIONS', 'RESEARCH', 'JOURNAL', 'TOOLS']);
    assert.ok(sections.every(button => button.getAttribute('aria-expanded') === 'true'));

    const item = (section: string, name: string) => [...category(section).closest('section')!.querySelectorAll('.apps-catalog-item')]
      .find(button => button.textContent === name);
    async function move(from: string, to: string, name: string) {
      const source = item(from, name)!;
      const target = category(to);
      const transfer = dataTransfer();
      await dispatch(source, dragEvent('dragstart', transfer));
      const over = dragEvent('dragover', transfer);
      await dispatch(target, over);
      assert.ok(over.defaultPrevented);
      await dispatch(target, dragEvent('drop', transfer));
      await dispatch(source, dragEvent('dragend', transfer));
    }

    await move('VISUALIZATIONS', 'RESEARCH', 'Chart');
    assert.ok(item('RESEARCH', 'Chart'));
    assert.equal(item('VISUALIZATIONS', 'Chart'), undefined);
    await move('CORE', 'FAVORITES', 'Watchlist');
    assert.ok(item('FAVORITES', 'Watchlist'));
    assert.ok(item('CORE', 'Watchlist'));
    assert.equal(savedPanels(), undefined);

    await click(category('FAVORITES'));
    await click(category('TOOLS'));
    await click(allByLabel('Add Apps')[0]);
    await click(allByLabel('Add Apps')[0]);
    assert.equal(category('FAVORITES').getAttribute('aria-expanded'), 'false');
    assert.equal(category('TOOLS').getAttribute('aria-expanded'), 'false');

    await cleanup();
    await open();
    await click(allByLabel('Add Apps')[0]);
    assert.equal(category('FAVORITES').getAttribute('aria-expanded'), 'false');
    assert.equal(category('TOOLS').getAttribute('aria-expanded'), 'false');
    assert.ok(item('RESEARCH', 'Chart'));
    await click(category('FAVORITES'));
    assert.ok(item('FAVORITES', 'Watchlist'));
    await move('FAVORITES', 'JOURNAL', 'Watchlist');
    assert.ok(item('JOURNAL', 'Watchlist'));
    assert.equal(item('FAVORITES', 'Watchlist'), undefined);
    assert.equal(item('CORE', 'Watchlist'), undefined);
  });

  it('reordena abas acima ou abaixo de outra na mesma categoria e salva a ordem', async () => {
    seed();
    const workspace = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    workspace.catalogApps = [
      { kind: 'custom:seasonality', name: 'Sazonalidade', section: 'CORE' },
      { kind: 'custom:sentiment', name: 'Sentimento', section: 'CORE' },
    ];
    localStorage.setItem(storageKey, JSON.stringify(workspace));
    await open();
    await click(allByLabel('Add Apps')[0]);
    const items = () => [...category('CORE').closest('section')!.querySelectorAll('.apps-catalog-item')];
    const names = () => items().map(button => button.textContent);

    async function moveSentiment(targetName: string, side: 'before' | 'after') {
      const source = items().find(button => button.textContent === 'Sentimento')!;
      const target = items().find(button => button.textContent === targetName)!.closest('.dashboard-row')!;
      setBox(target, 200, 20);
      const y = side === 'before' ? 3 : 16;
      const transfer = dataTransfer();
      await dispatch(source, dragEvent('dragstart', transfer));
      const over = dragEvent('dragover', transfer, 5, y);
      await dispatch(target, over);
      assert.ok(over.defaultPrevented);
      assert.equal(target.getAttribute('data-catalog-insertion'), side);
      await dispatch(target, dragEvent('drop', transfer, 5, y));
      assert.equal(target.getAttribute('data-catalog-insertion'), null);
    }

    assert.deepEqual(names(), ['Watchlist', 'Sazonalidade', 'Sentimento']);
    await moveSentiment('Sazonalidade', 'before');
    assert.deepEqual(names(), ['Watchlist', 'Sentimento', 'Sazonalidade']);
    await moveSentiment('Watchlist', 'before');
    assert.deepEqual(names(), ['Sentimento', 'Watchlist', 'Sazonalidade']);
    await moveSentiment('Watchlist', 'after');
    assert.deepEqual(names(), ['Watchlist', 'Sentimento', 'Sazonalidade']);
    assert.equal(savedPanels(), undefined);

    await cleanup();
    await open();
    await click(allByLabel('Add Apps')[0]);
    assert.deepEqual(names(), ['Watchlist', 'Sentimento', 'Sazonalidade']);
  });

  it('Alertas e Perfil abrem caixas compactas independentes do Add Apps', async () => {
    seed();
    await open();
    await click(allByLabel('Add Apps')[0]);
    await click(byLabel('Alertas'));
    const dropdown = () => document.getElementById('topbar-dropdown');
    assert.equal(dropdown()?.querySelector('h2')?.textContent, 'Alertas');
    assert.ok(catalog());
    await click(byLabel('Foto de perfil'));
    assert.equal(dropdown()?.querySelector('h2')?.textContent, 'Perfil');
    await key(dropdown(), 'Escape');
    assert.equal(dropdown(), null);
    assert.ok(catalog());
  });

  it('arrastar do catálogo mostra a prévia e cria um painel ao soltar num destino válido', async () => {
    seed();
    const grid = await open();
    await click(allByLabel('Add Apps')[0]);
    const transfer = dataTransfer();
    const item = await catalogItem('Alerts');
    await dispatch(item, dragEvent('dragstart', transfer));
    await dispatch(grid, dragEvent('dragover', transfer, 540, 280));
    assert.equal(grid.getAttribute('data-gesture'), 'add');
    assert.equal(grid.querySelector('.grid-preview')?.hasAttribute('data-invalid'), false);
    assert.equal(savedPanels(), undefined);

    await dispatch(grid, dragEvent('drop', transfer, 540, 280));
    transfer.dropEffect = 'copy';
    await dispatch(item, dragEvent('dragend', transfer));
    assert.equal(panelsIn(grid).length, 1);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'alerts', x: 15, y: 7, w: 6, h: 6 }]);
    assert.ok(catalog());
  });

  it('soltar do catálogo num destino inválido não cria painel', async () => {
    const full = { id: 'full', kind: 'chart', x: 0, y: 0, w: 36, h: 36 };
    seed([full]);
    const grid = await open();
    await click(allByLabel('Add Apps')[0]);
    const transfer = dataTransfer();
    await dispatch(await catalogItem('Chart'), dragEvent('dragstart', transfer));
    await dispatch(grid, dragEvent('dragover', transfer, 540, 280));
    assert.ok(grid.querySelector('.grid-preview[data-invalid]'));
    await dispatch(grid, dragEvent('drop', transfer, 540, 280));
    assert.deepEqual(savedPanels(), [full]);
  });

  it('abre as ações em inglês e movimenta apenas pelo espaço livre do cabeçalho', async t => {
    const chart = { id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 };
    seed([chart]);
    let grid = await open();
    const panel = byLabel('Chart', grid);
    const title = panel.querySelector('h2')!;
    const move = byLabel('Move Chart', panel);
    assert.equal(move.textContent, '');
    assert.equal(panel.querySelector('.grid-panel-grip, .grid-panel-remove'), null);

    await pointer(title, 'pointerdown', 10, 10);
    await pointer(title, 'pointermove', 80, 10);
    await pointer(title, 'pointerup', 80, 10);
    assert.deepEqual(savedPanels(), [chart]);

    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 70, 10);
    await pointer(move, 'pointerup', 70, 10);
    assert.deepEqual(savedPanels(), [{ ...chart, x: 2 }]);

    async function action(title: string, label: string) {
      await click(byLabel(`Options for ${title}`));
      const items = [...byLabel(`Actions for ${title}`).querySelectorAll('[role=menuitem]')];
      assert.deepEqual(items.map(item => item.textContent?.trim()), ['Pop up', 'Settings', 'Tamanho', 'Delete']);
      return items.find(item => item.textContent?.trim() === label)!;
    }

    const popupDocument = document.implementation.createHTMLDocument();
    const popUp = t.mock.method(window, 'open', () => ({ document: popupDocument, opener: window }));
    await click(await action('Chart', 'Pop up'));
    assert.equal(popUp.mock.callCount(), 1);
    assert.equal(popupDocument.title, 'Chart');
    assert.equal(popupDocument.querySelector('p')?.textContent, 'Chart em construção');

    await click(await action('Chart', 'Settings'));
    const name = byLabel('Panel name') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(name, 'Market Chart');
    await dispatch(name, new window.Event('input', { bubbles: true }));
    await click(byLabel('Settings').querySelector('button[type=submit]'));
    assert.equal(savedPanels()?.[0].title, 'Market Chart');

    await cleanup();
    grid = await open();
    assert.equal(byLabel('Market Chart', grid).querySelector('h2')?.textContent, 'Market Chart');

    await click(await action('Market Chart', 'Delete'));
    assert.equal(panelsIn(grid).length, 0);
    assert.deepEqual(savedPanels(), []);
  });

  it('move e redimensiona sem remontar o conteúdo; Esc preserva a disposição salva', async () => {
    const chart = { id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 };
    const list = { id: 'list', kind: 'watchlist', x: 8, y: 0, w: 6, h: 8 };
    seed([chart, list]);
    const grid = await open();
    const saved = localStorage.getItem(storageKey);
    const content = byLabel('Chart', grid).querySelector('.grid-panel-placeholder');
    const move = byLabel('Move Chart');

    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 10 + 30 * 8, 10);
    assert.equal(byLabel('Watchlist', grid).getAttribute('data-state'), 'displaced');
    await pointer(move, 'pointermove', 10 + 30 * 20, 10);
    assert.equal(byLabel('Watchlist', grid).hasAttribute('data-state'), false);
    await key(move, 'Escape');
    await pointer(move, 'pointerup', 10 + 30 * 20, 10);
    assert.equal(localStorage.getItem(storageKey), saved);

    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 10 + 30 * 20, 10 + 28 * 4);
    assert.equal(byLabel('Chart', grid).querySelector('.grid-panel-placeholder'), content);
    await pointer(move, 'pointerup', 10 + 30 * 20, 10 + 28 * 4);
    assert.deepEqual(savedPanels(), [{ ...chart, x: 20, y: 4 }, list]);

    const edge = byLabel('Redimensionar Watchlist pela borda direita');
    await pointer(edge, 'pointerdown', 420, 100);
    await pointer(edge, 'pointermove', 420 + 30 * 2, 100);
    await pointer(edge, 'pointerup', 420 + 30 * 2, 100);
    const corner = byLabel('Redimensionar Watchlist pelo canto inferior direito');
    await pointer(corner, 'pointerdown', 480, 220);
    await pointer(corner, 'pointermove', 480 + 30 * 2, 220 + 28 * 3);
    await pointer(corner, 'pointerup', 480 + 30 * 2, 220 + 28 * 3);
    assert.deepEqual(savedPanels(), [{ ...chart, x: 20, y: 4 }, { ...list, w: 10, h: 11 }]);
    assert.equal(byLabel('Chart', grid).querySelector('.grid-panel-placeholder'), content);
  });

  it('soltar um movimento sem espaço para o vizinho não grava', async () => {
    // A lista alta não cabe em nenhuma outra coluna livre, então a prévia fica inválida.
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }, { id: 'list', kind: 'watchlist', x: 8, y: 0, w: 6, h: 36 },
      { id: 'alerts', kind: 'alerts', x: 14, y: 0, w: 22, h: 36 }]);
    const grid = await open();
    const saved = localStorage.getItem(storageKey);
    const move = byLabel('Move Chart');
    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 10 + 30 * 3, 10);
    assert.ok(grid.querySelector('.grid-preview[data-invalid]'));
    assert.equal(byLabel('Watchlist', grid).hasAttribute('data-state'), false);
    await pointer(move, 'pointerup', 10 + 30 * 3, 10);
    assert.equal(localStorage.getItem(storageKey), saved);
    assert.equal(grid.querySelector('.grid-preview'), null);
  });

  it('recarregar restaura os painéis, as posições e os tamanhos na mesma aba', async () => {
    seed();
    let grid = await open();
    await click(allByLabel('Add Apps')[1]);
    await click(await catalogItem('Chart'));
    await click(await catalogItem('Alerts'));
    const corner = byLabel('Redimensionar Chart pelo canto inferior direito');
    await pointer(corner, 'pointerdown', 230, 210);
    await pointer(corner, 'pointermove', 230 + 30 * 4, 210 + 28 * 2);
    await pointer(corner, 'pointerup', 230 + 30 * 4, 210 + 28 * 2);
    const styles = () => [...panelsIn(grid)].map(panel => [panel.getAttribute('aria-label'), (panel as HTMLElement).style.cssText]);
    const before = styles();
    assert.equal(before.length, 2);

    await cleanup();
    grid = await open();
    assert.deepEqual(styles(), before);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart', x: 0, y: 0, w: 12, h: 10 }, { kind: 'alerts', x: 12, y: 0, w: 6, h: 6 }]);
  });
});

describe('painéis de Markets', () => {
  it('abre Markets com quatro caixas, lista apps e guarda pastas, ativos e notas', async () => {
    const view = await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    const folder = document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!;
    await click(folder);
    const grid = byLabel('Painéis de Markets');
    assert.deepEqual([...panelsIn(grid)].map(panel => panel.getAttribute('aria-label')), ['Metrics', 'Notes', 'Chart', 'Watchlist']);

    await click(keylessButton('ORBX', grid));
    assert.equal(byLabel('Metrics', grid).querySelector('footer'), null);
    assert.match(byLabel('Chart', grid).textContent!, /ORBX · Gráfico em breve/);
    const notesPanel = byLabel('Notes', grid);
    assert.equal(notesPanel.querySelector('[contenteditable]'), null);
    await click(keylessButton('Current', notesPanel));
    const note = byLabel('Anotações deste ativo', grid);
    note.textContent = 'Nota de teste';
    await dispatch(note, new window.Event('input', { bubbles: true }));
    for (const name of ['All', 'Current', 'General', 'Tale of tape', 'Checklist']) assert.ok(keylessButton(name, notesPanel));
    await enterValue(byLabel('Título da nota', notesPanel), 'Nota de abertura');
    await click(keylessButton('All', notesPanel));
    assert.equal(notesPanel.querySelector('[contenteditable]'), null);
    await click(byLabel('Opções da nota ORBX · Nota de abertura', notesPanel));
    await click(keylessButton('Adicionar aos Favorites', byLabel('Opções da nota', notesPanel)));
    const noteFavorite = keylessButton('ORBX · Nota de abertura', byLabel('Favorites', notesPanel));
    await dispatch(noteFavorite, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Excluir', byLabel('Opções do favorito', notesPanel)));
    assert.doesNotMatch(byLabel('Favorites', notesPanel).textContent!, /Nota de abertura/);
    await click(keylessButton('New folder', notesPanel));
    await enterValue(byLabel('Nome da pasta de notas', notesPanel), 'Pesquisa de notas');
    await click(keylessButton('Salvar', byLabel('Criar pasta de notas', notesPanel)));
    await click(byLabel('Opções da nota ORBX · Nota de abertura', notesPanel));
    await click(keylessButton('Mover para pasta', byLabel('Opções da nota', notesPanel)));
    const noteFolder = byLabel('Pasta da nota', notesPanel) as HTMLSelectElement;
    await enterValue(noteFolder, noteFolder.options[1].value);
    await click(keylessButton('Salvar', byLabel('Mover nota para pasta', notesPanel)));
    const folderOptions = byLabel('Opções da pasta Pesquisa de notas', notesPanel);
    await click(folderOptions.previousElementSibling!);
    const noteList = byLabel('Todas as notas', notesPanel);
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 1);
    await chooseNoteDate(notesPanel);
    const dateFilter = byLabel('Data da nota', notesPanel) as HTMLInputElement;
    const todayForNotes = dateFilter.value;
    assert.match(todayForNotes, /^\d{4}-\d{2}-\d{2}$/);
    await enterValue(dateFilter, '2000-01-01');
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 0);
    await enterValue(dateFilter, todayForNotes);
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 1);
    await enterValue(dateFilter, '');
    await click(keylessButton('All', notesPanel));
    await click(byLabel('Bandeira da nota ORBX · Nota de abertura', notesPanel));
    await click(byLabel('Vermelho', byLabel('Cor da bandeira da nota', notesPanel)));
    await click(byLabel('Filtrar por cor da bandeira', notesPanel));
    await click(byLabel('Vermelho', byLabel('Filtro de cores das notas', notesPanel)));
    const row = noteList.querySelector('.market-note-row')!;
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 1);
    assert.equal(row.lastElementChild?.getAttribute('aria-label'), 'Opções da nota ORBX · Nota de abertura');
    await click(byLabel('Filtrar por cor da bandeira', notesPanel));
    const flagsMenu = byLabel('Filtro de cores das notas', notesPanel);
    assert.doesNotMatch(flagsMenu.textContent!, /Todas as cores/);
    await click(keylessButton('Todas as notas', flagsMenu));
    assert.equal(byLabel('Filtrar por cor da bandeira', notesPanel).getAttribute('data-flag'), null);
    await click(folderOptions);
    const folderMenu = byLabel('Opções da pasta', notesPanel);
    await click(keylessButton('Renomear pasta', folderMenu));
    await enterValue(byLabel('Nome da pasta de notas', notesPanel), 'Pesquisa');
    await click(keylessButton('Salvar', byLabel('Renomear pasta de notas', notesPanel)));
    await click(byLabel('Opções da pasta Pesquisa', notesPanel));
    await click(keylessButton('Adicionar aos Favorites', byLabel('Opções da pasta', notesPanel)));
    assert.match(byLabel('Favorites', notesPanel).textContent!, /📁Pesquisa/);
    await click(keylessButton('New folder', notesPanel));
    await enterValue(byLabel('Nome da pasta de notas', notesPanel), 'Arquivo');
    await click(keylessButton('Salvar', byLabel('Criar pasta de notas', notesPanel)));
    await click(byLabel('Opções da pasta Pesquisa', notesPanel));
    await click(keylessButton('Mover para pasta', byLabel('Opções da pasta', notesPanel)));
    const parent = byLabel('Pasta de destino', notesPanel) as HTMLSelectElement;
    assert.deepEqual([...parent.options].map(item => item.text), ['Sem pasta', 'Arquivo']);
    await enterValue(parent, parent.options[1].value);
    await click(keylessButton('Salvar', byLabel('Mover pasta de notas', notesPanel)));
    const movedFolder = byLabel('Opções da pasta Pesquisa', notesPanel).closest('.market-note-branch')!;
    assert.equal(movedFolder.parentElement?.querySelector('button')?.textContent, '📁Arquivo');
    const fundamentals = byLabel('Metrics', grid);
    await click(byLabel('Perfil da empresa', fundamentals));
    assert.match(byLabel('Informações da empresa', fundamentals).textContent!, /satélites/);
    await click(keylessButton('CEO', fundamentals));
    assert.match(byLabel('Informações da empresa', fundamentals).textContent!, /Clara Mendes/);
    setBox(fundamentals, 220, 400);
    await click(keylessButton('Customize', fundamentals));
    const customizeMenu = byLabel('Customize Metrics', fundamentals) as HTMLDivElement;
    assert.match(customizeMenu.style.maxHeight, /200px/);
    const searchMetrics = byLabel('Buscar métricas', customizeMenu);
    assert.equal(document.activeElement, searchMetrics);
    assert.ok(customizeMenu.firstElementChild?.contains(searchMetrics));
    assert.ok(customizeMenu.lastElementChild?.classList.contains('action-menu-scroll'));
    await enterValue(searchMetrics, ' eps rating ');
    assert.deepEqual([...customizeMenu.querySelectorAll('[role="menuitemcheckbox"]')].map(button => button.textContent), ['EPS Rating']);
    await click(keylessButton('EPS Rating', customizeMenu));
    assert.ok(!fundamentals.querySelector('dt[title="EPS Rating"]'));
    assert.equal(keylessButton('EPS Rating', customizeMenu).getAttribute('aria-checked'), 'false');
    await key(searchMetrics, 'Escape');
    await click(keylessButton('Customize', fundamentals));
    const groups = byLabel('Customize Metrics', fundamentals);
    const results = groups.querySelector('[role="group"][aria-label="Resultados"]')!;
    await click(results.querySelector('button')!);
    await click(keylessButton('Anual', results));
    assert.ok(byLabel('Resultados anuais', fundamentals));
    await click(keylessButton('Quarter', results));
    assert.ok(byLabel('Resultados trimestrais', fundamentals));
    await key(byLabel('Buscar métricas', groups), 'Escape');

    assert.ok(keylessButton('Favorites', grid));
    for (const name of ['S&P500', 'Nasdaq', 'Dow Jones']) assert.equal(byLabel(`0 ativos em ${name}`, grid).textContent, '0');
    assert.equal(document.querySelector('.topbar-add-apps span')?.textContent, 'Apps');
    assert.ok(!grid.textContent?.includes('Minhas watchlists'));
    assert.ok(!grid.textContent?.includes('ativos · Dados fictícios'));
    await click(byLabel('Criar pasta ou watchlist', grid));
    await click(keylessButton('Criar folder', grid));
    await enterValue(byLabel('Nome', grid), 'Pesquisa');
    await click(keylessButton('Salvar', byLabel('Configurar Watchlist', grid)));
    await click(byLabel('Criar pasta ou watchlist', grid));
    await click(keylessButton('Criar watchlist', grid));
    const destination = byLabel('Pasta da Watchlist', grid) as HTMLSelectElement;
    const researchOption = [...destination.options].find(item => item.text === 'Pesquisa')!;
    assert.ok(researchOption);
    await enterValue(destination, researchOption.value);
    await enterValue(byLabel('Nome', grid), 'Novas ideias');
    await click(keylessButton('Salvar', byLabel('Configurar Watchlist', grid)));
    await click(byLabel('Adicionar ativo', grid));
    await enterValue(byLabel('Ticker', grid), 'ORBX');
    await click(keylessButton('Adicionar', grid));
    await enterValue(byLabel('Buscar ativos', grid), 'inexistente');
    assert.ok(grid.textContent?.includes('Nenhum ativo encontrado.'));
    await enterValue(byLabel('Buscar ativos', grid), '');
    const favorites = keylessButton('Favorites', grid).closest('.market-tree-row')!;
    const research = keylessButton('Pesquisa', grid).closest('.market-tree-row')!;
    const universe = keylessButton('Universe', grid).closest('.market-tree-row')!;
    await moveWatchElement(research, universe, -10, -10);
    await moveWatchElement(favorites, research, 10, 10);
    assert.deepEqual([...grid.querySelectorAll('.market-tree-name')].map(item => item.lastChild?.textContent), [
      'Pesquisa', 'Novas ideias', 'Favorites', 'Universe', 'S&P500', 'Nasdaq', 'Dow Jones', 'My watchlists',
    ]);
    await click(keylessButton('Favorites', grid));
    await click(byLabel('Adicionar coluna', grid));
    await click(keylessButton('EPS', grid));
    const table = byLabel('Ativos da Watchlist', grid);
    const eps = table.querySelector('thead [data-column="EPS"]')!;
    const ticker = table.querySelector('thead [data-column="Ticker"]')!;
    await moveWatchElement(eps.querySelector('.market-column-label')!, ticker, -10, -10);
    await key(byLabel('Redimensionar coluna EPS', grid), 'ArrowRight');
    await moveWatchElement(keylessButton('NRTX', table).closest('tr')!, keylessButton('ORBX', table).closest('tr')!, -10, -10);

    await click(byLabel('Add Apps', document.querySelector('.topbar')!));
    for (const app of ['Metrics', 'Notes', 'Chart', 'Watchlist']) assert.ok(await catalogItem(app));
    await view.unmount();

    await render(<App />);
    const restored = byLabel('Painéis de Markets');
    assert.ok(keylessButton('Novas ideias', restored));
    const restoredTable = byLabel('Ativos da Watchlist', restored);
    assert.equal(restoredTable.querySelector('thead th')?.textContent, 'EPS');
    assert.equal(restoredTable.querySelector('tbody th')?.textContent, 'NRTX');
    assert.equal(restoredTable.querySelector('col')?.getAttribute('style'), 'width: 76px;');
    await click(byLabel('Opções de Favorites', restored));
    const actions = byLabel('Opções da Watchlist', restored);
    assert.deepEqual([...actions.querySelectorAll('button')].map(item => item.textContent), ['Screener', 'Edit', 'Duplicate', 'Share', 'Excluir watchlist']);
    await click(keylessButton('Edit', actions));
    const watchlistEditor = byLabel('Editar watchlist', restored);
    assert.equal(watchlistEditor.getAttribute('role'), 'dialog');
    assert.equal(byLabel('Opções de Favorites', restored).getAttribute('aria-expanded'), 'true');
    await enterValue(byLabel('Nome', watchlistEditor), 'Favoritas');
    await click(keylessButton('Salvar', watchlistEditor));
    await click(byLabel('Opções de Universe', restored));
    await click(keylessButton('Edit', byLabel('Opções da Watchlist', restored)));
    const folderEditor = byLabel('Editar folder', restored);
    assert.equal(folderEditor.getAttribute('role'), 'dialog');
    assert.equal(byLabel('Opções de Universe', restored).getAttribute('aria-expanded'), 'true');
    await enterValue(byLabel('Nome', folderEditor), 'Universo');
    await click(keylessButton('Salvar', folderEditor));
    assert.ok(keylessButton('Universo', restored));
    await click(byLabel('Opções de Favoritas', restored));
    await click(keylessButton('Screener', byLabel('Opções da Watchlist', restored)));
    assert.equal(byLabel('Screener', restored).getAttribute('role'), 'dialog');
    await click(keylessButton('Novas ideias', restored));
    await click(keylessButton('ORBX', restored));
    const restoredNotes = byLabel('Notes', restored);
    await click(keylessButton('Favoritas', restored));
    await click(keylessButton('NRTX', byLabel('Ativos da Watchlist', restored)));
    const savedNote = [...byLabel('Todas as notas', restoredNotes).querySelectorAll<HTMLButtonElement>('.market-note-link')]
      .find(item => item.querySelector('strong')?.textContent === 'ORBX · Nota de abertura')!;
    await click(savedNote);
    assert.equal(keylessButton('Current', restoredNotes).getAttribute('aria-pressed'), 'true');
    assert.equal(keylessButton('ORBX', byLabel('Ativos da Watchlist', restored)).getAttribute('aria-pressed'), 'true');
    assert.equal(byLabel('Anotações deste ativo', restored).textContent, 'Nota de teste');
    assert.equal((byLabel('Título da nota', restored) as HTMLInputElement).value, 'Nota de abertura');
    await click(keylessButton('All', restoredNotes));
    assert.ok(byLabel('Opções da pasta Pesquisa', restoredNotes));
    const archiveOptions = byLabel('Opções da pasta Arquivo', restoredNotes);
    const restoredRow = byLabel('Opções da nota ORBX · Nota de abertura', restoredNotes).closest('.market-note-row')!;
    await moveWatchElement(restoredRow, archiveOptions.closest('.market-note-row')!, 0, 0);
    await click(archiveOptions.previousElementSibling!);
    assert.equal(byLabel('Todas as notas', restoredNotes).querySelectorAll('.market-note-row').length, 1);
    await click(archiveOptions);
    await click(keylessButton('Excluir pasta', byLabel('Opções da pasta', restoredNotes)));
    await click(keylessButton('Excluir', byLabel('Confirmar exclusão da pasta de notas', restoredNotes)));
    assert.equal(restoredNotes.querySelector('[aria-label="Opções da pasta Arquivo"]'), null);
    assert.ok(byLabel('Opções da pasta Pesquisa', restoredNotes));
    assert.ok(byLabel('Opções da nota ORBX · Nota de abertura', restoredNotes));
    assert.ok(!byLabel('Metrics', restored).querySelector('dt[title="EPS Rating"]'));
  });

  it('ordena, edita e remove colunas e mantém as listas de bandeira em sincronia', async () => {
    const view = await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Painéis de Markets');
    const table = byLabel('Ativos da Watchlist', grid);
    const day = table.querySelector('thead [data-column="%D"]')!;
    await dispatch(day, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    let menu = byLabel('Opções da coluna', grid);
    assert.deepEqual([...menu.querySelectorAll('button')].map(item => item.textContent), ['Editar coluna', 'Excluir coluna']);
    assert.doesNotMatch(menu.textContent!, /Número colorido|Fundo colorido/);
    await click(keylessButton('Editar coluna', menu));
    const colorEditor = byLabel('Editar coluna', grid);
    assert.equal(colorEditor.parentElement?.getAttribute('role'), 'dialog');
    const colorToggle = (label: string) => [...colorEditor.querySelectorAll('label')]
      .find(item => item.textContent === label)!.querySelector('input')!;
    await click(colorToggle('Fundo colorido'));
    await click(colorToggle('Número colorido'));
    await click(colorToggle('Add true/false'));
    await click(keylessButton('Salvar', colorEditor));
    const mark = byLabel('%D: true/false para ORBX', grid) as HTMLSelectElement;
    await enterValue(mark, 'true');
    await enterValue(byLabel('%D: true/false para NRTX', grid), 'false');
    const tickerHeader = table.querySelector('thead [data-column="Ticker"]')!;
    await click(keylessButton('Ticker', tickerHeader));
    const sortMenu = byLabel('Ordenar coluna', grid);
    assert.deepEqual([...sortMenu.querySelectorAll('button')].map(item => item.textContent), [
      'Ordem crescente', 'Ordem decrescente', 'Ordem alfabética',
    ]);
    await click(keylessButton('Ordem alfabética', sortMenu));
    assert.equal(tickerHeader.getAttribute('aria-sort'), 'ascending');
    assert.equal(tickerHeader.querySelector('.market-column-sort-mark'), null);
    await click(keylessButton('%D', day));
    assert.equal(grid.querySelector('[aria-label="Ordenar coluna"]'), null);
    assert.equal(day.getAttribute('aria-sort'), 'ascending');
    await click(keylessButton('%D', day));
    assert.equal(day.getAttribute('aria-sort'), 'descending');
    assert.ok(day.querySelector('.market-column-sort-mark[data-descending]'));
    await click(keylessButton('%D', day));
    assert.equal(table.querySelector('tbody th')?.textContent, 'NRTX');
    assert.equal(day.getAttribute('aria-sort'), 'ascending');
    assert.ok(table.querySelector('tbody [data-column="%D"][data-colored-background] .market-stock-value:not([data-colored-text])'));
    const theme = table.querySelector('thead [data-column="Theme"]')!;
    await dispatch(theme, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    menu = byLabel('Opções da coluna', grid);
    await click(keylessButton('Editar coluna', menu));
    await enterValue(byLabel('Nome da coluna', grid), 'Setor');
    await click(keylessButton('Salvar', byLabel('Editar coluna', grid)));
    await dispatch(theme, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Excluir coluna', byLabel('Opções da coluna', grid)));
    assert.equal(table.querySelector('thead [data-column="Theme"]'), null);
    await click(byLabel('Bandeira de ORBX', grid));
    await click(byLabel('Vermelho', byLabel('Cores da bandeira', grid)));
    assert.ok(keylessButton('Redlist', grid));
    await click(keylessButton('Redlist', grid));
    assert.equal(byLabel('Ativos da Watchlist', grid).querySelectorAll('tbody tr').length, 1);
    assert.ok(byLabel('Bandeira de ORBX, Vermelho', grid));
    await click(byLabel('Bandeira de ORBX, Vermelho', grid));
    await click(byLabel('Azul', byLabel('Cores da bandeira', grid)));
    assert.ok(keylessButton('Bluelist', grid));
    assert.equal(byLabel('Ativos da Watchlist', grid).querySelectorAll('tbody tr').length, 0);
    await enterValue(byLabel('Buscar ativos', grid), 'NRTX');
    const assets = byLabel('Resultados de buscar ativos', grid);
    assert.equal(keylessButton('Watchlist atual', assets).getAttribute('aria-pressed'), 'true');
    assert.doesNotMatch(assets.textContent!, /NRTX/);
    await click(keylessButton('Todos os ativos', assets));
    assert.match(assets.textContent!, /NRTX/);
    await enterValue(byLabel('Buscar ativos', grid), 'VELX');
    assert.match(assets.textContent!, /VELX/);
    await click(assets.querySelector('button:has(strong)')!);
    assert.equal(keylessButton('Redlist', grid).getAttribute('aria-pressed'), 'true');
    await enterValue(byLabel('Buscar watchlists', grid), 'uni');
    const lists = byLabel('Resultados de buscar watchlists', grid);
    assert.match(lists.textContent!, /Universe/);
    assert.doesNotMatch(lists.textContent!, /NRTX/);
    await enterValue(byLabel('Buscar watchlists', grid), '');
    await click(byLabel('Opções de Universe', grid));
    await click(keylessButton('Share', byLabel('Opções da Watchlist', grid)));
    assert.match((byLabel('Conteúdo para compartilhar', grid) as HTMLTextAreaElement).value, /Bluelist\nORBX/);
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Painéis de Markets');
    await click(keylessButton('Favorites', restored));
    const restoredTable = byLabel('Ativos da Watchlist', restored);
    assert.equal(restoredTable.querySelector('thead [data-column="%D"]')?.getAttribute('aria-sort'), 'ascending');
    assert.equal(restoredTable.querySelector('thead [data-column="Theme"]'), null);
    assert.ok(byLabel('Bandeira de ORBX, Azul', restored));
    assert.equal((byLabel('%D: true/false para ORBX', restored) as HTMLSelectElement).value, 'true');
    assert.equal((byLabel('%D: true/false para NRTX', restored) as HTMLSelectElement).value, 'false');
  });

  it('alterna a lateral por clique, muda o lado em Settings e exclui pastas ou listas sob confirmação', async () => {
    const view = await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Painéis de Markets');
    const side = byLabel('Pastas e watchlists', grid) as HTMLElement;
    const divider = byLabel('Divisão entre pastas e Watchlist', grid);
    assert.ok(keylessButton('My watchlists', side));
    assert.equal(side.querySelector('.market-star'), null);
    assert.equal(byLabel('2 ativos em Favorites', grid).textContent, '2');
    await pointer(divider, 'pointerdown', 160, 90);
    await pointer(divider, 'pointermove', 12, 90);
    await pointer(divider, 'pointerup', 12, 90);
    await dispatch(divider, new window.MouseEvent('click', { bubbles: true, detail: 1 }));
    assert.equal(side.hidden, false);
    await click(divider);
    assert.equal(side.hidden, true);
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Painéis de Markets');
    const restoredSide = byLabel('Pastas e watchlists', restored) as HTMLElement;
    assert.equal(restoredSide.hidden, true);
    const restoredDivider = byLabel('Divisão entre pastas e Watchlist', restored);
    assert.equal(restoredDivider.getAttribute('aria-expanded'), 'false');
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, false);
    await dispatch(byLabel('Ativos da Watchlist', restored), new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    assert.doesNotMatch(restored.textContent!, /Mover menu para a direita/);
    await click(byLabel('Options for Watchlist', restored));
    await click(keylessButton('Settings', byLabel('Actions for Watchlist', restored)));
    const settings = restored.querySelector('dialog form[aria-label="Settings"]')!;
    await click(keylessButton('Mover menu para a direita', settings));
    assert.ok(restoredDivider.parentElement?.hasAttribute('data-tree-right'));
    assert.ok(keylessButton('Mover menu para a esquerda', settings));
    await click(keylessButton('Cancel', settings));
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, true);
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, false);
    await click(byLabel('Opções de Universe', restored));
    await click(keylessButton('Excluir pasta', byLabel('Opções da Watchlist', restored)));
    await click(keylessButton('Excluir', byLabel('Confirmar exclusão de Universe', restored)));
    assert.ok(!restoredSide.textContent?.includes('Universe'));
    assert.ok(keylessButton('Favorites', restoredSide));
    await click(byLabel('Opções de Favorites', restored));
    await click(keylessButton('Excluir watchlist', byLabel('Opções da Watchlist', restored)));
    await click(keylessButton('Excluir', byLabel('Confirmar exclusão de Favorites', restored)));
    assert.equal(byLabel('0 ativos em S&P500', restored).textContent, '0');
    const saved = JSON.parse(localStorage.getItem(storageKey)!);
    const prefs = saved.folders.find((item: { name: string }) => item.name === 'Markets').dashboards[0].marketData;
    assert.equal(prefs.treeOnRight, true);
    assert.deepEqual(prefs.folders.map((item: { name: string }) => item.name), ['My watchlists']);
    assert.deepEqual(prefs.lists.map((list: { name: string; folderId: string | null }) => [list.name, list.folderId]),
      [['S&P500', null], ['Nasdaq', null], ['Dow Jones', null]]);
  });

  it('duplica listas e copia os filhos de uma pasta sem alterar os originais', async () => {
    const view = await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Painéis de Markets');
    for (const name of ['Favorites', 'Universe']) {
      await click(byLabel('Opções de ' + name, grid));
      await click(keylessButton('Duplicate', byLabel('Opções da Watchlist', grid)));
    }
    assert.ok(keylessButton('Favorites (cópia)', grid));
    assert.ok(keylessButton('Universe (cópia)', grid));
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Painéis de Markets');
    assert.ok(keylessButton('Universe (cópia)', restored));
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const data = saved.folders[0].dashboards[0].marketData!;
    const original = data.folders.find(folder => folder.name === 'Universe')!;
    const copy = data.folders.find(folder => folder.name === 'Universe (cópia)')!;
    const originals = data.lists.filter(list => list.folderId === original.id);
    const copies = data.lists.filter(list => list.folderId === copy.id);
    assert.deepEqual(copies.map(list => [list.name, list.symbols]), originals.map(list => [list.name, list.symbols]));
    assert.ok(copies.every(list => originals.every(original => list.id !== original.id)));
  });

  it('fixa uma watchlist no início de sua pasta e guarda a escolha', async () => {
    const view = await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const tree = byLabel('Pastas e watchlists');
    const names = () => [...tree.querySelectorAll('.market-list-row .market-tree-name')].map(item => item.textContent);
    const original = names();
    const pin = byLabel('Fixar Nasdaq na pasta', tree);
    assert.equal(pin.previousElementSibling?.getAttribute('aria-label'), '0 ativos em Nasdaq');
    assert.equal(pin.nextElementSibling?.getAttribute('aria-label'), 'Opções de Nasdaq');
    await click(pin);
    assert.equal(names()[0], '≡Nasdaq');
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Pastas e watchlists');
    assert.match(restored.querySelector('.market-list-row')!.textContent!, /Nasdaq/);
    await click(byLabel('Fixar Nasdaq na pasta', restored));
    assert.deepEqual([...restored.querySelectorAll('.market-list-row .market-tree-name')].map(item => item.textContent), original);
  });

  it('cria notas gerais independentes, guarda data e formatação e abre All no ano atual', async () => {
    const view = await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const notes = byLabel('Notes', byLabel('Painéis de Markets'));
    assert.equal(byLabel('Período das notas', notes).textContent?.trim(), 'Este ano ▾');
    assert.match(byLabel('Todas as notas', notes).textContent!, /Tale of tape/);
    assert.match(byLabel('Todas as notas', notes).textContent!, /Checklist/);
    const periodButton = byLabel('Período das notas', notes);
    await click(periodButton);
    const periods = notes.querySelector('[role="menu"][aria-label="Período das notas"]')!;
    assert.deepEqual([...periods.querySelectorAll('button')].map(button => button.textContent),
      ['Data específica', 'Esta semana', 'Este mês', 'Este trimestre', 'Este ano']);
    await click(keylessButton('Este trimestre', periods));
    assert.match(byLabel('Todas as notas', notes).textContent!, /Checklist/);
    await click(periodButton);
    await click(keylessButton('Data específica', notes.querySelector('[role="menu"][aria-label="Período das notas"]')!));
    const today = (byLabel('Data da nota', notes) as HTMLInputElement).value;
    assert.notEqual(today, '');
    await click(keylessButton('General', notes));
    const title = byLabel('Título da nota', notes) as HTMLInputElement;
    assert.equal(title.placeholder, 'Título');
    assert.equal(notes.querySelector('.market-note-heading strong'), null);
    await enterValue(byLabel('Editar data da nota', notes), '2001-02-03');
    const toolsBar = byLabel('Formatação da nota', notes);
    assert.equal(toolsBar.querySelectorAll('button').length, 1);
    await click(byLabel('Ferramentas da nota', toolsBar));
    await click(byLabel('Favoritar Duas colunas', notes));
    assert.deepEqual([...toolsBar.querySelectorAll('button')].map(button => button.getAttribute('aria-label')),
      ['Duas colunas', 'Ferramentas da nota']);
    await click(byLabel('Duas colunas', toolsBar));
    await click(byLabel('Ferramentas da nota', toolsBar));
    await enterValue(title, 'Preparação');
    const first = byLabel('Conteúdo da nota', notes);
    first.innerHTML = '<ol><li style="color: rgb(255, 0, 0); text-align: center">Revisar</li></ol>' +
      '<ul data-checklist><li>Abrir lista</li></ul>' +
      '<img alt="Foto" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=">' +
      '<img src="https://example.com/external.png">';
    await dispatch(first, new window.Event('input', { bubbles: true }));
    assert.ok(![...notes.querySelectorAll('button')].some(button => button.textContent === 'New'));
    await click(byLabel('Ferramentas da nota', toolsBar));
    const toolsMenu = notes.querySelector('[role="menu"][aria-label="Ferramentas da nota"]')!;
    assert.deepEqual([...toolsMenu.querySelectorAll('.section-heading')].map(heading => heading.textContent), ['Texto', 'Listas', 'Layout', 'Inserir']);
    await click(byLabel('Favoritar New', toolsMenu));
    await click(byLabel('New', toolsBar));
    await enterValue(byLabel('Título da nota', notes), 'Abertura');
    await click(keylessButton('All', notes));
    assert.match(byLabel('Todas as notas', notes).textContent!, /Abertura/);
    assert.doesNotMatch(byLabel('Todas as notas', notes).textContent!, /Preparação/);
    await view.unmount();

    await render(<App />);
    const restored = byLabel('Notes', byLabel('Painéis de Markets'));
    assert.equal(byLabel('Período das notas', restored).textContent?.trim(), 'Este ano ▾');
    await click(byLabel('Filtrar por cor da bandeira', restored));
    const scopeMenu = byLabel('Tipo de nota', restored);
    assert.equal(scopeMenu.querySelectorAll('button').length, 3);
    await click(keylessButton('Ativos individuais', scopeMenu));
    assert.doesNotMatch(byLabel('Todas as notas', restored).textContent!, /Checklist/);
    await click(keylessButton('Notas gerais', scopeMenu));
    assert.match(byLabel('Todas as notas', restored).textContent!, /Checklist/);
    await click(byLabel('Filtrar por cor da bandeira', restored));
    await chooseNoteDate(restored);
    assert.equal((byLabel('Data da nota', restored) as HTMLInputElement).value, today);
    await enterValue(byLabel('Data da nota', restored), '2001-02-03');
    const list = byLabel('Todas as notas', restored);
    await click(list.querySelector('.market-note-link')!);
    const saved = byLabel('Conteúdo da nota', restored);
    assert.equal(saved.getAttribute('data-two-columns'), 'true');
    assert.ok(byLabel('Duas colunas', byLabel('Formatação da nota', restored)));
    assert.equal(allByLabel('New', byLabel('Formatação da nota', restored)).length, 0);
    const listItem = saved.querySelector('ol li') as HTMLElement;
    assert.equal(listItem.style.color, 'rgb(255, 0, 0)');
    assert.equal(listItem.style.textAlign, 'center');
    assert.ok(saved.querySelector('ul[data-checklist] li'));
    assert.equal(saved.querySelectorAll('img').length, 1);
    assert.match(saved.querySelector('img')!.getAttribute('src')!, /^data:image\/png/);
    assert.equal((byLabel('Editar data da nota', restored) as HTMLInputElement).value, '2001-02-03');
  });

  it('grava várias notas do mesmo ativo, fixa notas e preserva a escolha de tamanho', async () => {
    await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Painéis de Markets');
    const notes = byLabel('Notes', grid);
    await click(keylessButton('ORBX', byLabel('Ativos da Watchlist', grid)));
    await click(keylessButton('Current', notes));
    await enterValue(byLabel('Título da nota', notes), 'Primeira análise');
    await click(byLabel('Ferramentas da nota', byLabel('Formatação da nota', notes)));
    await click(keylessButton('New', notes));
    await enterValue(byLabel('Título da nota', notes), 'Segunda análise');
    await click(keylessButton('All', notes));
    const list = byLabel('Todas as notas', notes);
    assert.match(list.textContent!, /ORBX · Primeira análise/);
    assert.match(list.textContent!, /ORBX · Segunda análise/);
    await click(byLabel('Fixar nota ORBX · Segunda análise', list));
    assert.equal(list.querySelector('strong')?.textContent, 'ORBX · Segunda análise');
    await click(list.querySelector('.market-note-link')!);
    assert.equal((byLabel('Título da nota', notes) as HTMLInputElement).value, 'Segunda análise');
    await click(byLabel('Ferramentas da nota', byLabel('Formatação da nota', notes)));
    assert.ok(![...notes.querySelectorAll('button')].some(button => button.textContent === 'New'));
    await click(byLabel('Options for Notes', grid));
    await click(keylessButton('Tamanho', byLabel('Actions for Notes', grid)));
    await click(keylessButton('Maior', byLabel('Tamanho de Notes', grid)));
    assert.equal(notes.getAttribute('data-large'), 'true');
  });

  it('configura um Screener com universo salvo e aplica fórmulas nas colunas', async () => {
    await render(<App />);
    await click(byLabel('Abrir páginas e dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Painéis de Markets');
    await click(byLabel('Opções de S&P500', grid));
    await click(keylessButton('Screener', byLabel('Opções da Watchlist', grid)));
    await pointer(byLabel('Metrics', grid), 'pointerdown', 30, 30);
    assert.equal(grid.querySelector('[aria-label="Configurar Screener"]'), null);
    await click(byLabel('Opções de S&P500', grid));
    await click(keylessButton('Screener', byLabel('Opções da Watchlist', grid)));
    const reopened = byLabel('Configurar Screener', grid);
    await enterValue(byLabel('Universo do screener', reopened), 'list:favorites');
    await enterValue(byLabel('Nome da métrica própria', reopened), 'DISTANCIA');
    await enterValue(byLabel('Fórmula da métrica própria', reopened), 'PRICE - MA200');
    await click(keylessButton('Salvar métrica', reopened));
    await enterValue(byLabel('Filtro do screener', reopened), 'DISTANCIA > 0 && ADR > 5');
    await click(keylessButton('Aplicar', reopened));
    const table = byLabel('Ativos da Watchlist', grid);
    assert.deepEqual([...table.querySelectorAll('tbody th')].map(row => row.textContent), ['ORBX']);
    const column = table.querySelector('thead [data-column="EPS"]');
    if (!column) {
      await click(byLabel('Adicionar coluna', grid));
      await click(keylessButton('EPS', grid.querySelector('[role="menu"][aria-label="Adicionar coluna"]')!));
    }
    const eps = table.querySelector('thead [data-column="EPS"]')!;
    await dispatch(eps, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Editar coluna', byLabel('Opções da coluna', grid)));
    const editor = byLabel('Editar coluna', grid);
    await enterValue(byLabel('Método da fórmula', editor), 'code');
    await enterValue(byLabel('Fórmula da coluna', editor), 'return DISTANCIA;');
    await click([...editor.querySelectorAll('label')].find(label => label.textContent === 'Add true/false')!.querySelector('input')!);
    await enterValue(byLabel('Condição true/false', editor), 'ADR > 5');
    await click(keylessButton('Salvar', editor));
    assert.equal(table.querySelector('tbody [data-column="EPS"] .market-stock-value')?.textContent, '15,00');
    assert.equal(table.querySelector('tbody [data-column="EPS"] [data-pass="true"]')?.textContent, '✓');

    const target = { kind: 'list', id: 'universe-sp500' } as const;
    const data = { ...DEMO_MARKET, customWatchMetrics: { DISTANCIA: 'PRICE - MA200' },
      lists: DEMO_MARKET.lists.map(list => list.id === target.id ? { ...list,
        screen: { source: { kind: 'list' as const, id: 'favorites' }, condition: 'DISTANCIA > 0 && ADR > 5' } } : list) };
    assert.deepEqual(watchSymbolsFor(data, target), ['ORBX']);
    assert.deepEqual(watchSymbolsFor({ ...data, watchMetrics: {
      ORBX: { PRICE: 90, MA200: 100, ADR: 6 }, NRTX: { PRICE: 110, MA200: 100, ADR: 6 },
    } }, target), ['NRTX']);
  });

  it('consulta a composição da watchlist por data sem usar cotações atuais', async () => {
    const state = initialWorkspace();
    const markets = state.folders[0];
    const dashboard = markets.dashboards[0];
    const past = '2000-01-03';
    const noHistory = '2000-01-04';
    dashboard.marketData = { ...DEMO_MARKET, lists: DEMO_MARKET.lists.map(list => ({
      ...list, history: { [past]: ['VELX'] },
    })) };
    state.activeFolderId = markets.id;
    state.activeDashboardId = dashboard.id;
    localStorage.setItem(storageKey, JSON.stringify(state));
    const view = await render(<App />);
    const grid = byLabel('Painéis de Markets');
    const date = byLabel('Data da Watchlist', grid) as HTMLInputElement;
    const table = byLabel('Ativos da Watchlist', grid);
    const add = byLabel('Adicionar ativo', grid) as HTMLButtonElement;
    assert.equal(date.value, date.max);
    assert.equal(date.previousElementSibling, add);
    assert.equal(add.previousElementSibling, byLabel('Buscar ativos', grid));
    assert.equal(date.nextElementSibling, byLabel('Ativo anterior', grid));
    assert.equal(byLabel('Criar pasta ou watchlist', grid).className, byLabel('Adicionar coluna', grid).className);
    assert.equal(add.className, byLabel('Adicionar coluna', grid).className);
    await enterValue(date, past);
    assert.equal(table.querySelector('tbody th')?.textContent, 'VELX');
    assert.equal(table.querySelector('tbody [data-column="%D"]')?.textContent, '—');
    assert.equal(add.disabled, true);
    await enterValue(date, noHistory);
    assert.match(grid.textContent!, /Sem histórico salvo para esta data/);
    await enterValue(date, past);
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Painéis de Markets');
    const restoredDate = byLabel('Data da Watchlist', restored) as HTMLInputElement;
    assert.equal(restoredDate.value, past);
    await enterValue(restoredDate, restoredDate.max);
    assert.equal(byLabel('2 ativos em Favorites', restored).textContent, '2');
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.deepEqual(saved.folders[0].dashboards[0].marketData?.lists[0].history?.[restoredDate.max], ['ORBX', 'NRTX']);
  });
});

function keylessButton(text: string, scope: Element) {
  const button = [...scope.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === text ||
    item.classList.contains('market-tree-name') && item.textContent?.slice(1).trim() === text);
  assert.ok(button, `Botão não encontrado: ${text}`);
  return button;
}

async function enterValue(element: Element, value: string) {
  const prototype = Object.getPrototypeOf(element);
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
  await dispatch(element, new window.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}

async function moveWatchElement(source: Element, target: Element, x: number, y: number) {
  const transfer = dataTransfer();
  await dispatch(source, dragEvent('dragstart', transfer));
  await dispatch(target, dragEvent('dragover', transfer, x, y));
  await dispatch(target, dragEvent('drop', transfer, x, y));
}

async function chooseNoteDate(notes: Element) {
  await click(byLabel('Período das notas', notes));
  await click(keylessButton('Data específica', notes.querySelector('[role="menu"][aria-label="Período das notas"]')!));
}
