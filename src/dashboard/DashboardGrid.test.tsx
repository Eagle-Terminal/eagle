import { allByLabel, byLabel, click, cleanup, dataTransfer, dispatch, dragEvent, key, pointer, render, setBox } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { App } from '../App.tsx';
import { initialWorkspace } from '../workspace.ts';
import { DEFAULT_MARKET, watchLocalDate, watchSymbolsFor } from './marketData.ts';
import { APP_CATALOG } from './catalog.ts';
import type { DashboardPanel, Workspace } from '../workspace.ts';

// Grade de 1080 px: 30 px por coluna. Sem medir a área visível (jsdom), o passo vertical é de 28 px.
const storageKey = 'eagle.workspace.v1';

const dashboardId = 'grid-test';

function marketFixture() {
  return {
    ...DEFAULT_MARKET,
    lists: DEFAULT_MARKET.lists.map(list => list.id === 'favorites' ? { ...list, symbols: ['ORBX', 'NRTX'] } : list),
    watchMetrics: {
      ORBX: { PRICE: 108, MA200: 93, ADR: 5.8, PCT_D: 3.42, PCT_WTD: 5.18, EPS: 2.7, RS: 78 },
      NRTX: { PRICE: 72, MA200: 78, ADR: 4.1, PCT_D: 2.16, PCT_WTD: 4.09, EPS: 2.7, RS: 92 },
      VELX: { PCT_D: 0.85 },
    },
    noteBook: { folders: [], entries: {
      'tale-of-tape': { title: 'Tale of tape', text: 'Review the asset’s trend, volume, and relative strength.', favorite: true, createdOn: watchLocalDate() },
      checklist: { title: 'Checklist', text: 'Review fundamentals, technical context, and risk.', favorite: true, createdOn: watchLocalDate() },
    } },
  };
}

function seedMarkets() {
  const state = initialWorkspace();
  state.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData = marketFixture();
  localStorage.setItem(storageKey, JSON.stringify(state));
}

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
  const grid = byLabel('Panels for Grid Test');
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

const realClientWidth = Object.getOwnPropertyDescriptor(window.Element.prototype, 'clientWidth')!.get!;

beforeEach(() => {
  localStorage.clear();
  mock.method(HTMLCanvasElement.prototype, 'getContext', () => null);
  // jsdom reports 0 for clientWidth; give the chart toolbar a real width so the
  // pins (lupa, + e favoritos) renderizam como num gráfico largo de verdade.
  mock.getter(window.Element.prototype, 'clientWidth', function (this: Element) {
    return this.classList?.contains('chart-shortcuts') ? 400 : realClientWidth.call(this);
  });
});
afterEach(async () => {
  await cleanup();
  mock.restoreAll();
});

describe('grade do dashboard no Eagle', () => {
  it('abre Markets com as listas oficiais vazias e sem conteúdo de demonstração', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    assert.equal(document.querySelector('.folder-link[title="Calendars"]'), null);
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    for (const name of DEFAULT_MARKET.lists.map(list => list.name)) assert.ok(byLabel('0 assets in ' + name, grid));
    const notes = byLabel('Favorites', byLabel('Notes', grid));
    assert.deepEqual([...notes.querySelectorAll('button')].map(button => button.textContent), ['All', 'Current']);
    assert.ok([...byLabel('Quarterly results', grid).querySelectorAll('tbody td:not(:first-child)')].every(cell => cell.textContent === '—'));
  });

  it('adiciona e remove widgets e mantém os ajustes ao reabrir o Eagle', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const previous = JSON.parse(localStorage.getItem(storageKey)!);
    previous.dashboardDefaults = { clock: true, date: true };
    localStorage.setItem(storageKey, JSON.stringify(previous));
    await open();
    const apps = allByLabel('Add Apps')[0];
    await click(apps);
    await click(byLabel('Settings', catalog()));
    await click(keylessButton('Widgets', byLabel('Add Apps settings', catalog())));
    const menu = byLabel('Widgets', catalog());
    assert.equal((keylessButton('Alerts', menu) as HTMLButtonElement).disabled, true);
    await click(keylessButton('Magnifier', menu));
    await click(keylessButton('Market status', menu));
    await click(keylessButton('Full screen', menu));
    const toolbar = byLabel('Toolbar controls');
    assert.ok(apps.previousElementSibling?.matches('.market-status-widget'));
    assert.ok(apps.nextElementSibling?.matches('.widget-magnifier'));
    assert.ok(toolbar.querySelector('.widget-full-screen'));
    assert.doesNotMatch(menu.textContent!, /Clock|Date/);
    assert.equal(toolbar.querySelector('time'), null);
    await click(byLabel('Options for Magnifier', menu));
    await click(keylessButton('Settings', byLabel('Magnifier actions', catalog())));
    const zoom = byLabel('Magnifier settings', catalog()).querySelector('select')!;
    assert.equal(zoom.options.length, 5);
    await enterValue(zoom, '1.75');
    await click(keylessButton('Back to widgets', catalog()));
    await click(byLabel('Options for Market status', byLabel('Widgets', catalog())));
    await click(keylessButton('Settings', byLabel('Market status actions', catalog())));
    const marketSettings = byLabel('Market status settings', catalog());
    const [market, location] = marketSettings.querySelectorAll('select');
    await enterValue(market, 'asia');
    await enterValue(location, 'Asia/Tokyo');
    assert.match(toolbar.querySelector('.market-status-button')?.getAttribute('aria-label') ?? '', /Tokyo Stock Exchange/);
    assert.match(toolbar.querySelector('.market-status-tooltip')?.textContent ?? '', /^Japan/);
    await click(keylessButton('Back to widgets', catalog()));
    const widgets = byLabel('Widgets', catalog());
    await click(keylessButton('Full screen', widgets));
    assert.ok(toolbar.querySelector('.widget-full-screen'));
    await click(byLabel('Options for Full screen', widgets));
    await click(keylessButton('Remove', byLabel('Full screen actions', catalog())));
    assert.equal(toolbar.querySelector('.widget-full-screen'), null);
    await click(byLabel('Magnifier', toolbar));
    const workspace = document.querySelector('main')!;
    const lens = document.querySelector<HTMLDivElement>('.magnifier-lens')!;
    assert.equal(lens.dataset.magnification, '1.75');
    assert.ok(lens.hidden);
    setBox(workspace, 900, 600);
    await dispatch(workspace, new window.MouseEvent('pointermove', { bubbles: true, clientX: 220, clientY: 200 }));
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    assert.equal(lens.hidden, false);
    assert.match(lens.querySelector<HTMLElement>('.magnifier-mirror')?.style.transform ?? '', /scale\(1\.75\)/);
    assert.equal(workspace.style.getPropertyValue('zoom'), '');
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.equal(saved.toolbarWidgets?.magnifier, true);
    assert.equal(saved.toolbarWidgets?.marketStatus, true);
    assert.equal(saved.toolbarWidgets?.fullScreen, false);
    assert.equal(saved.toolbarWidgets?.zoom, 1.75);
    assert.equal(saved.toolbarWidgets?.timeZone, 'Asia/Tokyo');
    await cleanup();
    await render(<App />);
    const restored = byLabel('Toolbar controls');
    assert.ok(restored.querySelector('.widget-magnifier'));
    assert.match(restored.querySelector('.market-status-tooltip')?.textContent ?? '', /^Japan/);
    assert.equal(restored.querySelector('.widget-full-screen'), null);
    await dispatch(byLabel('Magnifier', restored), new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Remove', byLabel('Magnifier actions', restored)));
    assert.equal(restored.querySelector('.widget-magnifier'), null);
  });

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
      await click(keylessButton(scope, byLabel('Apply setting', catalog())));
    }
    await choose('Panels', 'Joined panels', 'This page only');
    assert.equal(grid.getAttribute('data-joined'), 'true');
    assert.equal(grid.querySelector('.grid-panel-resize'), null);
    await click(byLabel('Options for Chart', grid));
    assert.doesNotMatch(byLabel('Actions for Chart', grid).textContent!, /Delete/);
    await click(byLabel('Options for Chart', grid));
    await click(await catalogItem('Watchlist'));
    assert.equal(panelsIn(grid).length, 1);
    await choose('Page overflow', 'Allow vertical scrolling', 'All pages');
    assert.equal(grid.parentElement?.getAttribute('data-scroll'), 'true');
    await choose('Panels', 'Separate panels', 'All pages');
    assert.equal(grid.hasAttribute('data-joined'), false);
    assert.deepEqual(savedPanels(), original);
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.deepEqual(saved.dashboardDefaults, { verticalScroll: true, joined: false });
    assert.equal(saved.looseDashboards.find(dashboard => dashboard.id === dashboardId)?.preferences, undefined);
  });

  it('redimensiona divisórias unidas em ambos os eixos e mantém vizinhos em um encontro em T', async () => {
    const original = [
      { id: 'left', kind: 'chart', title: 'Left', x: 0, y: 0, w: 8, h: 16 },
      { id: 'top', kind: 'chart', title: 'Top', x: 8, y: 0, w: 12, h: 8 },
      { id: 'bottom', kind: 'chart', title: 'Bottom', x: 8, y: 8, w: 12, h: 8 },
    ];
    seed(original);
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    saved.dashboardDefaults = { joined: true };
    localStorage.setItem(storageKey, JSON.stringify(saved));
    const grid = await open();
    assert.equal(grid.querySelectorAll('.joined-panel-divider').length, 3);
    assert.equal(grid.querySelectorAll('.grid-panel-resize').length, 0);
    const vertical = byLabel('Resize divider between Left and Top', grid);
    await pointer(vertical, 'pointerdown', 240, 40);
    await pointer(vertical, 'pointermove', 330, 40);
    assert.match((panelsIn(grid)[1] as HTMLElement).style.left, /30.5/);
    assert.deepEqual(savedPanels(), original);
    await pointer(vertical, 'pointerup', 330, 40);
    assert.deepEqual(savedPanels(), [
      { ...original[0], w: 11 },
      { ...original[1], x: 11, w: 9 },
      { ...original[2], x: 11, w: 9 },
    ]);

    const horizontal = byLabel('Resize divider between Top and Bottom', grid);
    await pointer(horizontal, 'pointerdown', 400, 224);
    await pointer(horizontal, 'pointermove', 400, 140);
    await key(horizontal, 'Escape');
    assert.equal(savedPanels()![1].h, 8);
    await pointer(horizontal, 'pointerdown', 400, 224);
    await pointer(horizontal, 'pointerup', 400, 280);
    assert.equal(savedPanels()![1].h, 10);
    assert.equal(savedPanels()![2].y, 10);
    assert.equal(savedPanels()![2].h, 6);

    await pointer(vertical, 'pointerdown', 330, 40);
    await pointer(vertical, 'pointerup', 1080, 40);
    assert.equal(savedPanels()![1].w, 3);
    assert.equal(savedPanels()![2].w, 3);
    assert.equal(savedPanels()![0].w, 17);
  });

  it('permite favoritar e desfavoritar uma nota do All pelo mesmo menu', async () => {
    seedMarkets();
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const notes = byLabel('Notes', byLabel('Panels for Markets'));
    const favorites = byLabel('Favorites', notes);
    const actions = byLabel('Note options Checklist', notes);
    assert.ok(keylessButton('Checklist', favorites));
    await click(actions);
    await click(keylessButton('Remove from Favorites', byLabel('Note options', notes)));
    assert.doesNotMatch(favorites.textContent!, /Checklist/);
    assert.ok(byLabel('Note options Checklist', notes));
    await click(actions);
    await click(keylessButton('Add to Favorites', byLabel('Note options', notes)));
    assert.ok(keylessButton('Checklist', favorites));
  });

  it('abre as seções de Settings pelo perfil e mantém Settings apenas na navegação superior', async () => {
    seed();
    await open();
    await click(byLabel('Profile picture'));
    const profile = document.getElementById('topbar-dropdown')!;
    assert.deepEqual([...profile.querySelectorAll('button')].map(item => item.textContent), ['Profile', 'Subscription', 'Tell a friend', 'Themes', 'Help center', 'Sign out']);
    await click(keylessButton('Help center', profile));
    const settings = document.querySelector('.settings-page')!;
    assert.equal(settings.querySelector('section')?.getAttribute('aria-label'), 'Help center');
    assert.equal(settings.querySelector('section')?.textContent, '');
    const signOut = keylessButton('Sign out', settings);
    assert.ok(signOut.querySelector('svg'));
    await click(signOut);
    assert.equal(settings.querySelector('section')?.getAttribute('aria-label'), 'Sign out');
    assert.equal(profile.querySelector('h2'), null);
    await enterValue(byLabel('Search settings', settings), 'Pro');
    assert.deepEqual([...settings.querySelectorAll('nav button')].map(item => item.textContent?.trim()), ['Profile']);
    await click(keylessButton('Profile', settings));
    assert.equal(settings.querySelector('section')?.getAttribute('aria-label'), 'Profile');
    await click(byLabel('Open pages and dashboards'));
    const workspaceMenu = document.getElementById('workspace-dropdown')!;
    assert.ok(keylessButton('Settings', byLabel('Main navigation')));
    assert.equal([...workspaceMenu.querySelectorAll('button')].some(button => button.textContent === 'Settings'), false);
    const folders = workspaceMenu.querySelector('.folder-list')!;
    assert.deepEqual([...folders.querySelectorAll('button')].slice(0, 2).map(item => item.textContent), ['Home', 'Markets']);
    await click(keylessButton('Home', folders));
    await click(keylessButton('Home', workspaceMenu.querySelector('.dashboard-row')!));
    assert.equal(document.querySelector('.settings-page'), null);
    await click(byLabel('Alerts'));
    await click(byLabel('Alert settings'));
    const alertSettings = document.querySelector('[role="dialog"][aria-label="Alert settings"]');
    assert.ok(alertSettings);
    assert.equal(alertSettings.childElementCount, 0);
  });

  it('salva a bandeira do dashboard separadamente do pin e favorita apps pelo ícone', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const grid = await open();
    await click(byLabel('Open pages and dashboards'));
    const dropdown = document.getElementById('workspace-dropdown')!;
    const flag = byLabel('Flag Grid Test', dropdown);
    await click(flag);
    const palette = byLabel('Flag colors', dropdown);
    assert.deepEqual([...palette.querySelectorAll('[role=menuitemradio]')].map(button => button.getAttribute('aria-label')),
      ['Red', 'Orange', 'Yellow', 'Green', 'Blue']);
    await click(byLabel('Blue', palette));
    const pin = byLabel('Pin Grid Test to the toolbar', dropdown);
    assert.equal(flag.getAttribute('data-flag'), 'blue');
    assert.equal(flag.nextElementSibling, pin);
    assert.equal(pin.getAttribute('aria-pressed'), 'false');
    await click(pin);
    assert.equal(dropdown.querySelector('.dashboard-row .dashboard-link')?.textContent, 'Grid Test');
    await click(byLabel('Open pages and dashboards'));
    await click(allByLabel('Add Apps')[0]);
    const original = (await catalogItem('Chart')).parentElement!;
    await click(byLabel('Add Chart to Favorites', original));
    const favoriteSection = document.getElementById(category('FAVORITES').getAttribute('aria-controls')!)!;
    assert.ok(byLabel('Remove Chart from Favorites', favoriteSection));
    assert.equal(panelsIn(grid).length, 1);
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.equal(saved.looseDashboards.find(dashboard => dashboard.id === dashboardId)?.flag, 'blue');
    assert.deepEqual(saved.catalogPreferences?.favorites, ['chart']);
  });

  it('compartilha as bandeiras favoritas entre Eagle, Notes e Watchlist e restaura as escolhas', async () => {
    seedMarkets();
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    const dropdown = document.getElementById('workspace-dropdown')!;
    await click(byLabel('Flag Markets', dropdown));
    const eaglePalette = byLabel('Flag colors', dropdown);
    const more = byLabel('More flag colors', eaglePalette);
    assert.equal(more.previousElementSibling?.getAttribute('aria-label'), 'Blue');
    await click(more);
    await click(byLabel('Remove Blue from favorites', eaglePalette));
    await click(byLabel('Add Purple to favorites', eaglePalette));
    assert.equal(more.previousElementSibling?.getAttribute('aria-label'), 'Purple');
    await click(byLabel('Use Cyan', eaglePalette));
    assert.equal(byLabel('Flag Markets', dropdown).getAttribute('data-flag'), 'cyan');
    await click(dropdown.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    await click(byLabel('Open pages and dashboards'));

    const grid = byLabel('Panels for Markets');
    await click(byLabel('Note flag Checklist', grid));
    const notesPalette = byLabel('Note flag color', grid);
    assert.ok(byLabel('Purple', notesPalette));
    assert.equal(allByLabel('Blue', notesPalette).length, 0);
    await click(byLabel('Purple', notesPalette));
    assert.equal(byLabel('Note flag Checklist', grid).getAttribute('data-flag'), 'purple');
    await click(byLabel('Flag ORBX', grid));
    const watchPalette = byLabel('Flag colors', grid);
    assert.ok(byLabel('Purple', watchPalette));
    await click(byLabel('More flag colors', watchPalette));
    await click(byLabel('Use Teal', watchPalette));
    assert.ok(keylessButton('Teallist', grid));
    await view.unmount();

    await render(<App />);
    const restored = byLabel('Panels for Markets');
    await click(byLabel('Flag ORBX, Teal', restored));
    assert.ok(byLabel('Purple', byLabel('Flag colors', restored)));
    assert.equal(allByLabel('Blue', byLabel('Flag colors', restored)).length, 0);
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
    const chart = byLabel('Interactive chart', grid);
    assert.equal(chart.querySelectorAll('canvas').length, 3);
    const panel = byLabel('Chart', grid);
    const header = panel.querySelector('header')!;
    const options = byLabel('Options for Chart', header);
    const openChartAction = async (label: 'Add' | 'Settings') => {
      if (label === 'Add') { await click(byLabel('Add', panel)); return; }
      await click(options);
      await click(keylessButton(label, byLabel('Actions for Chart', panel)));
    };
    assert.equal(header.querySelector('h2'), null);
    assert.deepEqual([...header.querySelectorAll('button')].map(button => button.getAttribute('aria-label')), ['Search symbol', 'Add', 'Move Chart', 'Options for Chart', 'Link color: Yellow']);
    assert.match(chart.textContent!, /Simulated data/);

    await openChartAction('Add');
    const picker = byLabel('Chart tools', panel);
    await click(keylessButton('Chart Types', picker));
    await click(byLabel('Pin Candles', picker));
    assert.equal(byLabel('Unpin Candles', picker).getAttribute('aria-pressed'), 'true');
    await click(keylessButton('Candles', picker));
    assert.equal(panel.querySelector('[aria-label="Chart tools"]'), null);
    assert.equal(savedPanels()?.[0].chartSettings?.type, 'candlestick');

    await click(keylessButton('SMA 50', chart));
    const sma = byLabel('SMA 50 settings', panel);
    await click(keylessButton('Style', sma));
    const behind = [...sma.querySelectorAll('label')].find(label => label.textContent?.includes('Behind Price'))!.querySelector('input')!;
    await click(behind);
    const averages = savedPanels()?.[0].chartSettings?.indicators;
    assert.equal(averages?.find(item => item.kind === 'sma')?.behindPrice, false);
    assert.equal(averages?.find(item => item.kind === 'ema')?.behindPrice, true);
    await key(sma, 'Escape');

    await openChartAction('Settings');
    const gearMenu = panel.querySelector<HTMLElement>('.action-menu[aria-label="Chart settings"]')!;
    assert.equal(gearMenu.textContent?.includes('Right-click menu'), false);
    assert.equal(gearMenu.querySelector('[aria-label="Panel name"]'), null);
    assert.equal(gearMenu.textContent?.includes('Drawings'), false);
    await key(gearMenu, 'Escape');
    await openChartAction('Add');
    const drawingTools = byLabel('Chart tools', panel);
    await click(keylessButton('Drawings', drawingTools));
    await click(byLabel('Pin Trendline', drawingTools));
    const pin = byLabel('Unpin Trendline', drawingTools);
    assert.equal(pin.getAttribute('aria-pressed'), 'true');
    assert.ok(pin.querySelector('svg .pin-stem'));
    await key(drawingTools, 'Escape');
    await click(options);
    const actions = byLabel('Actions for Chart', panel);
    assert.doesNotMatch(actions.textContent!, /Pinned shortcuts|Candles|Trendline/);
    await key(actions, 'Escape');

    await openChartAction('Add');
    const tools = byLabel('Chart tools', panel);
    await click(keylessButton('Templates', tools));
    await click(keylessButton('Create template from current chart', tools));
    await enterValue(byLabel('Template name', tools), 'Momentum');
    await click(keylessButton('Save template', tools));
    await click(byLabel('Pin Momentum', tools));
    await click(keylessButton('Timeframes', tools));
    await click(keylessButton('W', tools));
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '1W');

    await openChartAction('Add');
    const alternate = byLabel('Chart tools', panel);
    await click(keylessButton('Chart Types', alternate));
    await click(keylessButton('Classic HLC', alternate));
    assert.equal(savedPanels()?.[0].chartSettings?.type, 'classicHlc');

    await openChartAction('Add');
    const applyTemplate = byLabel('Chart tools', panel);
    await click(keylessButton('Templates', applyTemplate));
    await click(keylessButton('Momentum', applyTemplate));
    assert.equal(savedPanels()?.[0].chartSettings?.type, 'candlestick');
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '1W');
    assert.deepEqual(JSON.parse(localStorage.getItem(storageKey)!).chartLibrary.templates.map((item: { name: string }) => item.name), ['Momentum']);

    await click(await catalogItem('Watchlist'));
    assert.equal(panelsIn(grid).length, 2);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart' }, { kind: 'watchlist', x: 8, y: 0, w: 6, h: 8 }]);
  });

  it('gerencia templates do Add com ícone, ticker, período, sobrescrita e exclusão do pin', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 16, h: 12 }]);
    const savedState = () => JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    const dashboard = (state: Workspace) => state.looseDashboards.find(item => item.id === dashboardId)!;
    let state = savedState();
    dashboard(state).marketData = { ...marketFixture(), symbol: 'ORBX' };
    localStorage.setItem(storageKey, JSON.stringify(state));
    let grid = await open();
    const picker = async (section: string) => {
      await click(byLabel('Add', grid));
      const tools = byLabel('Chart tools', grid);
      await click(keylessButton(section, tools));
      return tools;
    };
    let tools = await picker('Timeframes');
    await enterValue(byLabel('Search chart tools', tools), '39m');
    await key(byLabel('Search chart tools', tools), 'Enter');
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '39m');
    tools = await picker('Templates');
    await click(keylessButton('Create template from current chart', tools));
    await enterValue(byLabel('Template name', tools), 'Timing');
    await enterValue(byLabel('Template toolbar icon', tools), 'T1');
    const option = (label: string) => [...tools.querySelectorAll('label')].find(item => item.textContent?.startsWith(label))!.querySelector('input[type="checkbox"]')!;
    await click(option('Include ticker'));
    await click(option('Include timeframe'));
    await click(keylessButton('Save template', tools));
    await click(byLabel('Pin Timing', tools));
    await click(byLabel('Edit template Timing', tools));
    await enterValue(byLabel('Template name', tools), 'Timing v2');
    await click(keylessButton('Save settings', tools));
    const { id } = savedState().chartLibrary!.templates[0];
    assert.partialDeepStrictEqual(savedState().chartLibrary!.templates[0], { name: 'Timing v2', icon: 'T1', symbol: 'ORBX', timeframe: '39m' });
    await key(tools, 'Escape');

    tools = await picker('Chart Types');
    await click(keylessButton('Heikin-Ashi', tools));
    tools = await picker('Indicators');
    assert.ok(byLabel('Momentum', tools));
    await click(keylessButton('SMA 50', tools));
    await click(keylessButton('Remove indicator', byLabel('SMA 50 settings')));
    assert.equal(savedPanels()?.[0].chartSettings?.indicators.some(item => item.kind === 'sma'), false);
    tools = await picker('Templates');
    await click(byLabel('Edit template Timing v2', tools));
    await click(keylessButton('Overwrite from chart', tools));
    await click(keylessButton('Confirm overwrite', tools));
    assert.equal(savedState().chartLibrary?.templates[0].settings.type, 'heikinAshi');

    await cleanup();
    state = savedState();
    const savedChart = dashboard(state).panels![0].chartSettings!;
    dashboard(state).marketData = { ...marketFixture(), symbol: 'NRTX' };
    dashboard(state).panels![0].chartSettings = { ...savedChart, type: 'area', timeframe: '1D' };
    localStorage.setItem(storageKey, JSON.stringify(state));
    grid = await open();
    tools = await picker('Templates');
    await click(keylessButton('Timing v2', tools));
    assert.equal(dashboard(savedState()).marketData?.symbol, 'ORBX');
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '39m');
    assert.equal(savedPanels()?.[0].chartSettings?.type, 'heikinAshi');
    tools = await picker('Templates');
    await click(byLabel('Edit template Timing v2', tools));
    await click(keylessButton('Delete template', tools));
    await click(keylessButton('Confirm delete', tools));
    assert.equal(savedState().chartLibrary?.templates.length, 0);
    assert.equal(savedState().chartLibrary?.favorites.includes('template:' + id), false);
  });

  it('linka os painéis pela cor: só a mesma cor segue o ativo', async () => {
    seed([
      { id: 'c1', kind: 'chart', x: 0, y: 0, w: 7, h: 8 },
      { id: 'c2', kind: 'chart', x: 7, y: 0, w: 7, h: 8 },
    ]);
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const dash = state.looseDashboards.find(item => item.id === dashboardId)!;
    dash.marketData = { ...DEFAULT_MARKET,
      lists: [...DEFAULT_MARKET.lists, { id: 'extra', name: 'Extra', folderId: null, symbols: ['ORBX', 'NRTX'] }], symbol: 'ORBX' };
    localStorage.setItem(storageKey, JSON.stringify(state));
    const grid = await open();
    const [first, second] = allByLabel('Chart', grid);
    const shownSymbol = (panel: Element) =>
      panel.querySelector('[aria-label$="chart with simulated data"]')!.getAttribute('aria-label')!.split(' ')[0];
    const pick = async (panel: Element, ticker: string) => {
      await click(byLabel('Search symbol', panel));
      await enterValue(byLabel('Symbol', panel), ticker);
      await click(keylessButton(ticker, byLabel('Symbol results', panel)));
    };

    // Ambos começam amarelos (mesmo grupo), então seguem o mesmo ativo.
    assert.equal(shownSymbol(first), 'ORBX');
    assert.equal(shownSymbol(second), 'ORBX');
    await pick(first, 'NRTX');
    assert.equal(shownSymbol(first), 'NRTX');
    assert.equal(shownSymbol(second), 'NRTX');

    // Pintando o segundo de vermelho, ele sai do grupo amarelo e deixa de seguir.
    await click(byLabel('Link color: Yellow', second));
    await click(byLabel('Red', second));
    assert.equal(shownSymbol(second), 'NRTX');
    await pick(first, 'ORBX');
    assert.equal(shownSymbol(first), 'ORBX');
    assert.equal(shownSymbol(second), 'NRTX');

    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const savedDash = saved.looseDashboards.find(item => item.id === dashboardId)!;
    assert.equal(savedDash.panels!.find(panel => panel.id === 'c2')!.color, 'red');
    assert.equal(savedDash.marketData!.symbol, 'ORBX');
    assert.equal(savedDash.marketData!.linkSymbols!.red, 'NRTX');
  });

  it('salva as posições dos atalhos do Chart e mantém as vagas entre eles', async t => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    state.chartLibrary = { favorites: ['type:candlestick', 'timeframe:1W'], templates: [] };
    localStorage.setItem(storageKey, JSON.stringify(state));
    const readWidth = Object.getOwnPropertyDescriptor(window.Element.prototype, 'clientWidth')!.get!;
    let toolbarWidth = 162;
    t.mock.getter(window.Element.prototype, 'clientWidth', function (this: Element) {
      return this.classList.contains('chart-shortcuts') ? toolbarWidth : readWidth.call(this);
    });
    let grid = await open();
    const toolbar = grid.querySelector<HTMLElement>('.chart-shortcuts')!;
    setBox(toolbar, 162, 21);
    const candles = byLabel('Candles', toolbar) as HTMLButtonElement;
    const weekly = byLabel('Weekly', toolbar) as HTMLButtonElement;
    // A lupa e o + são pins normais nas duas primeiras vagas (migração), então os favoritos começam na coluna 3.
    assert.equal(candles.style.gridColumn, '3');
    assert.equal(weekly.style.gridColumn, '4');
    assert.equal(toolbar.querySelectorAll('.chart-shortcut-slot').length, 0);

    await pointer(candles, 'pointerdown', 67, 10);
    await pointer(candles, 'pointermove', 148, 10);
    assert.equal(toolbar.querySelectorAll('.chart-shortcut-slot').length, 6);
    assert.equal(toolbar.querySelector<HTMLElement>('[data-target]')?.style.gridColumn, '6');
    await pointer(candles, 'pointerup', 148, 10);
    await dispatch(candles, new window.MouseEvent('click', { bubbles: true, detail: 1 }));
    assert.equal(toolbar.querySelectorAll('.chart-shortcut-slot').length, 0);
    assert.equal(candles.style.gridColumn, '6');
    assert.equal(savedPanels()?.[0].chartSettings?.type, undefined);

    await pointer(candles, 'pointerdown', 148, 10);
    await pointer(candles, 'pointermove', 94, 10);
    await pointer(candles, 'pointerup', 94, 10);
    assert.equal(candles.style.gridColumn, '4');
    assert.equal(weekly.style.gridColumn, '6');

    await pointer(weekly, 'pointerdown', 148, 10);
    await pointer(weekly, 'pointermove', 94, 10);
    await pointer(weekly, 'pointercancel', 94, 10);
    assert.equal(weekly.style.gridColumn, '6');
    assert.equal(toolbar.querySelectorAll('.chart-shortcut-slot').length, 0);

    await click(byLabel('Add', grid));
    const picker = byLabel('Chart tools', grid);
    await click(keylessButton('Chart Types', picker));
    await click(byLabel('Pin Line', picker));
    assert.deepEqual(JSON.parse(localStorage.getItem(storageKey)!).chartLibrary.favoriteSlots, {
      'action:search': 0, 'action:add': 1, 'type:candlestick': 3, 'timeframe:1W': 5, 'type:line': 2,
    });
    await cleanup();
    grid = await open();
    const restored = grid.querySelector<HTMLElement>('.chart-shortcuts')!;
    assert.equal((byLabel('Weekly', restored) as HTMLButtonElement).style.gridColumn, '6');
    await click(byLabel('Candles', restored));
    assert.equal(savedPanels()?.[0].chartSettings?.type, 'candlestick');

    await cleanup();
    toolbarWidth = 81;
    grid = await open();
    const narrow = grid.querySelector<HTMLElement>('.chart-shortcuts')!;
    assert.equal(allByLabel('Weekly', narrow).length, 0);
    await click(byLabel('Options for Chart', grid));
    const actions = byLabel('Actions for Chart', grid);
    assert.doesNotMatch(actions.textContent!, /Pinned shortcuts|Weekly/);
    await click(byLabel('Add', grid));
    const narrowPicker = byLabel('Chart tools', grid);
    await click(keylessButton('Timeframes', narrowPicker));
    assert.equal(byLabel('Unpin Weekly', narrowPicker).getAttribute('aria-pressed'), 'true');

    await cleanup();
    toolbarWidth = 162;
    grid = await open();
    const wide = grid.querySelector<HTMLElement>('.chart-shortcuts')!;
    assert.equal((byLabel('Weekly', wide) as HTMLButtonElement).style.gridColumn, '6');
  });

  it('restaura desenhos e guarda as propriedades e os padrões do Chart', async () => {
    const { DEFAULT_CHART } = await import('../chart/chartSettings.ts');
    const { Drawing } = await import('../chart/engine/drawings/drawing.ts');
    const horizontal = Drawing.create('horizontalLine', [{ time: Date.UTC(2026, 10, 26) / 1000, price: 120 }]).toSpec();
    const fib = Drawing.create('fibRetracement', [
      { time: Date.UTC(2026, 10, 20) / 1000, price: 108 }, { time: Date.UTC(2026, 10, 26) / 1000, price: 120 },
    ]).toSpec();
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8,
      chartSettings: { ...DEFAULT_CHART, drawingBook: { demo: [horizontal, fib] } } }]);
    let grid = await open();

    async function drawingList() {
      await click(byLabel('Add', grid));
      const picker = byLabel('Chart tools', grid);
      await click(keylessButton('Drawings', picker));
      await click(keylessButton('Drawings on this chart', picker));
      return byLabel('Drawings on this chart', grid);
    }

    let list = await drawingList();
    await click(byLabel('Select Horizontal Line', list));
    await click(keylessButton('Close', list));
    const toolbar = byLabel('Drawing toolbar', grid);
    const width = byLabel('Line width', toolbar) as HTMLSelectElement;
    width.value = '3';
    await dispatch(width, new window.Event('change', { bubbles: true }));
    assert.equal(savedPanels()?.[0].chartSettings?.drawingBook?.demo[0].style.lineWidth, 3);
    await click(byLabel('Templates', toolbar));
    const templates = byLabel('Drawing templates', grid);
    await enterValue(byLabel('Drawing template name', templates), 'Wide line');
    await click(keylessButton('Save as template', templates));
    assert.equal(JSON.parse(localStorage.getItem(storageKey)!).chartLibrary.drawingTemplates.horizontalLine[0].style.lineWidth, 3);
    width.value = '1';
    await dispatch(width, new window.Event('change', { bubbles: true }));
    await click(byLabel('Templates', toolbar));
    await click(keylessButton('Wide line', byLabel('Drawing templates', grid)));
    assert.equal(savedPanels()?.[0].chartSettings?.drawingBook?.demo[0].style.lineWidth, 3);
    await click(byLabel('Settings', toolbar));
    const editor = byLabel('Drawing settings', grid);
    await click(keylessButton('Coordinates', editor));
    const price = byLabel('#1 price', editor) as HTMLInputElement;
    price.value = '145.50';
    await dispatch(price, new window.FocusEvent('focusout', { bubbles: true }));
    await click(keylessButton('Visibility', editor));
    const daily = [...editor.querySelectorAll('label')].find(label => label.textContent?.trim() === '1D')!.querySelector('input')!;
    await click(daily);
    await click(keylessButton('Save as default', editor));
    await click(keylessButton('Close', editor));
    await key(byLabel('DEMO chart with simulated data', grid), 'Escape');

    list = await drawingList();
    await click(byLabel('Lock Horizontal Line', list));
    assert.equal((byLabel('Remove Horizontal Line', list) as HTMLButtonElement).disabled, true);
    await click(byLabel('Hide Horizontal Line', list));
    await click(byLabel('Select Horizontal Line', list));
    await click(byLabel('Select Fibonacci Retracement', list));
    assert.equal(list.querySelectorAll('input:checked').length, 2);
    await click(keylessButton('Clear all (1)', list));
    assert.equal(savedPanels()?.[0].chartSettings?.drawingBook?.demo.length, 1);
    await click(keylessButton('Undo', list));
    assert.equal(savedPanels()?.[0].chartSettings?.drawingBook?.demo.length, 2);
    await click(keylessButton('Redo', list));
    const saved = savedPanels()?.[0].chartSettings?.drawingBook?.demo;
    assert.deepEqual(saved?.map(item => [item.type, item.hidden, item.locked, item.points[0].price]), [['horizontalLine', true, true, 145.5]]);
    assert.equal(JSON.parse(localStorage.getItem(storageKey)!).chartLibrary.drawingDefaults.horizontalLine.options.visibleOn.includes('1D'), false);

    await cleanup();
    grid = await open();
    list = await drawingList();
    assert.ok(byLabel('Show Horizontal Line', list));
    assert.ok(byLabel('Unlock Horizontal Line', list));
    assert.doesNotMatch(list.textContent!, /Fibonacci/);
  });

  it('configura a Data Bar, sincroniza opções e restaura a aparência dos gráficos', async () => {
    seed([
      { id: 'chart-a', kind: 'chart', x: 0, y: 0, w: 16, h: 12 },
      { id: 'chart-b', kind: 'chart', x: 16, y: 0, w: 16, h: 12 },
    ]);
    let grid = await open();
    const settings = async (panel: Element) => {
      await click(byLabel('Options for Chart', panel));
      await click(keylessButton('Settings', byLabel('Actions for Chart', panel)));
      return byLabel('Chart settings', panel);
    };
    const first = panelsIn(grid)[0];
    let drawer = await settings(first);
    await click(keylessButton('Data Bar', drawer));
    await enterValue(byLabel('Search data points', drawer), 'Volume');
    const volume = [...drawer.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Volume')!.querySelector('input')!;
    const dollarVolume = [...drawer.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Dollar volume')!.querySelector('input')!;
    await click(volume);
    await click(dollarVolume);
    await key(byLabel('Reorder Dollar volume', drawer), 'ArrowUp');
    const custom = byLabel('Custom name for Dollar volume', drawer) as HTMLInputElement;
    await enterValue(custom, 'Turnover');
    await dispatch(custom, new window.FocusEvent('focusout', { bubbles: true }));
    assert.match(byLabel('Chart data bar', first).textContent!, /^Turnover.*Volume/);
    await click(byLabel('Add rule for Dollar volume', drawer));
    await enterValue(byLabel('Dollar volume rule 1 value', drawer), '1K');
    const ruleColor = [...drawer.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Dollar volume rule 1 text')!.querySelector('input')!;
    await enterValue(ruleColor, '#ff0000');
    assert.equal(byLabel('Chart data bar', first).querySelector('span')?.style.color, 'rgb(255, 0, 0)');
    await click(keylessButton('Display', drawer));
    const sync = byLabel('Sync in dashboard', drawer);
    await click(sync.querySelector('label input')!);
    await key(drawer, 'Escape');
    await click(byLabel('Add', first));
    const picker = byLabel('Chart tools', first);
    await click(keylessButton('Timeframes', picker));
    await click(keylessButton('W', picker));
    assert.deepEqual(savedPanels()?.map(panel => panel.chartSettings?.timeframe), ['1W', '1W']);
    drawer = await settings(first);
    await click(keylessButton('Apply appearance to all charts on this dashboard', drawer));
    assert.match(byLabel('Chart data bar', panelsIn(grid)[1]).textContent!, /^Turnover.*Volume/);
    const priceScale = [...drawer.querySelectorAll('label')].find(label => label.textContent?.startsWith('Price scale'))!.querySelector('select')!;
    priceScale.value = 'log';
    await dispatch(priceScale, new window.Event('change', { bubbles: true }));
    assert.equal(savedPanels()?.[0].chartSettings?.appearance.scale, 'log');
    await click(keylessButton('Reset Chart to defaults', drawer));
    await click(keylessButton('Confirm reset', drawer));
    assert.equal(savedPanels()?.[0].chartSettings?.appearance.scale, 'linear');
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '1W');
    assert.equal(allByLabel('Chart data bar', first).length, 1);

    await cleanup();
    grid = await open();
    assert.match(byLabel('Chart data bar', panelsIn(grid)[1]).textContent!, /^Turnover.*Volume/);
    drawer = await settings(panelsIn(grid)[0]);
    await click(keylessButton('Data Bar', drawer));
    await click(keylessButton('Clear Data Bar', drawer));
    assert.equal(allByLabel('Chart data bar', panelsIn(grid)[0]).length, 0);
    assert.equal(allByLabel('Chart data bar', panelsIn(grid)[1]).length, 1);
    assert.equal(savedPanels()?.[0].chartSettings?.appearance.dataBar?.styles?.dollarVolume?.label, 'Turnover');
  });

  it('oculta estudos em revisão ao restaurar o gráfico e os templates existentes', async () => {
    const { DEFAULT_CHART, newIndicator } = await import('../chart/chartSettings.ts');
    const rmv = newIndicator('rmv', 'rmv');
    const chartSettings = { ...DEFAULT_CHART, indicators: [rmv] };
    seed([{ id: 'chart', title: 'Old name', kind: 'chart', x: 0, y: 0, w: 8, h: 8, chartSettings }]);
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    state.chartLibrary = { favorites: ['indicator:rmv'], templates: [{ id: 'legacy', name: 'Legacy', settings: chartSettings }] };
    localStorage.setItem(storageKey, JSON.stringify(state));
    const grid = await open();
    const panel = byLabel('Chart', grid);
    assert.equal(panel.querySelector('header h2'), null);
    assert.doesNotMatch(panel.textContent!, /RMV|Measured Volatility/);
    await click(byLabel('Add', panel));
    const tools = byLabel('Chart tools', panel);
    await click(keylessButton('Indicators', tools));
    assert.doesNotMatch(tools.textContent!, /RMV|Measured Volatility/);
    await click(keylessButton('Templates', tools));
    await click(keylessButton('Legacy', tools));
    assert.doesNotMatch(panel.textContent!, /RMV|Measured Volatility/);
    assert.deepEqual(savedPanels()?.[0].chartSettings?.indicators, [rmv]);
    assert.deepEqual(JSON.parse(localStorage.getItem(storageKey)!).chartLibrary.favorites, ['indicator:rmv']);
  });

  it('guarda defaults e permite reabrir um indicador oculto por intervalo', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const grid = await open();
    const chart = byLabel('Interactive chart', grid);
    await click(byLabel('SMA 50', chart));
    const editor = byLabel('SMA 50 settings', grid);
    const input = editor.querySelector('input[type="number"]') as HTMLInputElement;
    input.value = '32';
    await dispatch(input, new window.FocusEvent('focusout', { bubbles: true }));
    await click(keylessButton('Style', editor));
    const legend = [...editor.querySelectorAll('label')].find(label => label.textContent?.startsWith('Legend values'))!.querySelector('input')!;
    await click(legend);
    assert.match(byLabel('SMA 32', chart).textContent!, /SMA 32 [0-9]/);

    await click(keylessButton('Visibility', editor));
    const daily = [...editor.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Days')!.querySelector('input')!;
    await click(daily);
    const hidden = byLabel('SMA 32', chart);
    assert.equal(hidden.hasAttribute('data-off-timeframe'), true);
    assert.equal(hidden.textContent, 'SMA 32');
    await click(keylessButton('Defaults', editor));
    await click(keylessButton('Save as default', editor));
    await key(editor, 'Escape');

    await click(byLabel('Add', grid));
    const picker = byLabel('Chart tools', grid);
    await click(keylessButton('Indicators', picker));
    await click(keylessButton('Simple Moving Average', picker));
    const instances = savedPanels()![0].chartSettings!.indicators.filter(item => item.kind === 'sma');
    assert.equal(instances.length, 2);
    assert.notEqual(instances[0].id, instances[1].id);
    assert.deepEqual(instances.map(item => [item.period, item.visibility?.Days.on]), [[32, false], [32, false]]);
    assert.ok(instances.every(item => item.outputs?.legendValues));

    await click(hidden);
    const reopened = byLabel('SMA 32 settings', grid);
    await click(keylessButton('Visibility', reopened));
    const restoredDaily = [...reopened.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Days')!.querySelector('input')!;
    await click(restoredDaily);
    assert.equal(hidden.hasAttribute('data-off-timeframe'), false);
  });

  it('adiciona os estudos do Lab e preserva as configurações individuais no Chart', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const grid = await open();
    const panel = byLabel('Chart', grid);
    const add = async (name: string) => {
      await click(byLabel('Add', panel));
      const picker = byLabel('Chart tools', panel);
      await click(keylessButton('Indicators', picker));
      await click(keylessButton(name, picker));
    };

    await add('Key Moving Averages');
    const chart = byLabel('Interactive chart', panel);
    await click(keylessButton('Key Moving Averages', chart));
    const kma = byLabel('Key Moving Averages settings', panel);
    await click(keylessButton('Weekly', kma));
    const row = kma.querySelector('fieldset')!;
    const lower = [...row.querySelectorAll('label')].find(label => label.textContent?.includes('Lower TF'))!.querySelector('input')!;
    await click(lower);
    assert.equal(savedPanels()?.[0].chartSettings?.indicators.find(item => item.kind === 'kma')?.kma?.lines['1W'][0].lowerTf, true);
    await key(kma, 'Escape');

    await add('Relative Strength Line');
    await click(keylessButton('RS Line · SPY', chart));
    const rs = byLabel('RS Line · SPY settings', panel);
    assert.equal(rs.textContent?.includes('Behind Price'), false);
    assert.match(rs.textContent!, /Simulated benchmark data/);
    const benchmark = [...rs.querySelectorAll('label')].find(label => label.textContent?.startsWith('Benchmark'))!.querySelector('select')!;
    benchmark.value = 'QQQ';
    await dispatch(benchmark, new window.Event('change', { bubbles: true }));
    assert.equal(savedPanels()?.[0].chartSettings?.indicators.find(item => item.kind === 'rsline')?.rs?.benchmark, 'QQQ');

    await cleanup();
    const reopened = await open();
    assert.ok(keylessButton('RS Line · QQQ', reopened));
    assert.ok(keylessButton('Key Moving Averages', reopened));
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
    assert.equal(allByLabel('Create panel', catalog()).length, 0);
    await click(settings);
    await click(byLabel('Add Apps settings', catalog()).querySelector('[role=menuitem]'));
    assert.equal(allByLabel('Add Apps settings', catalog()).length, 0);
    assert.equal(byLabel('Create panel', catalog()).previousElementSibling?.className, 'search-row');
    const name = byLabel('App name') as HTMLInputElement;
    setValue.call(name, 'Mapa de opções');
    await dispatch(name, new window.Event('input', { bubbles: true }));
    const section = byLabel('App category') as HTMLSelectElement;
    section.value = 'RESEARCH';
    await dispatch(section, new window.Event('change', { bubbles: true }));
    await click(byLabel('Create panel').querySelector('button[type=submit]'));
    assert.equal(category('RESEARCH').getAttribute('aria-expanded'), 'true');
    const added = [...catalog().querySelectorAll<HTMLButtonElement>('.apps-catalog-item')].find(item => item.textContent === 'Mapa de opções')!;
    await click(added);
    assert.equal(panelsIn(grid)[0].getAttribute('aria-label'), 'Mapa de opções');

    await cleanup();
    grid = await open();
    assert.equal(panelsIn(grid)[0].getAttribute('aria-label'), 'Mapa de opções');

    await click(allByLabel('Add Apps')[0]);
    await catalogItem('Watchlist');
    assert.equal(allByLabel('Options for Watchlist').length, 0);
    if (category('RESEARCH').getAttribute('aria-expanded') === 'true') await click(category('RESEARCH'));
    const freshSearch = document.getElementById('apps-search') as HTMLInputElement;
    setValue.call(freshSearch, 'research opcoes');
    await dispatch(freshSearch, new window.Event('input', { bubbles: true }));
    assert.equal(category('RESEARCH').getAttribute('aria-expanded'), 'true');
    assert.equal(category('CORE'), undefined);
    const options = byLabel('Options for Mapa de opções', catalog());
    await click(options);
    const actions = () => byLabel('Actions for Mapa de opções', catalog()).querySelector('[role=menuitem]');
    await click(actions());
    const confirmation = () => byLabel('Delete Mapa de opções', catalog());
    await click(confirmation().querySelector('button[type=button]'));
    assert.equal(document.activeElement, options);
    assert.equal(panelsIn(grid).length, 1);

    await click(options);
    await click(actions());
    await click(confirmation().querySelector('button[type=submit]'));
    assert.equal(allByLabel('Options for Mapa de opções').length, 0);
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

  it('Alerts e Profile abrem caixas compactas independentes do Add Apps', async () => {
    seed();
    await open();
    await click(allByLabel('Add Apps')[0]);
    await click(byLabel('Alerts'));
    const dropdown = () => document.getElementById('topbar-dropdown');
    assert.equal(dropdown()?.querySelector('h2')?.textContent, 'Alerts');
    assert.ok(catalog());
    await click(byLabel('Profile picture'));
    assert.equal(dropdown()?.querySelector('h2'), null);
    assert.ok(keylessButton('Profile', dropdown()!));
    await key(dropdown(), 'Escape');
    assert.equal(dropdown(), null);
    assert.ok(catalog());
  });

  it('adiciona a calculadora, calcula uma posição manual e restaura o resultado', async () => {
    seed();
    const stored = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    stored.looseDashboards.find(item => item.id === dashboardId)!.marketData = {
      ...DEFAULT_MARKET, watchMetrics: { MSFT: { PRICE: 492.85 } },
    };
    localStorage.setItem(storageKey, JSON.stringify(stored));
    let grid = await open();
    await click(allByLabel('Add Apps')[0]);
    await click(await catalogItem('Position Size Calculator'));
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'position-size', w: 8, h: 10 }]);
    const panel = panelsIn(grid)[0];
    for (const [label, value] of Object.entries({
      'Account Size': '100,000', 'Equity at Risk per Position in percent': '1', 'Max Position Size Allowed in percent': '25',
      'Entry Point': '50', 'Stop Loss Exit Price in dollars': '46.5', 'Profit Taking Price in dollars': '60',
    })) {
      const input = byLabel(label, panel) as HTMLInputElement;
      input.value = value;
      await dispatch(input, new window.FocusEvent('focusout', { bubbles: true }));
    }
    await click(keylessButton('Calculate', panel));
    await dispatch(panel.querySelector('form')!, new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.deepEqual([...panel.querySelectorAll('.position-size > dl dd')].map(item => item.textContent), ['285', '$14,250.00', '$997.50', '2.86R']);
    await cleanup();
    grid = await open();
    const restored = panelsIn(grid)[0];
    assert.equal(restored.querySelector('.position-size-shares dd')?.textContent, '285');
    const symbolLabel = [...restored.querySelectorAll('label')].find(label => label.textContent === 'Symbol');
    const symbol = symbolLabel?.control as HTMLInputElement;
    assert.ok(symbol);
    await enterValue(symbol, 'MSFT');
    await dispatch(symbol, new window.FocusEvent('focusout', { bubbles: true }));
    await click(keylessButton('Get Quote', restored));
    assert.equal((byLabel('Entry Point', restored) as HTMLInputElement).value, '492.85');
    assert.equal((byLabel('Stop Loss Exit Price in dollars', restored) as HTMLInputElement).value, '46.5');
    assert.equal((byLabel('Profit Taking Price in dollars', restored) as HTMLInputElement).value, '60');
  });

  it('mantém a calculadora utilizável nos dois destaques e prepara a postagem sem dados da conta', async t => {
    const title = 'Position Size Calculator';
    const settings = { linked: true, calculated: false, fraction: 'Quarter', symbol: 'AAPL', account: 80_123 } as const;
    seed([{ id: 'calculator', kind: 'position-size', x: 0, y: 0, w: 8, h: 10, positionSize: settings }]);
    const grid = await open();
    const openAction = async (label: string, scope: Element = grid) => {
      await click(byLabel(`Options for ${title}`, scope));
      await click(keylessButton(label, byLabel(`Actions for ${title}`, scope)));
    };
    await openAction('Share to X');
    const share = byLabel('Share to X', grid);
    const post = byLabel('Post text', share) as HTMLTextAreaElement;
    assert.match(post.value, /AAPL/);
    assert.doesNotMatch(post.value, /80123|80,123/);
    assert.match(share.querySelector('a')!.getAttribute('href')!, /^https:\/\/x\.com\/intent\/tweet\?text=/);
    await key(post, 'Escape');

    await openAction('Pop up');
    await click(keylessButton('Float on dashboard', byLabel(`Pop up ${title}`, grid)));
    const floating = byLabel(title, grid);
    assert.equal(floating.getAttribute('data-popup'), 'floating');

    const popupDocument = document.implementation.createHTMLDocument();
    const popup = Object.assign(new window.EventTarget(), { document: popupDocument, opener: window, close() {} });
    t.mock.method(window, 'open', () => popup);
    await openAction('Pop up', floating);
    await click(keylessButton('Open in separate window', byLabel(`Pop up ${title}`, floating)));
    const external = byLabel(title, popupDocument);
    const account = byLabel('Account Size', external) as HTMLInputElement;
    assert.equal(account.value, '80,123');
    account.value = '90000';
    await dispatch(account, new window.FocusEvent('focusout', { bubbles: true }));
    await click(byLabel(`Return ${title} to dashboard`, external));
    assert.equal((byLabel('Account Size', byLabel(title, grid)) as HTMLInputElement).value, '90,000');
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
    const options = byLabel('Options for Chart', panel);
    const move = byLabel('Move Chart', panel);
    assert.equal(move.textContent, '');
    assert.equal(panel.querySelector('.grid-panel-grip, .grid-panel-remove'), null);

    await pointer(options, 'pointerdown', 10, 10);
    await pointer(options, 'pointermove', 80, 10);
    await pointer(options, 'pointerup', 80, 10);
    assert.deepEqual(savedPanels(), [chart]);

    await pointer(move, 'pointerdown', 10, 10);
    await pointer(move, 'pointermove', 70, 10);
    await pointer(move, 'pointerup', 70, 10);
    assert.deepEqual(savedPanels(), [{ ...chart, x: 2 }]);

    async function action(title: string, label: string) {
      await click(byLabel(`Options for ${title}`));
      const items = [...byLabel(`Actions for ${title}`).querySelectorAll('[role=menuitem]')];
      assert.deepEqual(items.map(item => item.textContent?.trim()), ['Search symbol', 'Add', 'Pop up', 'Settings', 'Size', 'Delete']);
      return items.find(item => item.textContent?.trim() === label)!;
    }

    const popupDocument = document.implementation.createHTMLDocument();
    const popup = Object.assign(new window.EventTarget(), { document: popupDocument, opener: window, close() {} });
    const popUp = t.mock.method(window, 'open', () => popup);
    await click(await action('Chart', 'Pop up'));
    await click(keylessButton('Float on dashboard', byLabel('Pop up Chart')));
    const floating = byLabel('Chart', grid);
    assert.equal(floating.getAttribute('data-popup'), 'floating');
    const left = floating.style.left;
    await key(byLabel('Move Chart', floating), 'ArrowRight');
    assert.notEqual(floating.style.left, left);
    await click(byLabel('Options for Chart', floating));
    await click(keylessButton('Return to dashboard', byLabel('Actions for Chart', floating)));
    assert.equal(byLabel('Chart', grid).hasAttribute('data-popup'), false);

    await click(await action('Chart', 'Pop up'));
    await click(keylessButton('Open in separate window', byLabel('Pop up Chart')));
    assert.equal(popUp.mock.callCount(), 1);
    assert.equal(popupDocument.title, 'Chart');
    assert.equal(popupDocument.querySelectorAll('.chart-panel-canvas canvas').length, 3);
    const canvases = [...popupDocument.querySelectorAll('canvas')];
    assert.equal(panelsIn(grid).length, 0);
    await dispatch(popup, new window.Event('pagehide'));
    assert.equal(panelsIn(grid).length, 1);
    assert.ok(canvases.every(canvas => !canvas.isConnected && canvas.width === 0));

    await click(await action('Chart', 'Settings'));
    const settings = byLabel('Chart settings', grid);
    assert.equal(settings.querySelector('[aria-label="Panel name"]'), null);
    await key(settings, 'Escape');
    await cleanup();
    grid = await open();
    assert.equal(byLabel('Chart', grid).querySelector('h2'), null);

    await click(await action('Chart', 'Delete'));
    assert.equal(panelsIn(grid).length, 0);
    assert.deepEqual(savedPanels(), []);
  });

  it('usa os controles reais de Notes na janela e mantém os dados ao encaixar de volta', async t => {
    seed([{ id: 'notes', kind: 'notes', x: 0, y: 0, w: 8, h: 8 }]);
    const grid = await open();
    const popupDocument = document.implementation.createHTMLDocument();
    const popup = Object.assign(new window.EventTarget(), { document: popupDocument, opener: window, close() {} });
    t.mock.method(window, 'open', () => popup);
    await click(byLabel('Options for Notes', grid));
    await click(keylessButton('Pop up', byLabel('Actions for Notes', grid)));
    await click(keylessButton('Open in separate window', byLabel('Pop up Notes', grid)));
    const external = byLabel('Notes', popupDocument);
    await createNoteItem(external, 'New general');
    await enterValue(byLabel('Note title', external), 'Note from separate window');
    await click(byLabel('Return Notes to dashboard', external));
    assert.match(byLabel('All notes', byLabel('Notes', grid)).textContent!, /Note from separate window/);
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

    const edge = byLabel('Resize Watchlist from the right edge');
    await pointer(edge, 'pointerdown', 420, 100);
    await pointer(edge, 'pointermove', 420 + 30 * 2, 100);
    await pointer(edge, 'pointerup', 420 + 30 * 2, 100);
    const corner = byLabel('Resize Watchlist from the bottom-right corner');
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
    const corner = byLabel('Resize Chart from the bottom-right corner');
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
  beforeEach(seedMarkets);

  it('abre o menu do ativo e deixa o botão direito padrão no fundo do dashboard', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    const table = byLabel('Watchlist assets', grid);
    const context = (element: Element) => dispatch(element, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 150, clientY: 120 }));
    const assetMenu = async () => { await context(keylessButton('ORBX', table)); return byLabel('Actions for ORBX', grid); };
    const menu = await assetMenu();
    assert.deepEqual([...menu.querySelectorAll('button')].map(button => button.textContent), ['Add alert', 'Create note', 'Show news', 'Show fundamentals', 'Show seasonality', 'Add to', 'Move to', 'Copy', 'Delete']);
    assert.equal(document.querySelector('[aria-label="Dashboard actions"]'), null);
    await click(keylessButton('Show seasonality', menu));
    const seasonality = byLabel('Seasonality for ORBX', grid);
    assert.match(seasonality.textContent!, /No seasonality data available for ORBX/);
    await key(seasonality, 'Escape');
    await click(keylessButton('Create note', await assetMenu()));
    const note = byLabel('Create note for ORBX', grid);
    await enterValue(byLabel('Note title', note), 'Nota criada pelo ativo');
    await key(byLabel('Note title', note), 'Escape');
    await click(keylessButton('Add alert', await assetMenu()));
    const alert = byLabel('Add alert for ORBX', grid);
    await enterValue(byLabel('Target price', alert), '125');
    await click(keylessButton('Save alert', alert));
    await click(byLabel('Alerts'));
    assert.match(document.getElementById('topbar-dropdown')!.textContent!, /ORBX.+125/);
    await click(byLabel('Alerts'));
    await click(keylessButton('Add to', await assetMenu()));
    await click(keylessButton('Sectors', byLabel('Add to watchlist', grid)));
    assert.ok(byLabel('1 assets in Sectors', grid));
    await click(keylessButton('Move to', await assetMenu()));
    await click(keylessButton('After hours', byLabel('Move to watchlist', grid)));
    assert.ok(byLabel('1 assets in Universe', grid));
    assert.ok(byLabel('1 assets in After hours', grid));
    await click(keylessButton('After hours', byLabel('Folders and watchlists', grid)));
    await context(keylessButton('ORBX', byLabel('Watchlist assets', grid)));
    await click(keylessButton('Delete', byLabel('Actions for ORBX', grid)));
    await click(keylessButton('Delete', byLabel('Remove ORBX from After hours', grid)));
    assert.ok(byLabel('0 assets in After hours', grid));
    const background = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await dispatch(grid, background);
    assert.equal(background.defaultPrevented, false);
    assert.equal(document.querySelector('[aria-label="Dashboard actions"]'), null);
  });

  it('desloca as colunas fora das linhas e deixa a rolagem vertical sobre os ativos', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    const table = byLabel('Watchlist assets', grid);
    const viewport = table.parentElement!;
    Object.defineProperties(viewport, { clientWidth: { value: 240 }, scrollWidth: { value: 800 } });
    await dispatch(viewport, new window.Event('scroll'));
    const wheel = () => new window.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 80 });
    const headerWheel = wheel();
    await dispatch(table.querySelector('thead th')!, headerWheel);
    assert.equal(viewport.scrollLeft, 80);
    assert.equal(headerWheel.defaultPrevented, true);
    await dispatch(byLabel('Search assets', grid), wheel());
    assert.equal(viewport.scrollLeft, 160);
    const sidebarWheel = wheel();
    const sidebar = byLabel('Folders and watchlists', grid);
    await dispatch(keylessButton('Universe', watchlistRow('Universe', sidebar)), sidebarWheel);
    assert.equal(viewport.scrollLeft, 160);
    assert.equal(sidebarWheel.defaultPrevented, false);
    const rowWheel = wheel();
    await dispatch(table.querySelector('tbody td')!, rowWheel);
    assert.equal(viewport.scrollLeft, 160);
    assert.equal(rowWheel.defaultPrevented, false);
  });

  it('ajusta e restaura os tamanhos da lateral e da tabela separadamente', async () => {
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const folder = state.folders.find(folder => folder.name === 'Markets')!;
    const dashboard = folder.dashboards[0];
    const watchlist = dashboard.panels!.find(panel => panel.kind === 'watchlist')!;
    watchlist.large = true;
    state.activeFolderId = folder.id;
    state.activeDashboardId = dashboard.id;
    localStorage.setItem(storageKey, JSON.stringify(state));
    const view = await render(<App />);
    const grid = byLabel('Panels for Markets');
    const table = () => grid.querySelector('.market-watch-content')!;
    const sidebar = () => grid.querySelector('.market-watch-tree')!;
    async function openSize() {
      await click(byLabel('Options for Watchlist', grid));
      await click(keylessButton('Size', byLabel('Actions for Watchlist', grid)));
      return byLabel('Size of Watchlist', grid);
    }
    assert.equal(sidebar().getAttribute('data-size'), 'large');
    assert.equal(table().getAttribute('data-size'), 'large');
    const sizes = await openSize();
    await click(keylessButton('Medium', byLabel('Watchlist table', sizes)));
    assert.equal(sidebar().getAttribute('data-size'), 'large');
    assert.equal(table().getAttribute('data-size'), 'normal');
    await click(keylessButton('Small', byLabel('Folders and watchlists', await openSize())));
    assert.equal(sidebar().getAttribute('data-size'), 'small');
    assert.equal(table().getAttribute('data-size'), 'normal');
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Panels for Markets');
    assert.equal(restored.querySelector('.market-watch-tree')?.getAttribute('data-size'), 'small');
    assert.equal(restored.querySelector('.market-watch-content')?.getAttribute('data-size'), 'normal');
  });

  it('salva e alterna os templates de Metrics no topo de Customize', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const metrics = byLabel('Metrics', byLabel('Panels for Markets'));
    const trigger = keylessButton('Customize', metrics);
    await click(trigger);
    const customize = byLabel('Customize Metrics', metrics);
    const profiles = byLabel('Metrics templates', customize);
    assert.equal(customize.querySelector('.action-menu-scroll')?.firstElementChild, profiles);
    assert.doesNotMatch(customize.textContent!, /Text style/);
    await click(keylessButton('New profile', profiles));
    await enterValue(byLabel('Profile name', profiles), 'Deep research');
    await click(keylessButton('Save', profiles));
    assert.equal(keylessButton('Deep research', profiles).getAttribute('aria-checked'), 'true');
    assert.equal(metrics.querySelector('.market-metrics, .market-quarterly'), null);
    await click(byLabel('Pin Deep research', profiles));
    assert.equal(byLabel('Unpin Deep research', profiles).getAttribute('aria-pressed'), 'true');
    assert.equal(profiles.querySelector('[role="menuitemradio"]')?.textContent, 'Deep research');
    await click(keylessButton('Composite Rating', customize));
    assert.deepEqual([...metrics.querySelectorAll('.market-metrics dt')].map(item => item.textContent), ['Composite Rating']);
    await click(keylessButton('Results table', customize));
    await click(keylessButton('Annual', customize));
    assert.ok(byLabel('Annual results', metrics));
    await click(keylessButton('Default', profiles));
    assert.ok(byLabel('Quarterly results', metrics));
    assert.match(metrics.querySelector('.market-metrics')!.textContent!, /Composite Rating/);
    await click(keylessButton('Deep research', profiles));
    await cleanup();
    await render(<App />);
    const restored = byLabel('Metrics', byLabel('Panels for Markets'));
    assert.ok(byLabel('Annual results', restored));
    assert.deepEqual([...restored.querySelectorAll('.market-metrics dt')].map(item => item.textContent), ['Composite Rating']);
    await click(keylessButton('Customize', restored));
    const restoredProfiles = byLabel('Metrics templates', restored);
    assert.equal(byLabel('Unpin Deep research', restoredProfiles).getAttribute('aria-pressed'), 'true');
    await click(byLabel('Options for Deep research', restoredProfiles));
    await click(keylessButton('Delete template', byLabel('Metrics template options', restoredProfiles)));
    await click(keylessButton('Delete', byLabel('Confirm deletion of Deep research', restoredProfiles)));
    assert.doesNotMatch(restoredProfiles.textContent!, /Deep research/);
    assert.ok(byLabel('Quarterly results', restored));
  });

  it('salva templates independentes e abre os 50 maiores do setor com opção de ver todos', async () => {
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const market = state.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData!;
    market.companies = { ORBX: { sector: 'Industrials', ceo: 'Test executive', websites: ['https://example.com'],
      fundCounts: Object.fromEntries(Array.from({ length: 6 }, (_, index) => ['2025-01-0' + (index + 1), index])) } };
    for (let index = 1; index <= 50; index++) {
      market.companies['TEST' + index] = { sector: 'Industrials' };
      market.watchMetrics!['TEST' + index] = { MARKET_CAP: index };
    }
    localStorage.setItem(storageKey, JSON.stringify(state));
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    const add = byLabel('Add column', grid);
    const table = byLabel('Watchlist assets', grid);
    await click(add);
    await click(keylessButton('Sector', grid));
    await click(keylessButton('Industrials', table));
    assert.equal(table.querySelectorAll('tbody tr').length, 50);
    assert.equal(table.querySelector('tbody th')?.textContent, 'TEST50');
    await click(keylessButton('Show all', grid));
    assert.equal(table.querySelectorAll('tbody tr').length, 51);
    await click(byLabel('Back to watchlist', grid));
    assert.equal(table.querySelectorAll('tbody tr').length, 2);
    await click(keylessButton('ORBX', table));
    const metrics = byLabel('Metrics', grid);
    await click(byLabel('Company profile', metrics));
    assert.match(byLabel('Company information', metrics).textContent!, /Test executive/);
    await click(keylessButton('No. of Funds', metrics));
    assert.equal(metrics.querySelectorAll('time').length, 5);
    assert.equal(metrics.querySelector('time')?.dateTime, '2025-01-06');
    await click(add);
    assert.equal(grid.querySelector('[aria-label="Template name"]'), null);
    await click(keylessButton('Add template', grid.querySelector('[role="menu"][aria-label="Add column"]')!));
    await enterValue(byLabel('Template name', grid), 'Layout A');
    await dispatch(byLabel('Template name', grid).closest('form')!, new window.Event('submit', { bubbles: true, cancelable: true }));
    await key(byLabel('Search columns', grid), 'Escape');
    await click(keylessButton('Sectors', grid));
    assert.equal(byLabel('Watchlist assets', grid).querySelector('th[data-column="Sector"]'), null);
    await click(byLabel('Add column', grid));
    await click(keylessButton('Layout A', grid));
    assert.ok(byLabel('Watchlist assets', grid).querySelector('th[data-column="Sector"]'));
    await click(byLabel('Add column', grid));
    await click(byLabel('Options for Layout A', grid));
    await click(keylessButton('Delete template', byLabel('Watchlist template options', grid)));
    await click(keylessButton('Delete', byLabel('Confirm deletion of Layout A', grid)));
    assert.equal(grid.querySelector('[aria-label="Options for Layout A"]'), null);
    assert.ok(byLabel('Watchlist assets', grid).querySelector('th[data-column="Sector"]'));
    await click(keylessButton('Industry', grid));
    await click(keylessButton('Universe', watchlistRow('Universe', grid)));
    assert.equal(byLabel('Watchlist assets', grid).querySelector('th[data-column="Industry"]'), null);
  });
  it('restaura um dashboard com cores antigas e usa o ativo da Watchlist nos gráficos', async () => {
    const watchlist = { id: 'list', kind: 'watchlist', x: 0, y: 0, w: 12, h: 12, symbolGroup: 'red', panelSymbol: 'ORBX' };
    const chart = { id: 'chart', kind: 'chart', x: 12, y: 0, w: 12, h: 12, symbolGroup: 'none', panelSymbol: 'VELX' };
    seed([watchlist, chart]);
    const state = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    state.looseDashboards.find(dashboard => dashboard.id === dashboardId)!.marketData = {
      ...marketFixture(), listId: 'favorites', symbol: 'ORBX',
    };
    localStorage.setItem(storageKey, JSON.stringify(state));
    const grid = await open();
    assert.equal(grid.querySelector('[aria-label^="Symbol group for"]'), null);
    await click(keylessButton('NRTX', byLabel('Watchlist assets', grid)));
    assert.ok(byLabel('NRTX chart with simulated data', byLabel('Chart', grid)));
    assert.equal(savedPanels()?.length, 2);
    assert.ok(savedPanels()?.every(panel => !('symbolGroup' in panel) && !('panelSymbol' in panel)));
  });

  it('abre Markets com quatro caixas, lista apps e guarda pastas, ativos e notas', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    const folder = document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!;
    await click(folder);
    const grid = byLabel('Panels for Markets');
    assert.deepEqual([...panelsIn(grid)].map(panel => panel.getAttribute('aria-label')), ['Metrics', 'Notes', 'Chart', 'Watchlist']);

    await click(keylessButton('ORBX', grid));
    assert.equal(byLabel('Metrics', grid).querySelector('footer'), null);
    assert.ok(byLabel('ORBX chart with simulated data', byLabel('Chart', grid)));
    const notesPanel = byLabel('Notes', grid);
    await click(byLabel('Search notes', notesPanel));
    const noteSearch = byLabel('Note title search', notesPanel);
    await enterValue(noteSearch, 'check');
    assert.match(byLabel('All notes', notesPanel).textContent!, /Checklist/);
    assert.doesNotMatch(byLabel('All notes', notesPanel).textContent!, /Tale of tape/);
    await enterValue(noteSearch, '');
    await key(noteSearch, 'Escape');
    assert.equal(notesPanel.querySelector('[contenteditable]'), null);
    await click(keylessButton('Current', notesPanel));
    const note = byLabel('Notes for this asset', grid);
    note.textContent = 'Nota de teste';
    await dispatch(note, new window.Event('input', { bubbles: true }));
    for (const name of ['All', 'Current', 'Tale of tape', 'Checklist']) assert.ok(keylessButton(name, notesPanel));
    await enterValue(byLabel('Note title', notesPanel), 'Nota de abertura');
    await click(keylessButton('All', notesPanel));
    assert.equal(notesPanel.querySelector('[contenteditable]'), null);
    await click(byLabel('Note options ORBX · Nota de abertura', notesPanel));
    await click(keylessButton('Add to Favorites', byLabel('Note options', notesPanel)));
    const noteFavorite = keylessButton('ORBX · Nota de abertura', byLabel('Favorites', notesPanel));
    await dispatch(noteFavorite, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Delete', byLabel('Favorite options', notesPanel)));
    assert.doesNotMatch(byLabel('Favorites', notesPanel).textContent!, /Nota de abertura/);
    await createNoteItem(notesPanel, 'New folder');
    await enterValue(byLabel('Note folder name', notesPanel), 'Pesquisa de notas');
    await click(keylessButton('Save', byLabel('New note folder', notesPanel)));
    await click(byLabel('Note options ORBX · Nota de abertura', notesPanel));
    await click(keylessButton('Move to folder', byLabel('Note options', notesPanel)));
    const noteFolder = byLabel('Note folder', notesPanel) as HTMLSelectElement;
    await enterValue(noteFolder, noteFolder.options[1].value);
    await click(keylessButton('Save', byLabel('Move note to folder', notesPanel)));
    const folderOptions = byLabel('Folder options Pesquisa de notas', notesPanel);
    await click(folderOptions.previousElementSibling!);
    const noteList = byLabel('All notes', notesPanel);
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 1);
    await chooseNoteDate(notesPanel);
    const dateFilter = byLabel('Note date', notesPanel) as HTMLInputElement;
    const todayForNotes = dateFilter.value;
    assert.match(todayForNotes, /^\d{4}-\d{2}-\d{2}$/);
    await enterValue(dateFilter, '2000-01-01');
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 0);
    await enterValue(dateFilter, todayForNotes);
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 1);
    await enterValue(dateFilter, '');
    await click(keylessButton('All', notesPanel));
    await click(byLabel('Note flag ORBX · Nota de abertura', notesPanel));
    await click(byLabel('Red', byLabel('Note flag color', notesPanel)));
    await click(byLabel('Filter by flag color', notesPanel));
    await click(byLabel('Red', byLabel('Note color filter', notesPanel)));
    const row = noteList.querySelector('.market-note-row')!;
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 1);
    assert.equal(row.lastElementChild?.getAttribute('aria-label'), 'Note options ORBX · Nota de abertura');
    await click(byLabel('Filter by flag color', notesPanel));
    const flagsMenu = byLabel('Note color filter', notesPanel);
    assert.doesNotMatch(flagsMenu.textContent!, /All colors/);
    await click(keylessButton('All notes', flagsMenu));
    assert.equal(byLabel('Filter by flag color', notesPanel).getAttribute('data-flag'), null);
    await click(folderOptions);
    const folderMenu = byLabel('Folder options', notesPanel);
    await click(keylessButton('Rename folder', folderMenu));
    await enterValue(byLabel('Note folder name', notesPanel), 'Pesquisa');
    await click(keylessButton('Save', byLabel('Rename note folder', notesPanel)));
    await click(byLabel('Folder options Pesquisa', notesPanel));
    await click(keylessButton('Add to Favorites', byLabel('Folder options', notesPanel)));
    assert.match(byLabel('Favorites', notesPanel).textContent!, /📁Pesquisa/);
    await createNoteItem(notesPanel, 'New folder');
    await enterValue(byLabel('Note folder name', notesPanel), 'Arquivo');
    await click(keylessButton('Save', byLabel('New note folder', notesPanel)));
    await click(byLabel('Folder options Pesquisa', notesPanel));
    await click(keylessButton('Move to folder', byLabel('Folder options', notesPanel)));
    const parent = byLabel('Destination folder', notesPanel) as HTMLSelectElement;
    assert.deepEqual([...parent.options].map(item => item.text), ['No folder', 'Arquivo']);
    await enterValue(parent, parent.options[1].value);
    await click(keylessButton('Save', byLabel('Move note folder', notesPanel)));
    const movedFolder = byLabel('Folder options Pesquisa', notesPanel).closest('.market-note-branch')!;
    assert.equal(movedFolder.parentElement?.querySelector('button')?.textContent, '📁Arquivo');
    const fundamentals = byLabel('Metrics', grid);
    await click(byLabel('Company profile', fundamentals));
    assert.match(byLabel('Company information', fundamentals).textContent!, /Profile unavailable for this asset/);
    await click(keylessButton('No. of Funds', fundamentals));
    assert.match(byLabel('Company information', fundamentals).textContent!, /No fund history available/);
    setBox(fundamentals, 220, 400);
    await click(keylessButton('Customize', fundamentals));
    const customizeMenu = byLabel('Customize Metrics', fundamentals) as HTMLDivElement;
    assert.match(customizeMenu.style.maxHeight, /200px/);
    const searchMetrics = byLabel('Search metrics', customizeMenu);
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
    const growth = byLabel('Growth and profitability', groups).querySelector('button')!;
    assert.equal(growth.getAttribute('aria-expanded'), 'true');
    await click(growth);
    await key(byLabel('Search metrics', groups), 'Escape');
    await click(keylessButton('Customize', fundamentals));
    assert.equal(byLabel('Growth and profitability', fundamentals).querySelector('button')?.getAttribute('aria-expanded'), 'false');
    const results = byLabel('Customize Metrics', fundamentals).querySelector('[role="group"][aria-label="Results"]')!;
    assert.equal(results.querySelector('button')?.getAttribute('aria-expanded'), 'true');
    assert.equal([...results.querySelectorAll('button')].some(button => button.textContent === 'Annual'), false);
    await click(keylessButton('Results table', results));
    await click(keylessButton('Annual', results));
    assert.equal(byLabel('Annual results', fundamentals).querySelectorAll('tbody tr').length, 7);
    await click(keylessButton('Quarter', results));
    const quarterlyResults = byLabel('Quarterly results', fundamentals);
    const quarters = [...quarterlyResults.querySelectorAll('tbody tr')];
    assert.equal(quarters.length, 9);
    assert.deepEqual(quarters.filter(row => row.hasAttribute('data-estimated')), quarters.slice(-2));
    assert.deepEqual([...quarterlyResults.querySelectorAll('abbr[title="Estimate"]')].map(marker => marker.textContent), ['E', 'E']);
    assert.ok([...quarterlyResults.querySelectorAll('tbody td:not(:first-child)')].every(cell => cell.textContent === '—'));
    await key(byLabel('Search metrics', fundamentals), 'Escape');

    assert.ok(keylessButton('Favorites', grid));
    assert.doesNotMatch(byLabel('Folders and watchlists', grid).textContent!, /S&P500|Nasdaq|Dow Jones/);
    assert.equal(document.querySelector('.topbar-add-apps span')?.textContent, 'Apps');
    assert.ok(!grid.textContent?.includes('Minhas watchlists'));
    assert.doesNotMatch(byLabel('Watchlist', grid).textContent!, /Sample data/);
    await click(byLabel('Create folder or watchlist', grid));
    await click(keylessButton('Create folder', grid));
    await enterValue(byLabel('Name', grid), 'Pesquisa');
    await click(keylessButton('Save', byLabel('Configure Watchlist', grid)));
    await click(byLabel('Create folder or watchlist', grid));
    await click(keylessButton('Create watchlist', grid));
    const destination = byLabel('Watchlist folder', grid) as HTMLSelectElement;
    const researchOption = [...destination.options].find(item => item.text === 'Pesquisa')!;
    assert.ok(researchOption);
    await enterValue(destination, researchOption.value);
    await enterValue(byLabel('Name', grid), 'Novas ideias');
    await click(keylessButton('Save', byLabel('Configure Watchlist', grid)));
    await click(byLabel('Add asset', grid));
    assert.equal(grid.querySelectorAll('.market-search input[placeholder="Search"]').length, 2);
    const tickerInput = byLabel('Tickers', grid) as HTMLInputElement;
    assert.equal(tickerInput.tagName, 'INPUT');
    await enterValue(tickerInput, 'NRT');
    await click(keylessButton('NRTX', byLabel('Ticker suggestions', grid)));
    assert.equal(tickerInput.value, 'NRTX, ');
    const pasted = new window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasted, 'clipboardData', { value: { getData: () => 'Novas ideias\nNRTX, ORBX, TEST1\ntest2, TEST1' } });
    tickerInput.select();
    await dispatch(tickerInput, pasted);
    assert.equal(tickerInput.value, 'NRTX, ORBX, TEST1 test2, TEST1');
    await click(keylessButton('Add', grid));
    assert.equal(byLabel('4 assets in Novas ideias', grid).textContent, '4');
    await enterValue(byLabel('Search assets', grid), 'inexistente');
    assert.ok(grid.textContent?.includes('No assets found.'));
    await enterValue(byLabel('Search assets', grid), '');
    const favorites = keylessButton('Favorites', grid).closest('.market-tree-row')!;
    const research = keylessButton('Pesquisa', grid).closest('.market-tree-row')!;
    const universe = keylessButton('Universe', grid).closest('.market-tree-row')!;
    await moveWatchElement(research, universe, -10, -10);
    await moveWatchElement(watchlistRow('Novas ideias', grid), favorites, 10, 10);
    assert.deepEqual([...grid.querySelectorAll('.market-tree-name')].map(item => item.lastChild?.textContent), [
      'Favorites', 'Novas ideias', 'Pesquisa', 'Universe', 'Universe', 'Sectors', 'Indices', 'After hours', 'Dividendos', 'Fundamentos', 'My watchlists',
    ]);
    await click(keylessButton('Universe', watchlistRow('Universe', grid)));
    await click(byLabel('Add column', grid));
    const columnMenu = grid.querySelector('[role=menu][aria-label="Add column"]')!;
    const columnSearch = byLabel('Search columns', columnMenu);
    await enterValue(columnSearch, 'EPS');
    assert.equal(columnMenu.querySelectorAll('[role="group"]').length, 1);
    await click(keylessButton('EPS', columnMenu));
    const table = byLabel('Watchlist assets', grid);
    const eps = table.querySelector('thead [data-column="EPS"]')!;
    const ticker = table.querySelector('thead [data-column="Ticker"]')!;
    await moveWatchElement(eps.querySelector('.market-column-label')!, ticker, -10, -10);
    await key(byLabel('Resize column EPS', grid), 'ArrowRight');
    await moveWatchElement(keylessButton('NRTX', table).closest('tr')!, keylessButton('ORBX', table).closest('tr')!, -10, -10);

    await click(byLabel('Add Apps', document.querySelector('.topbar')!));
    for (const app of ['Metrics', 'Notes', 'Chart', 'Watchlist']) assert.ok(await catalogItem(app));
    await view.unmount();

    await render(<App />);
    const restored = byLabel('Panels for Markets');
    assert.ok(keylessButton('Novas ideias', restored));
    const restoredTable = byLabel('Watchlist assets', restored);
    assert.equal(restoredTable.querySelector('thead th')?.textContent, 'EPS');
    assert.equal(restoredTable.querySelector('tbody th')?.textContent, 'NRTX');
    assert.equal(restoredTable.querySelector('col')?.getAttribute('style'), 'width: 76px;');
    await click(byLabel('Options for Novas ideias', restored));
    const actions = byLabel('Watchlist options', restored);
    assert.deepEqual([...actions.querySelectorAll('button')].map(item => item.textContent), ['Screener', 'Edit', 'Duplicate', 'Share', 'Delete watchlist']);
    await click(keylessButton('Edit', actions));
    const watchlistEditor = byLabel('Edit watchlist', restored);
    assert.equal(watchlistEditor.getAttribute('role'), 'dialog');
    assert.equal(byLabel('Options for Novas ideias', restored).getAttribute('aria-expanded'), 'true');
    await enterValue(byLabel('Name', watchlistEditor), 'Favoritas');
    await click(keylessButton('Save', watchlistEditor));
    await click(byLabel('Options for Universe', restored));
    await click(keylessButton('Edit', byLabel('Watchlist options', restored)));
    const folderEditor = byLabel('Edit folder', restored);
    assert.equal(folderEditor.getAttribute('role'), 'dialog');
    assert.equal(byLabel('Options for Universe', restored).getAttribute('aria-expanded'), 'true');
    await enterValue(byLabel('Name', folderEditor), 'Universe');
    await click(keylessButton('Save', folderEditor));
    assert.ok(keylessButton('Universe', restored));
    await click(byLabel('Options for Favoritas', restored));
    await click(keylessButton('Screener', byLabel('Watchlist options', restored)));
    assert.equal(byLabel('Screener', restored).getAttribute('role'), 'dialog');
    const restoredNotes = byLabel('Notes', restored);
    await click(keylessButton('Universe', watchlistRow('Universe', restored)));
    await click(keylessButton('NRTX', byLabel('Watchlist assets', restored)));
    const savedNote = [...byLabel('All notes', restoredNotes).querySelectorAll<HTMLButtonElement>('.market-note-link')]
      .find(item => item.querySelector('strong')?.textContent === 'ORBX · Nota de abertura')!;
    await click(savedNote);
    assert.equal(keylessButton('Current', restoredNotes).getAttribute('aria-pressed'), 'true');
    assert.equal(keylessButton('ORBX', byLabel('Watchlist assets', restored)).getAttribute('aria-pressed'), 'true');
    assert.equal(byLabel('Notes for this asset', restored).textContent, 'Nota de teste');
    assert.equal((byLabel('Note title', restored) as HTMLInputElement).value, 'Nota de abertura');
    await click(keylessButton('All', restoredNotes));
    assert.ok(byLabel('Folder options Pesquisa', restoredNotes));
    const archiveOptions = byLabel('Folder options Arquivo', restoredNotes);
    const restoredRow = byLabel('Note options ORBX · Nota de abertura', restoredNotes).closest('.market-note-row')!;
    await moveWatchElement(restoredRow, archiveOptions.closest('.market-note-row')!, 0, 0);
    await click(archiveOptions.previousElementSibling!);
    assert.equal(byLabel('All notes', restoredNotes).querySelectorAll('.market-note-row').length, 1);
    await click(archiveOptions);
    await click(keylessButton('Delete folder', byLabel('Folder options', restoredNotes)));
    await click(keylessButton('Delete', byLabel('Confirm note folder deletion', restoredNotes)));
    assert.equal(restoredNotes.querySelector('[aria-label="Folder options Arquivo"]'), null);
    assert.ok(byLabel('Folder options Pesquisa', restoredNotes));
    assert.ok(byLabel('Note options ORBX · Nota de abertura', restoredNotes));
    assert.ok(!byLabel('Metrics', restored).querySelector('dt[title="EPS Rating"]'));
  });

  it('ordena, edita e remove colunas e mantém as listas de bandeira em sincronia', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    const table = byLabel('Watchlist assets', grid);
    const day = table.querySelector('thead [data-column="%D"]')!;
    await dispatch(day, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    let menu = byLabel('Column options', grid);
    assert.deepEqual([...menu.querySelectorAll('button')].map(item => item.textContent), ['Edit column', 'Delete column']);
    assert.doesNotMatch(menu.textContent!, /Colored number|Colored background/);
    await click(keylessButton('Edit column', menu));
    const colorEditor = byLabel('Edit column', grid);
    assert.equal(colorEditor.parentElement?.getAttribute('role'), 'dialog');
    const colorToggle = (label: string) => [...colorEditor.querySelectorAll('label')]
      .find(item => item.textContent === label)!.querySelector('input')!;
    await click(colorToggle('Colored background'));
    await click(colorToggle('Colored number'));
    await click(colorToggle('Add true/false'));
    await click(keylessButton('Save', colorEditor));
    const mark = byLabel('%D: true/false for ORBX', grid) as HTMLSelectElement;
    await enterValue(mark, 'true');
    await enterValue(byLabel('%D: true/false for NRTX', grid), 'false');
    const tickerHeader = table.querySelector('thead [data-column="Ticker"]')!;
    await click(keylessButton('Ticker', tickerHeader));
    const sortMenu = byLabel('Sort column', grid);
    assert.deepEqual([...sortMenu.querySelectorAll('button')].map(item => item.textContent), [
      'Ascending', 'Descending', 'Alphabetical',
    ]);
    await click(keylessButton('Alphabetical', sortMenu));
    assert.equal(tickerHeader.getAttribute('aria-sort'), 'ascending');
    assert.equal(tickerHeader.querySelector('.market-column-sort-mark'), null);
    await click(keylessButton('%D', day));
    assert.equal(grid.querySelector('[aria-label="Sort column"]'), null);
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
    menu = byLabel('Column options', grid);
    await click(keylessButton('Edit column', menu));
    await enterValue(byLabel('Column name', grid), 'Setor');
    await click(keylessButton('Save', byLabel('Edit column', grid)));
    await dispatch(theme, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Delete column', byLabel('Column options', grid)));
    assert.equal(table.querySelector('thead [data-column="Theme"]'), null);
    await click(byLabel('Flag ORBX', grid));
    await click(byLabel('Red', byLabel('Flag colors', grid)));
    assert.ok(keylessButton('Redlist', grid));
    await click(keylessButton('Redlist', grid));
    assert.equal(byLabel('Watchlist assets', grid).querySelectorAll('tbody tr').length, 1);
    assert.ok(byLabel('Flag ORBX, Red', grid));
    await click(byLabel('Flag ORBX, Red', grid));
    await click(byLabel('Blue', byLabel('Flag colors', grid)));
    assert.ok(keylessButton('Bluelist', grid));
    assert.equal(byLabel('Watchlist assets', grid).querySelectorAll('tbody tr').length, 0);
    await enterValue(byLabel('Search assets', grid), 'NRTX');
    const assets = byLabel('Results for search assets', grid);
    assert.equal(keylessButton('Current watchlist', assets).getAttribute('aria-pressed'), 'true');
    assert.doesNotMatch(assets.textContent!, /NRTX/);
    await click(keylessButton('All assets', assets));
    assert.match(assets.textContent!, /NRTX/);
    await enterValue(byLabel('Search assets', grid), 'VELX');
    assert.match(assets.textContent!, /VELX/);
    await click(assets.querySelector('button:has(strong)')!);
    assert.equal(keylessButton('Redlist', grid).getAttribute('aria-pressed'), 'true');
    await enterValue(byLabel('Search watchlists', grid), 'uni');
    const lists = byLabel('Results for search watchlists', grid);
    assert.match(lists.textContent!, /Universe/);
    assert.doesNotMatch(lists.textContent!, /NRTX/);
    await enterValue(byLabel('Search watchlists', grid), '');
    await click(byLabel('Options for Universe', grid));
    await click(keylessButton('Share', byLabel('Watchlist options', grid)));
    assert.match((byLabel('Share content', grid) as HTMLTextAreaElement).value, /Bluelist\nORBX/);
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Panels for Markets');
    await click(keylessButton('Universe', watchlistRow('Universe', restored)));
    const restoredTable = byLabel('Watchlist assets', restored);
    assert.equal(restoredTable.querySelector('thead [data-column="%D"]')?.getAttribute('aria-sort'), 'ascending');
    assert.equal(restoredTable.querySelector('thead [data-column="Theme"]'), null);
    assert.ok(byLabel('Flag ORBX, Blue', restored));
    assert.equal((byLabel('%D: true/false for ORBX', restored) as HTMLSelectElement).value, 'true');
    assert.equal((byLabel('%D: true/false for NRTX', restored) as HTMLSelectElement).value, 'false');
  });

  it('alterna a lateral por clique, muda o lado em Settings e exclui pastas ou listas sob confirmação', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    const side = byLabel('Folders and watchlists', grid) as HTMLElement;
    const divider = byLabel('Folders and Watchlist divider', grid);
    assert.ok(keylessButton('My watchlists', side));
    assert.equal(side.querySelector('.market-star'), null);
    assert.equal(byLabel('2 assets in Universe', grid).textContent, '2');
    await pointer(divider, 'pointerdown', 160, 90);
    await pointer(divider, 'pointermove', 12, 90);
    await pointer(divider, 'pointerup', 12, 90);
    await dispatch(divider, new window.MouseEvent('click', { bubbles: true, detail: 1 }));
    assert.equal(side.hidden, false);
    await click(divider);
    assert.equal(side.hidden, true);
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Panels for Markets');
    const restoredSide = byLabel('Folders and watchlists', restored) as HTMLElement;
    assert.equal(restoredSide.hidden, true);
    const restoredDivider = byLabel('Folders and Watchlist divider', restored);
    assert.equal(restoredDivider.getAttribute('aria-expanded'), 'false');
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, false);
    await dispatch(byLabel('Watchlist assets', restored), new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    assert.doesNotMatch(restored.textContent!, /Move sidebar to the right/);
    await click(byLabel('Options for Watchlist', restored));
    await click(keylessButton('Settings', byLabel('Actions for Watchlist', restored)));
    const settings = restored.querySelector('dialog form[aria-label="Settings"]')!;
    await click(keylessButton('Move sidebar to the right', settings));
    assert.ok(restoredDivider.parentElement?.hasAttribute('data-tree-right'));
    assert.ok(keylessButton('Move sidebar to the left', settings));
    await click(keylessButton('Cancel', settings));
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, true);
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, false);
    await click(byLabel('Options for Universe', restored));
    assert.doesNotMatch(byLabel('Watchlist options', restored).textContent!, /Delete folder/);
    await click(byLabel('Options for Universe', restored));
    assert.ok(keylessButton('Universe', restoredSide));
    assert.ok(keylessButton('Favorites', restoredSide));
    await click(byLabel('Options for Universe', watchlistRow('Universe', restored)));
    assert.doesNotMatch(byLabel('Watchlist options', restored).textContent!, /Delete watchlist|Edit/);
    await click(byLabel('Options for Universe', watchlistRow('Universe', restored)));
    await click(byLabel('Create folder or watchlist', restored));
    await click(keylessButton('Create watchlist', restored));
    await enterValue(byLabel('Name', restored), 'Temporary list');
    await click(keylessButton('Save', byLabel('Configure Watchlist', restored)));
    await click(byLabel('Options for Temporary list', restored));
    await click(keylessButton('Delete watchlist', byLabel('Watchlist options', restored)));
    await click(keylessButton('Delete', byLabel('Confirm deletion of Temporary list', restored)));
    assert.ok(byLabel('2 assets in Universe', restored));
    const saved = JSON.parse(localStorage.getItem(storageKey)!);
    const prefs = saved.folders.find((item: { name: string }) => item.name === 'Markets').dashboards[0].marketData;
    assert.equal(prefs.treeOnRight, true);
    assert.deepEqual(prefs.folders.map((item: { name: string }) => item.name), ['Favorites', 'Universe', 'My watchlists']);
    assert.deepEqual(prefs.lists.map((list: { name: string; folderId: string | null }) => [list.name, list.folderId]),
      marketFixture().lists.map(list => [list.name, list.folderId]));
  });

  it('duplica listas e copia os filhos de uma pasta sem alterar os originais', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    await click(byLabel('Options for Universe', watchlistRow('Universe', grid)));
    await click(keylessButton('Duplicate', byLabel('Watchlist options', grid)));
    await click(byLabel('Options for Universe', grid));
    await click(keylessButton('Duplicate', byLabel('Watchlist options', grid)));
    assert.ok(watchlistRow('Universe (copy)', grid));
    assert.ok(keylessButton('Universe (copy)', grid));
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Panels for Markets');
    assert.ok(keylessButton('Universe (copy)', restored));
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const data = saved.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData!;
    const original = data.folders.find(folder => folder.name === 'Universe')!;
    const copy = data.folders.find(folder => folder.name === 'Universe (copy)')!;
    const originals = data.lists.filter(list => list.folderId === original.id);
    const copies = data.lists.filter(list => list.folderId === copy.id);
    assert.deepEqual(copies.map(list => [list.name, list.symbols]), originals.map(list => [list.name, list.symbols]));
    assert.ok(copies.every(list => originals.every(original => list.id !== original.id)));
  });

  it('fixa uma watchlist no início de sua pasta e guarda a escolha', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const tree = byLabel('Folders and watchlists');
    const names = () => [...tree.querySelectorAll('.market-list-row .market-tree-name')].map(item => item.textContent);
    const original = names();
    const pin = byLabel('Pin Sectors in folder', tree);
    assert.equal(pin.previousElementSibling?.getAttribute('aria-label'), '0 assets in Sectors');
    assert.equal(pin.nextElementSibling?.getAttribute('aria-label'), 'Options for Sectors');
    await click(pin);
    assert.equal(names()[0], 'Sectors');
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Folders and watchlists');
    assert.match(restored.querySelector('.market-list-row')!.textContent!, /Sectors/);
    await click(byLabel('Pin Sectors in folder', restored));
    assert.deepEqual([...restored.querySelectorAll('.market-list-row .market-tree-name')].map(item => item.textContent), original);
  });

  it('cria notas gerais independentes, guarda data e formatação e abre All no ano atual', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const notes = byLabel('Notes', byLabel('Panels for Markets'));
    assert.equal(byLabel('Note period', notes).querySelector('.market-note-period-label')?.textContent, 'This year');
    assert.match(byLabel('All notes', notes).textContent!, /Tale of tape/);
    assert.match(byLabel('All notes', notes).textContent!, /Checklist/);
    const periodButton = byLabel('Note period', notes);
    await click(periodButton);
    const periods = notes.querySelector('[role="menu"][aria-label="Note period"]')!;
    assert.deepEqual([...periods.querySelectorAll('button')].map(button => button.textContent),
      ['Specific date', 'This week', 'This month', 'This quarter', 'This year']);
    await click(keylessButton('This quarter', periods));
    assert.match(byLabel('All notes', notes).textContent!, /Checklist/);
    await click(periodButton);
    await click(keylessButton('Specific date', notes.querySelector('[role="menu"][aria-label="Note period"]')!));
    const today = (byLabel('Note date', notes) as HTMLInputElement).value;
    assert.notEqual(today, '');
    await createNoteItem(notes, 'New general');
    const title = byLabel('Note title', notes) as HTMLInputElement;
    assert.equal(title.placeholder, 'Title');
    assert.equal(notes.querySelector('.market-note-heading strong'), null);
    await enterValue(byLabel('Edit note date', notes), '2001-02-03');
    const toolsBar = byLabel('Note formatting', notes);
    assert.equal(toolsBar.querySelectorAll('button').length, 1);
    await click(byLabel('Note tools', toolsBar));
    await click(byLabel('Favorite Two columns', notes));
    assert.deepEqual([...toolsBar.querySelectorAll('button')].map(button => button.getAttribute('aria-label')),
      ['Two columns', 'Note tools']);
    await click(byLabel('Two columns', toolsBar));
    await click(byLabel('Note tools', toolsBar));
    await enterValue(title, 'Preparação');
    const first = byLabel('Note content', notes);
    first.innerHTML = '<ol><li style="color: rgb(255, 0, 0); text-align: center">Revisar</li></ol>' +
      '<ul data-checklist><li>Abrir lista</li></ul>' +
      '<img alt="Foto" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=">' +
      '<img src="https://example.com/external.png">';
    await dispatch(first, new window.Event('input', { bubbles: true }));
    assert.ok(![...notes.querySelectorAll('button')].some(button => button.textContent === 'New'));
    await click(byLabel('Note tools', toolsBar));
    const toolsMenu = notes.querySelector('[role="menu"][aria-label="Note tools"]')!;
    assert.deepEqual([...toolsMenu.querySelectorAll('.section-heading')].map(heading => heading.textContent), ['Text', 'Lists', 'Layout', 'Insert']);
    await click(byLabel('Favorite New', toolsMenu));
    await click(byLabel('New', toolsBar));
    await enterValue(byLabel('Note title', notes), 'Abertura');
    await click(keylessButton('All', notes));
    assert.match(byLabel('All notes', notes).textContent!, /Abertura/);
    assert.doesNotMatch(byLabel('All notes', notes).textContent!, /Preparação/);
    await view.unmount();

    await render(<App />);
    const restored = byLabel('Notes', byLabel('Panels for Markets'));
    assert.equal(byLabel('Note period', restored).querySelector('.market-note-period-label')?.textContent, 'This year');
    await click(byLabel('Filter by flag color', restored));
    const scopeMenu = byLabel('Note type', restored);
    assert.equal(scopeMenu.querySelectorAll('button').length, 3);
    await click(keylessButton('Individual assets', scopeMenu));
    assert.doesNotMatch(byLabel('All notes', restored).textContent!, /Checklist/);
    await click(keylessButton('General notes', scopeMenu));
    assert.match(byLabel('All notes', restored).textContent!, /Checklist/);
    await click(byLabel('Filter by flag color', restored));
    await chooseNoteDate(restored);
    assert.equal((byLabel('Note date', restored) as HTMLInputElement).value, today);
    await enterValue(byLabel('Note date', restored), '2001-02-03');
    const list = byLabel('All notes', restored);
    await click(list.querySelector('.market-note-link')!);
    const saved = byLabel('Note content', restored);
    assert.equal(saved.getAttribute('data-two-columns'), 'true');
    assert.ok(byLabel('Two columns', byLabel('Note formatting', restored)));
    assert.equal(allByLabel('New', byLabel('Note formatting', restored)).length, 0);
    const listItem = saved.querySelector('ol li') as HTMLElement;
    assert.equal(listItem.style.color, 'rgb(255, 0, 0)');
    assert.equal(listItem.style.textAlign, 'center');
    assert.ok(saved.querySelector('ul[data-checklist] li'));
    assert.equal(saved.querySelectorAll('img').length, 1);
    assert.match(saved.querySelector('img')!.getAttribute('src')!, /^data:image\/png/);
    assert.equal((byLabel('Edit note date', restored) as HTMLInputElement).value, '2001-02-03');
  });

  it('grava várias notas do mesmo ativo, fixa notas e preserva a escolha de tamanho', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    const notes = byLabel('Notes', grid);
    await click(keylessButton('ORBX', byLabel('Watchlist assets', grid)));
    await click(keylessButton('Current', notes));
    await enterValue(byLabel('Note title', notes), 'Primeira análise');
    await click(byLabel('Note tools', byLabel('Note formatting', notes)));
    await click(keylessButton('New', notes));
    await enterValue(byLabel('Note title', notes), 'Segunda análise');
    await click(keylessButton('All', notes));
    const list = byLabel('All notes', notes);
    assert.match(list.textContent!, /ORBX · Primeira análise/);
    assert.match(list.textContent!, /ORBX · Segunda análise/);
    await click(byLabel('Pin note ORBX · Segunda análise', list));
    assert.equal(list.querySelector('strong')?.textContent, 'ORBX · Segunda análise');
    await click(list.querySelector('.market-note-link')!);
    assert.equal((byLabel('Note title', notes) as HTMLInputElement).value, 'Segunda análise');
    await click(byLabel('Note tools', byLabel('Note formatting', notes)));
    assert.ok(![...notes.querySelectorAll('button')].some(button => button.textContent === 'New'));
    await click(byLabel('Options for Notes', grid));
    await click(keylessButton('Size', byLabel('Actions for Notes', grid)));
    await click(keylessButton('Large', byLabel('Size of Notes', grid)));
    assert.equal(notes.getAttribute('data-size'), 'large');
    await click(byLabel('Options for Notes', grid));
    await click(keylessButton('Size', byLabel('Actions for Notes', grid)));
    const sizes = byLabel('Size of Notes', grid);
    assert.equal(keylessButton('Large', sizes).getAttribute('aria-checked'), 'true');
    await click(keylessButton('Small', sizes));
    assert.equal(notes.getAttribute('data-size'), 'small');
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.equal(saved.folders.flatMap(folder => folder.dashboards).flatMap(dashboard => dashboard.panels ?? [])
      .find(panel => panel.kind === 'notes')?.size, 'small');
  });

  it('configura um Screener com universo salvo e aplica fórmulas nas colunas', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await click(document.querySelector<HTMLButtonElement>('.folder-link[title="Markets"]')!);
    const grid = byLabel('Panels for Markets');
    await click(byLabel('Options for Indices', grid));
    await click(keylessButton('Screener', byLabel('Watchlist options', grid)));
    await pointer(byLabel('Metrics', grid), 'pointerdown', 30, 30);
    assert.equal(grid.querySelector('[aria-label="Configure Screener"]'), null);
    await click(byLabel('Options for Indices', grid));
    await click(keylessButton('Screener', byLabel('Watchlist options', grid)));
    const reopened = byLabel('Configure Screener', grid);
    await enterValue(byLabel('Screener universe', reopened), 'list:favorites');
    await enterValue(byLabel('Custom metric name', reopened), 'DISTANCIA');
    await enterValue(byLabel('Custom metric formula', reopened), 'PRICE - MA200');
    await click(keylessButton('Save metric', reopened));
    await enterValue(byLabel('Screener filter', reopened), 'DISTANCIA > 0 && ADR > 5');
    await click(keylessButton('Apply', reopened));
    const table = byLabel('Watchlist assets', grid);
    assert.deepEqual([...table.querySelectorAll('tbody th')].map(row => row.textContent), ['ORBX']);
    const column = table.querySelector('thead [data-column="EPS"]');
    if (!column) {
      await click(byLabel('Add column', grid));
      await click(keylessButton('EPS', grid.querySelector('[role="menu"][aria-label="Add column"]')!));
    }
    const eps = table.querySelector('thead [data-column="EPS"]')!;
    await dispatch(eps, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Edit column', byLabel('Column options', grid)));
    const editor = byLabel('Edit column', grid);
    await enterValue(byLabel('Formula method', editor), 'code');
    await enterValue(byLabel('Column formula', editor), 'return DISTANCIA;');
    await click([...editor.querySelectorAll('label')].find(label => label.textContent === 'Add true/false')!.querySelector('input')!);
    await enterValue(byLabel('True/false condition', editor), 'ADR > 5');
    await click(keylessButton('Save', editor));
    assert.equal(table.querySelector('tbody [data-column="EPS"] .market-stock-value')?.textContent, '15,00');
    assert.equal(table.querySelector('tbody [data-column="EPS"] [data-pass="true"]')?.textContent, '✓');

    const target = { kind: 'list', id: 'universe-indices' } as const;
    const data = { ...marketFixture(), customWatchMetrics: { DISTANCIA: 'PRICE - MA200' },
      lists: marketFixture().lists.map(list => list.id === target.id ? { ...list,
        screen: { source: { kind: 'list' as const, id: 'favorites' }, condition: 'DISTANCIA > 0 && ADR > 5' } } : list) };
    assert.deepEqual(watchSymbolsFor(data, target), ['ORBX']);
    assert.deepEqual(watchSymbolsFor({ ...data, watchMetrics: {
      ORBX: { PRICE: 90, MA200: 100, ADR: 6 }, NRTX: { PRICE: 110, MA200: 100, ADR: 6 },
    } }, target), ['NRTX']);
  });

  it('consulta a composição da watchlist por data sem usar cotações atuais', async () => {
    const state = initialWorkspace();
    const markets = state.folders.find(folder => folder.name === 'Markets')!;
    const dashboard = markets.dashboards[0];
    const past = '2000-01-03';
    const noHistory = '2000-01-04';
    dashboard.marketData = { ...marketFixture(), lists: marketFixture().lists.map(list => ({
      ...list, history: { [past]: ['VELX'] },
    })) };
    state.activeFolderId = markets.id;
    state.activeDashboardId = dashboard.id;
    localStorage.setItem(storageKey, JSON.stringify(state));
    const view = await render(<App />);
    const grid = byLabel('Panels for Markets');
    const date = byLabel('Watchlist date', grid) as HTMLInputElement;
    const table = byLabel('Watchlist assets', grid);
    const add = byLabel('Add asset', grid) as HTMLButtonElement;
    assert.equal(date.value, date.max);
    assert.equal(date.previousElementSibling, add);
    assert.equal(add.previousElementSibling, byLabel('Search assets', grid));
    assert.equal(date.nextElementSibling, byLabel('Previous asset', grid));
    assert.equal(byLabel('Create folder or watchlist', grid).className, byLabel('Add column', grid).className);
    assert.equal(add.className, byLabel('Add column', grid).className);
    await enterValue(date, past);
    assert.equal(table.querySelector('tbody th')?.textContent, 'VELX');
    assert.equal(table.querySelector('tbody [data-column="%D"]')?.textContent, '—');
    assert.equal(add.disabled, true);
    await enterValue(date, noHistory);
    assert.match(grid.textContent!, /No history saved for this date/);
    await enterValue(date, past);
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Panels for Markets');
    const restoredDate = byLabel('Watchlist date', restored) as HTMLInputElement;
    assert.equal(restoredDate.value, past);
    await enterValue(restoredDate, restoredDate.max);
    assert.equal(byLabel('2 assets in Universe', restored).textContent, '2');
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.deepEqual(saved.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData?.lists[0].history?.[restoredDate.max], ['ORBX', 'NRTX']);
  });
});

function watchlistRow(name: string, scope: Element) {
  const row = [...scope.querySelectorAll('.market-list-row')].find(item => item.querySelector('.market-tree-name')?.lastChild?.textContent === name);
  assert.ok(row, 'Watchlist não encontrada: ' + name);
  return row;
}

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
  await click(byLabel('Note period', notes));
  await click(keylessButton('Specific date', notes.querySelector('[role="menu"][aria-label="Note period"]')!));
}

async function createNoteItem(notes: Element, label: 'New folder' | 'New general') {
  await click(keylessButton('New', byLabel('Note filters', notes)));
  await click(keylessButton(label, byLabel('New note or folder', notes)));
}
