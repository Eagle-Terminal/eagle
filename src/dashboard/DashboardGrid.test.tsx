import { allByLabel, byLabel, click, cleanup, dataTransfer, dispatch, dragEvent, key, pointer, render, setBox } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { act } from 'react';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { App } from '../App.tsx';
import { initialWorkspace, parseWorkspace } from '../workspace.ts';
import { DEFAULT_MARKET, watchLocalDate, watchSymbolsFor } from './marketData.ts';
import { APP_CATALOG } from './catalog.ts';
import { configureHistoryCache } from '../chart/historyPilot.ts';
import { configureLiveSessions } from '../chart/liveSession.ts';
import { newScript, projectKey } from '../builder/scripts.ts';
import type { DashboardPanel, Workspace } from '../workspace.ts';

// Grade de 1080 px: 30 px por coluna. Sem medir a área visível (jsdom), o passo vertical é de 28 px.
const storageKey = 'eagle.workspace.v1';

const dashboardId = 'grid-test';

const testSignal = 'custom:Formula:423113ea-7ef7-4dad-8a5b-d61da072eea6' as const;

const testAlias = 'custom:Ticker:1cc249e7-5f6b-47d3-aa2f-323e4eadcbfe' as const;

function marketFixture() {
  return {
    ...DEFAULT_MARKET,
    lists: DEFAULT_MARKET.lists.map(list => ({
      ...list,
      columns: [{ id: 'Ticker' as const }, ...(list.id === 'universe-sectors' ? [] : [
        { id: testAlias, label: 'Symbol alias' }, { id: testSignal, label: 'Signal', formula: 'PCT_D' },
      ])],
      symbols: list.id === 'favorites' ? ['ORBX', 'NRTX'] : list.symbols,
    })),
    watchMetrics: {
      ORBX: { PRICE: 108, MA200: 93, ADR: 5.8, PCT_D: 3.42, PCT_WTD: 5.18, RS: 78 },
      NRTX: { PRICE: 72, MA200: 78, ADR: 4.1, PCT_D: 2.16, PCT_WTD: 4.09, RS: 92 },
      VELX: { PCT_D: 0.85 },
    },
    companies: {
      ORBX: { theme: 'Aerospace', sector: 'Industrials', ceo: 'Test executive',
        fundCounts: Object.fromEntries(Array.from({ length: 5 }, (_, index) => ['2025-01-0' + (index + 1), index])) },
      NRTX: { theme: 'Semiconductors', sector: 'Technology' },
    },
    fundamentals: { ORBX: { 'RS Rating': 78 }, NRTX: { 'RS Rating': 92 } },
    financialResults: { ORBX: { quarter: [
      { period: 'Q1', epsChange: 1 }, { period: 'Q2', epsChange: -1 },
      ...Array.from({ length: 5 }, (_, index) => ({ period: 'Reported ' + (index + 3) })),
      { period: 'Forecast 1', estimated: true }, { period: 'Forecast 2', estimated: true },
    ] } },
    priceHistory: {
      ORBX: { '2025-01-02': 100, '2025-01-03': 101 },
      NRTX: { '2025-01-02': 80, '2025-01-03': 82 },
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

// Com o piloto de histórico, só um ativo do catálogo real tem timeframes no gráfico.
function seedSymbol(symbol: string) {
  const state = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
  state.looseDashboards.find(dashboard => dashboard.id === dashboardId)!.marketData = { ...DEFAULT_MARKET, symbol };
  localStorage.setItem(storageKey, JSON.stringify(state));
}

async function waitForDataBar(grid: Element, pattern: RegExp) {
  for (let round = 0; round < 100; round++) {
    if (pattern.test(allByLabel('Chart data bar', grid)[0]?.textContent ?? '')) return;
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  assert.match(byLabel('Chart data bar', grid).textContent!, pattern);
}

async function open() {
  await render(<App />);
  const grid = byLabel('Panels for Grid Test');
  setBox(grid, 1080, 1012);
  return grid;
}

async function openMarketsDashboard() {
  const menu = byLabel('Pages and dashboards');
  await click(keylessButton('Markets', menu.querySelector('.folder-list')!));
  await click(keylessButton('Markets', menu.querySelector('.workspace-dashboard-list')!));
}

function catalog() {
  return document.getElementById('apps-catalog')!;
}

function category(name: string) {
  return [...catalog().querySelectorAll<HTMLButtonElement>('.apps-section-heading button')].find(button => button.textContent?.toUpperCase() === name.toUpperCase())!;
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
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
});

describe('grade do dashboard no Eagle', () => {
  it('adiciona a lista pública do X pelo catálogo e restaura a caixa ao reabrir', async () => {
    seed();
    const grid = await open();
    await click(allByLabel('Apps')[0]);
    await click(await catalogItem('X'));
    const panel = byLabel('X', grid);
    const frame = panel.querySelector('iframe')!;
    const timeline = new URL(frame.src);
    assert.equal(timeline.origin, 'https://syndication.twitter.com');
    assert.equal(timeline.pathname, '/srv/timeline-list/screen-name/mbergesch_/slug/2134025174383022255');
    assert.equal(timeline.searchParams.get('dnt'), 'true');
    assert.equal(timeline.searchParams.get('theme'), 'dark');
    assert.equal(frame.srcdoc, '');
    assert.equal(frame.getAttribute('sandbox')?.includes('allow-same-origin'), false);
    const header = panel.querySelector('header')!;
    assert.equal(header.querySelector('a')?.href, 'https://x.com/i/lists/2134025174383022255');
    assert.equal(panel.querySelectorAll('header').length, 1);
    assert.equal(panel.querySelector('.grid-panel-content')?.firstElementChild, frame);
    await click(byLabel('Refresh feed', header));
    assert.notEqual(panel.querySelector('iframe'), frame);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'x-feed' }]);

    await cleanup();
    assert.ok(byLabel('X', await open()).querySelector('iframe'));
  });

  it('abre vários dashboards selecionados pelo menu do Eagle', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    const menu = byLabel('Pages and dashboards');
    await click(byLabel('Options for Markets', menu));
    await click(keylessButton('Select', byLabel('Actions for Markets', menu)));
    await click(byLabel('Select Home', menu));
    await click(keylessButton('Open', byLabel('Selection actions', menu)));
    const nav = byLabel('Main navigation');
    assert.ok(keylessButton('Home', nav));
    await click(keylessButton('Markets', nav));
    assert.ok(byLabel('Panels for Markets'));
  });

  it('filtra os pins de Markets sem trocar a tela até o dashboard ser escolhido', async () => {
    const state = initialWorkspace();
    const markets = state.folders.find(folder => folder.name === 'Markets')!;
    markets.dashboards[0].bookmarked = false;
    markets.dashboards.push({ id: 'alternate', name: 'Research Board', bookmarked: false });
    localStorage.setItem(storageKey, JSON.stringify(state));
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    const menu = byLabel('Pages and dashboards');
    await click(keylessButton('Markets', menu.querySelector('.folder-list')!));
    const nav = byLabel('Main navigation');
    assert.ok(byLabel('Page Home'));
    assert.equal(nav.querySelectorAll('.topnav-item').length, 0);
    await click(byLabel('Pin Research Board to the toolbar', menu));
    await click(byLabel('Pin Markets to the toolbar', menu));
    assert.deepEqual([...nav.querySelectorAll('.topnav-item')].map(tab => tab.textContent), ['Research Board', 'Markets']);
    assert.ok(byLabel('Page Home'));
    await click(byLabel('Unpin Markets from the toolbar', menu));
    await click(keylessButton('Markets', menu.querySelector('.workspace-dashboard-list')!));
    assert.ok(byLabel('Panels for Markets'));
    assert.equal(keylessButton('Markets', nav).getAttribute('aria-current'), 'page');
  });

  it('limita a lista de dashboards quando há mais de quinze resultados', async () => {
    const state = initialWorkspace();
    state.looseDashboards = Array.from({ length: 16 }, (_, index) => ({
      id: 'list-dash-' + index, name: 'Board ' + String(index + 1).padStart(2, '0'), bookmarked: false,
    }));
    localStorage.setItem(storageKey, JSON.stringify(state));
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    const list = document.querySelector('.workspace-dashboard-list')!;
    assert.ok(list.hasAttribute('data-overflow'));
    assert.ok(keylessButton('Board 16', list));
    await enterValue(document.getElementById('workspace-search')!, 'Board 01');
    assert.equal(list.hasAttribute('data-overflow'), false);
    assert.equal(list.querySelectorAll('.dashboard-row').length, 1);
  });

  it('mostra a águia apenas enquanto uma navegação está demorada', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    const folders = document.querySelector('.folder-list')!;
    await click(keylessButton('Home', folders));
    assert.equal(allByLabel('Loading Eagle').length, 0);

    await click(keylessButton('Markets', folders));
    const original = Object.getOwnPropertyDescriptor(navigator, 'locks')!;
    let finish!: () => void;
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (_name: string, callback: () => boolean) => new Promise(resolve => {
        finish = () => resolve(callback());
      }),
    }});
    try {
      await click(keylessButton('Markets', document.querySelector('.workspace-dashboard-list')!));
      assert.equal(allByLabel('Loading Eagle').length, 0);
      await act(async () => { await new Promise(resolve => window.setTimeout(resolve, 680)); });
      assert.equal(byLabel('Loading Eagle').getAttribute('role'), 'status');
      await act(async () => finish());
      assert.equal(allByLabel('Loading Eagle').length, 0);
      assert.ok(byLabel('Panels for Markets'));
    } finally {
      Object.defineProperty(navigator, 'locks', original);
    }
  });

  it('copia um dashboard pelo menu do Eagle preservando a origem', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    const eagle = byLabel('Pages and dashboards');
    await click(keylessButton('Markets', eagle.querySelector('.folder-list')!));
    await click(byLabel('Options for Markets', eagle));
    await click(keylessButton('Copy to…', byLabel('Actions for Markets', eagle)));
    const copy = byLabel('Copy Markets', eagle);
    await enterValue(byLabel('Destination folder', copy), 'loose');
    await click(keylessButton('Copy', copy));
    const saved = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    const original = saved.folders.find(folder => folder.name === 'Markets')!.dashboards[0];
    const duplicate = saved.looseDashboards.find(item => item.name === original.name)!;
    assert.notEqual(duplicate.id, original.id);
    assert.deepEqual(duplicate.panels, original.panels);
    assert.equal(duplicate.bookmarked, false);
  });

  it('configura a faixa de ativos pelo dashboard e lembra a watchlist, velocidade e pausa', async () => {
    seedMarkets();
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const openTickerOption = async (label: string) => {
      const tab = keylessButton('Markets', byLabel('Main navigation'));
      await dispatch(tab, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await click(keylessButton(label, document.querySelector('.action-menu')!));
    };
    await openTickerOption('Add ticker');
    const ticker = byLabel('Market ticker');
    assert.match(ticker.textContent!, /ORBX/);
    assert.equal(ticker.parentElement?.className, 'site-header');
    await dispatch(ticker, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const settings = byLabel('Ticker settings');
    await enterValue(byLabel('Ticker speed', settings), 'fast');
    const source = byLabel('Ticker watchlist', settings) as HTMLSelectElement;
    await enterValue(source, [...source.options].find(option => option.textContent?.endsWith(' · Sectors'))!.value);
    await click(settings.querySelector('input[type="checkbox"]')!);
    await key(settings, 'Escape');
    assert.equal(ticker.hasAttribute('data-paused'), true);
    assert.match(ticker.textContent!, /No assets/);
    await view.unmount();
    await render(<App />);
    assert.equal(byLabel('Market ticker').hasAttribute('data-paused'), true);
    assert.match(byLabel('Market ticker').textContent!, /No assets/);
    await openTickerOption('Remove ticker');
    assert.equal(document.querySelector('.market-ticker'), null);
  });

  it('ajusta temas pela engrenagem de Apps e salva cada dado do perfil pelo seu botão Edit', async () => {
    seedMarkets();
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();

    async function openThemes() {
      if (!document.getElementById('apps-catalog')) await click(byLabel('Apps', byLabel('Toolbar controls')));
      await click(byLabel('Settings', catalog()));
      await click(keylessButton('Themes', byLabel('Add Apps settings', catalog())));
      return byLabel('Themes', catalog());
    }

    const theme = await openThemes();
    assert.equal(theme.getAttribute('role'), 'dialog');
    assert.ok(byLabel('Panels for Markets'));
    assert.equal(document.querySelector('.settings-page'), null);
    assert.doesNotMatch(theme.textContent!, /Gains|Losses/);
    const [globalTheme, scale, , pageTheme] = theme.querySelectorAll('select');
    await enterValue(globalTheme, 'golden-hour');
    assert.equal(document.documentElement.dataset.theme, 'golden-hour');
    assert.ok(document.querySelector('.brand-wordmark-sunset'));
    await enterValue(globalTheme, 'dark');
    await enterValue(pageTheme, 'light');
    assert.equal(document.documentElement.dataset.theme, 'light');
    assert.ok(document.querySelector('img.brand-wordmark'));
    const homeChoice = [...byLabel('Pages', theme).querySelectorAll('label')].find(label => label.textContent?.startsWith('Home'))!;
    await click(homeChoice.querySelector('input')!);
    await enterValue(pageTheme, 'golden-hour');
    await enterValue(globalTheme, 'light');
    assert.equal(document.documentElement.dataset.theme, 'golden-hour');
    assert.equal(pageTheme.value, 'golden-hour');
    await enterValue(scale, '1.15');
    assert.equal(document.documentElement.style.getPropertyValue('--dashboard-scale'), '1.15');
    const saved = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    assert.equal(saved.folders.find(folder => folder.name === 'Home')?.dashboards[0].theme, 'golden-hour');
    assert.equal(saved.folders.find(folder => folder.name === 'Markets')?.dashboards[0].theme, 'golden-hour');
    await key(theme, 'Escape');

    async function openProfile() {
      await click(byLabel('Profile picture'));
      await click(keylessButton('Profile', byLabel('Account menu')));
      return byLabel('Profile');
    }
    const profile = await openProfile();
    assert.equal(byLabel('Search settings').getAttribute('placeholder'), 'Search');
    assert.doesNotMatch(byLabel('Settings').textContent!, /Themes/);
    assert.equal(profile.querySelector('input:not([type="file"])'), null);
    for (const [field, value] of [['Name', 'Jane Doe'], ['Email', 'jane@example.com'], ['Country', 'Brazil']]) {
      await click(byLabel('Edit ' + field, profile));
      const input = byLabel(field, profile);
      await enterValue(input, value);
      await click(keylessButton('Save', input.closest('form')!));
      assert.equal(allByLabel(field, profile).length, 0);
      assert.ok(profile.textContent!.includes(value));
    }
    const languages = byLabel('Profile language', profile);
    assert.equal(keylessButton('English', languages).getAttribute('aria-pressed'), 'true');
    assert.equal(keylessButton('Spanish', languages).disabled, true);
    assert.equal(keylessButton('Portuguese', languages).disabled, true);
    assert.match(profile.querySelector('.current-plan-label')?.textContent ?? '', /Stone/);
    await click(keylessButton('Markets', byLabel('Main navigation')));
    await view.unmount();
    await render(<App />);
    assert.equal(document.documentElement.dataset.theme, 'golden-hour');
    assert.equal(document.documentElement.style.getPropertyValue('--dashboard-scale'), '1.15');
    const restoredThemes = await openThemes();
    const restoredPageTheme = restoredThemes.querySelector<HTMLSelectElement>('.theme-pages select')!;
    assert.equal(restoredPageTheme.value, 'golden-hour');
    await enterValue(restoredPageTheme, '');
    assert.equal(document.documentElement.dataset.theme, 'light');
    await key(restoredThemes, 'Escape');
    const restoredProfile = await openProfile();
    assert.match(restoredProfile.textContent!, /Jane Doe/);
    assert.match(restoredProfile.textContent!, /jane@example\.com/);
    assert.match(restoredProfile.textContent!, /Brazil/);
  });
  it('abre Markets sem dados de demonstração', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    assert.equal(document.querySelector('.folder-link[title="Calendars"]'), null);
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    assert.ok(byLabel('0 assets in Universe', grid));
    for (const name of DEFAULT_MARKET.lists.slice(1).map(list => list.name)) assert.ok(byLabel('0 assets in ' + name, grid));
    const notes = byLabel('Favorites', byLabel('Notes', grid));
    assert.deepEqual([...notes.querySelectorAll('button')].map(button => button.textContent), ['All', 'Current']);
    assert.equal(allByLabel('Quarterly results', grid).length, 0);
    const assets = byLabel('Watchlist assets', grid);
    assert.equal(assets.querySelectorAll('tbody tr').length, 0);
    assert.deepEqual([...assets.querySelectorAll('thead th[data-column]')].map(column => column.getAttribute('data-column')), ['Ticker']);
    assert.equal(byLabel('Metrics', grid).querySelector('.market-metrics'), null);
  });

  it('adiciona e remove widgets e mantém os ajustes ao reabrir o Eagle', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const previous = JSON.parse(localStorage.getItem(storageKey)!);
    previous.dashboardDefaults = { clock: true, date: true };
    localStorage.setItem(storageKey, JSON.stringify(previous));
    await open();
    const apps = allByLabel('Apps')[0];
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
    const sound = marketSettings.querySelector<HTMLInputElement>('.market-sound-toggle input')!;
    assert.equal(sound.checked, true);
    await click(sound);
    assert.equal(sound.checked, false);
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
    assert.equal(lens.hidden, false);
    setBox(lens.parentElement!, 900, 600);
    Object.defineProperties(lens, {
      clientWidth: { value: 152 }, clientHeight: { value: 152 },
      offsetWidth: { value: 156 }, offsetHeight: { value: 156 },
    });
    await dispatch(workspace, new window.MouseEvent('pointermove', { bubbles: true, clientX: 220, clientY: 200 }));
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    assert.equal(lens.hidden, false);
    const mirror = lens.querySelector<HTMLElement>('.magnifier-mirror')!;
    assert.equal(lens.style.left, '142px');
    assert.equal(lens.style.top, '122px');
    assert.equal(mirror.style.transform, 'translate(-309px, -274px) scale(1.75)');
    const header = toolbar.closest('header')!;
    await dispatch(header, new window.MouseEvent('pointermove', { bubbles: true, clientX: 40, clientY: 19 }));
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    assert.equal(lens.style.left, '-38px');
    assert.equal(lens.style.top, '-59px');
    assert.equal(lens.hidden, false);
    assert.ok(mirror.querySelector('.site-header'));
    assert.equal(workspace.style.getPropertyValue('zoom'), '');
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.equal(saved.toolbarWidgets?.magnifier, true);
    assert.equal(saved.toolbarWidgets?.marketStatus, true);
    assert.equal(saved.toolbarWidgets?.marketSound, false);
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
    await click(allByLabel('Apps')[0]);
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

  it('encaixa o Separator no vão e usa a mesma linha para redimensionar em Joined Panels', async () => {
    const charts = [
      { id: 'left', kind: 'chart', x: 0, y: 38, w: 12, h: 8 },
      { id: 'right', kind: 'chart', x: 12, y: 38, w: 12, h: 8 },
    ];
    seed(charts);
    const workspace = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    workspace.dashboardDefaults = { verticalScroll: true };
    localStorage.setItem(storageKey, JSON.stringify(workspace));
    const grid = await open();
    await click(allByLabel('Apps')[0]);
    await click(byLabel('Settings', catalog()));
    const creation = byLabel('Add Apps settings', catalog());
    await click(keylessButton('Separator', creation));
    assert.deepEqual(savedPanels()?.slice(0, 2), charts);
    assert.equal(byLabel('Dashboard separator', grid).getAttribute('aria-orientation'), 'vertical');
    assert.equal(grid.querySelector<HTMLElement>('.dashboard-grid-separator')!.style.left, '33.33333333333333%');
    await key(byLabel('Resize separator from the bottom edge', grid), 'ArrowUp');
    assert.equal(savedPanels()![2].h, 7);

    await click(byLabel('Settings', catalog()));
    await click(keylessButton('Panels', byLabel('Add Apps settings', catalog())));
    await click(keylessButton('Joined panels', byLabel('Panels', catalog())));
    await click(keylessButton('This page only', byLabel('Apply setting', catalog())));
    assert.equal(grid.querySelector('.dashboard-grid-separator'), null);
    const divider = byLabel('Resize divider between Chart and Chart', grid);
    assert.equal(divider.getAttribute('data-highlighted'), 'true');
    await key(divider, 'ArrowRight');
    assert.equal(savedPanels()![0].w, 13);
    assert.equal(savedPanels()![1].x, 13);
    await cleanup();
    const restored = await open();
    assert.equal(byLabel('Resize divider between Chart and Chart', restored).getAttribute('data-highlighted'), 'true');
  });

  it('redimensiona divisórias unidas em ambos os eixos e mantém vizinhos em um encontro em T', async () => {
    const original = [
      { id: 'left', kind: 'chart', x: 0, y: 0, w: 8, h: 16 },
      { id: 'top', kind: 'heat-map', x: 8, y: 0, w: 12, h: 8 },
      { id: 'bottom', kind: 'notes', x: 8, y: 8, w: 12, h: 8 },
    ];
    seed(original);
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    saved.dashboardDefaults = { joined: true };
    localStorage.setItem(storageKey, JSON.stringify(saved));
    const grid = await open();
    assert.equal(grid.querySelectorAll('.joined-panel-divider').length, 3);
    assert.equal(grid.querySelectorAll('.grid-panel-resize').length, 0);
    const vertical = byLabel('Resize divider between Chart and Heat Map', grid);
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

    const horizontal = byLabel('Resize divider between Heat Map and Notes', grid);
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
    await openMarketsDashboard();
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


  it('desfaz uma alteração do dashboard sem voltar de página ou consumir o atalho nos campos de texto', async () => {
    seed();
    const view = await render(<App />);
    await click(byLabel('Apps'));
    const grid = byLabel('Panels for Grid Test');
    const before = panelsIn(grid).length;
    await click(await catalogItem('Watchlist'));
    assert.equal(panelsIn(grid).length, before + 1);
    const undo = (target: EventTarget) => dispatch(target, new window.KeyboardEvent('keydown', {
      key: 'z', ctrlKey: true, bubbles: true, cancelable: true,
    }));
    const field = document.body.appendChild(document.createElement('input'));
    await undo(field);
    field.remove();
    assert.equal(panelsIn(grid).length, before + 1);
    await undo(document.body);
    assert.equal(panelsIn(grid).length, before);
    await view.unmount();
    await render(<App />);
    assert.equal(panelsIn(byLabel('Panels for Grid Test')).length, before);
  });

  it('importa uma foto na nota de ativo e na geral e exibe a imagem ampliada', async t => {
    seedMarkets();
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    const notes = byLabel('Notes', grid);
    await click(keylessButton('ORBX', byLabel('Watchlist assets', grid)));
    const photo = 'data:image/png;base64,AAAA';
    t.mock.method(window.HTMLCanvasElement.prototype, 'getContext', () => ({ drawImage() {} }));
    t.mock.method(window.HTMLCanvasElement.prototype, 'toDataURL', () => photo);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
    Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async () => ({ width: 640, height: 480, close() {} }) });
    async function importPhoto(label: string) {
      await click(byLabel('Note tools', notes));
      await click(keylessButton('Import photo', notes.querySelector('[role="menu"][aria-label="Note tools"]')!));
      const input = notes.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [new window.File(['photo'], 'photo.png', { type: 'image/png' })] });
      await dispatch(input, new window.Event('change', { bubbles: true }));
      const image = byLabel(label, notes).querySelector('img')!;
      assert.equal(image.getAttribute('src'), photo);
      await click(image);
      const preview = byLabel('Note photo');
      assert.equal(preview.querySelector('img')?.getAttribute('src'), photo);
      await click(byLabel('Close photo', preview));
      assert.equal(document.querySelector('.note-photo-preview'), null);
    }
    try {
      await click(keylessButton('Current', notes));
      await importPhoto('Notes for this asset');
      await click(keylessButton('All', notes));
      await createNoteItem(notes, 'New general');
      await importPhoto('Note content');
      await view.unmount();
      await render(<App />);
      const restored = byLabel('Notes', byLabel('Panels for Markets'));
      await click(keylessButton('Current', restored));
      assert.equal(byLabel('Notes for this asset', restored).querySelector('img')?.getAttribute('src'), photo);
      assert.equal((localStorage.getItem(storageKey)?.match(/data:image\/png;base64,AAAA/g) ?? []).length, 2);
    } finally {
      if (previous) Object.defineProperty(globalThis, 'createImageBitmap', previous);
      else Reflect.deleteProperty(globalThis, 'createImageBitmap');
    }
  });

  it('enquadra a foto e usa o recorte salvo no botão do perfil', async t => {
    seed();
    await render(<App />);
    const profileButton = byLabel('Profile picture');
    await click(profileButton);
    await click(keylessButton('Profile', byLabel('Account menu')));
    const input = byLabel('Profile').querySelector<HTMLInputElement>('input[type="file"]')!;
    const sample = 'data:image/jpeg;base64,AAAA';
    const canvas = window.HTMLCanvasElement.prototype;
    const drawImage = t.mock.fn();
    t.mock.method(canvas, 'getContext', () => ({ clearRect() {}, drawImage }));
    t.mock.method(canvas, 'toDataURL', () => sample);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
    const bitmap = { width: 640, height: 480, close: t.mock.fn() };
    Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async () => bitmap });
    try {
      Object.defineProperty(input, 'files', { value: [new window.File(['photo'], 'photo.jpg', { type: 'image/jpeg' })] });
      await dispatch(input, new window.Event('change', { bubbles: true }));
      const crop = byLabel('Frame your photo');
      assert.deepEqual(drawImage.mock.calls[0].arguments, [bitmap, 80, 0, 480, 480, 0, 0, 256, 256]);
      await click(keylessButton('Save photo', crop));
      assert.equal(bitmap.close.mock.callCount(), 1);
      assert.equal(profileButton.querySelector('img')?.getAttribute('src'), sample);
      assert.equal(byLabel('Profile').querySelector('.profile-photo-preview img')?.getAttribute('src'), sample);
    } finally {
      if (previous) Object.defineProperty(globalThis, 'createImageBitmap', previous);
      else Reflect.deleteProperty(globalThis, 'createImageBitmap');
    }
  });

  it('confirma a saída, abre a página inicial e retoma o workspace após recarregar', async () => {
    seed();
    const view = await render(<App />);
    await click(byLabel('Profile picture'));
    await click(keylessButton('Subscription', byLabel('Account menu')));
    const subscription = byLabel('Subscription');
    assert.match(subscription.textContent ?? '', /Silver.*\$10\/month.*\$60\/year/);
    assert.match(subscription.textContent ?? '', /Gold.*\$150\/month/);
    await click(keylessButton('Tell a friend', document.querySelector('.settings-sidebar')!));
    assert.match(byLabel('Tell a friend').textContent ?? '', /20%.*third, fourth, and fifth/);
    await click(byLabel('Profile picture'));
    await click(keylessButton('Sign out', byLabel('Account menu')));
    await click(keylessButton('Sign out', byLabel('Sign out of Eagle')));
    assert.equal(document.querySelector('main h1')?.textContent, 'Eagle Terminal');
    assert.equal(document.querySelector('.site-header'), null);
    await view.unmount();
    await render(<App />);
    const start = document.querySelector('main')!;
    await click(keylessButton('Open Terminal', start));
    assert.ok(byLabel('Page Home'));
    assert.ok(JSON.parse(localStorage.getItem(storageKey)!).looseDashboards.some(item => item.id === dashboardId));
  });

  it('salva separadamente as mensagens de AI assistant e Human support ao recarregar', async () => {
    seed();
    const view = await render(<App />);
    await click(byLabel('Profile picture'));
    await click(keylessButton('Help center', byLabel('Account menu')));
    const help = byLabel('Help center');
    for (const [channel, message] of [['AI assistant', 'How do I open Markets?'], ['Human support', 'I need help with my profile.']]) {
      const field = byLabel('Message for ' + channel, help);
      const send = keylessButton('Send', field.closest('form')!);
      assert.equal(send.disabled, true);
      await enterValue(field, message);
      await click(send);
      assert.equal((field as HTMLTextAreaElement).value, '');
      assert.equal(byLabel(channel + ' history', help).querySelector('li p')?.textContent, message);
    }
    await view.unmount();
    await render(<App />);
    assert.equal(byLabel('AI assistant history').querySelector('li p')?.textContent, 'How do I open Markets?');
    assert.equal(byLabel('Human support history').querySelector('li p')?.textContent, 'I need help with my profile.');
  });

  it('restaura a última seção de Settings e o dashboard aberto após recarregar', async () => {
    seed();
    const first = await render(<App />);
    await click(byLabel('Profile picture'));
    await click(keylessButton('Help center', byLabel('Account menu')));
    await click(keylessButton('Tell a friend', document.querySelector('.settings-sidebar')!));
    await first.unmount();

    const second = await render(<App />);
    assert.match(byLabel('Tell a friend').textContent ?? '', /Referral rewards/);
    await click(keylessButton('Grid Test', byLabel('Main navigation')));
    assert.ok(byLabel('Page Grid Test'));
    await second.unmount();

    await render(<App />);
    assert.ok(byLabel('Page Grid Test'));
    assert.equal(document.querySelector('.settings-page'), null);
  });

  it('inicia um workspace novo em Home e permite adicionar apps', async () => {
    await render(<App />);
    assert.ok(byLabel('Page Home'));
    await click(byLabel('Apps', byLabel('Toolbar controls')));
    await click(keylessButton('Notes', catalog()));
    assert.ok(byLabel('Notes', byLabel('Panels for Home')));
  });

  it('abre as seções de Settings pelo perfil e mantém Settings apenas na navegação superior', async () => {
    seed();
    await open();
    await click(byLabel('Profile picture'));
    const profile = document.getElementById('topbar-dropdown')!;
    assert.deepEqual([...profile.querySelectorAll('button')].map(item => item.textContent), ['Profile', 'Subscription', 'Tell a friend', 'Help center', 'Sign out']);
    await click(keylessButton('Help center', profile));
    const settings = document.querySelector('.settings-page')!;
    assert.equal(settings.querySelector('section')?.getAttribute('aria-label'), 'Help center');
    assert.match(settings.querySelector('section')?.textContent ?? '', /up to 3 hours/);
    await click(keylessButton('Restart dashboard tour', settings));
    const tour = byLabel('Dashboard tour');
    assert.match(tour.querySelector('h3')?.textContent ?? '', /Pages and dashboards/);
    await click(keylessButton('Next', tour));
    assert.match(tour.querySelector('h3')?.textContent ?? '', /Build your workspace/);
    await click(keylessButton('Back', tour));
    assert.match(tour.querySelector('h3')?.textContent ?? '', /Pages and dashboards/);
    await click(keylessButton('Close', tour));
    const signOut = keylessButton('Sign out', settings);
    assert.ok(signOut.querySelector('svg'));
    await click(signOut);
    const exit = byLabel('Sign out of Eagle');
    assert.match(exit.textContent ?? '', /Are you sure you want to sign out/);
    await click(keylessButton('Cancel', exit));
    assert.equal(settings.querySelector('section')?.getAttribute('aria-label'), 'Help center');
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
    const dashboardOrder = () => [...dropdown.querySelectorAll('.dashboard-row .dashboard-link')].map(button => button.textContent);
    assert.deepEqual(dashboardOrder().slice(0, 2), ['Markets', 'Grid Test']);
    await click(byLabel('Unpin Markets from the toolbar', dropdown));
    await click(byLabel('Pin Markets to the toolbar', dropdown));
    assert.deepEqual(dashboardOrder().slice(0, 2), ['Grid Test', 'Markets']);
    await click(byLabel('Open pages and dashboards'));
    await click(allByLabel('Apps')[0]);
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
    await openMarketsDashboard();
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

  it('posiciona o navegador do gráfico no painel de preço acima do Volume', async t => {
    const measure = HTMLElement.prototype.getBoundingClientRect;
    t.mock.method(HTMLElement.prototype, 'getBoundingClientRect', function (this: HTMLElement) {
      return this.classList.contains('chart-panel-canvas') ? new DOMRect(0, 0, 500, 423) : measure.call(this);
    });
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 12, h: 12 }]);
    const grid = await open();
    await act(async () => { await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve())); });
    const navigation = byLabel('Chart navigation', byLabel('Interactive chart', grid)) as HTMLElement;
    assert.equal(navigation.dataset.visibility, 'On hover');
    assert.equal(Math.round(parseFloat(navigation.style.top) * 423 / 100), 320);
    assert.ok(byLabel('Scroll left', navigation).querySelector('svg'));
    assert.ok(byLabel('Scroll right', navigation).querySelector('svg'));
  });

  it('abre os apps na primeira vez com dados de mercado e do Journal vazios', async t => {
    Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class {
      observe() {}
      disconnect() {}
    } });
    t.after(() => { Reflect.deleteProperty(globalThis, 'ResizeObserver'); });
    const entries = APP_CATALOG.filter(app => app.kind !== 'separator');
    await Promise.all([import('./NaaimExposure.tsx'), import('./WorldMap.tsx')]);
    seed(entries.map((app, index) => ({ id: app.kind, kind: app.kind,
      x: (index % 3) * 12, y: Math.floor(index / 3) * 7, w: 12, h: 7 })));
    const grid = await open();
    assert.deepEqual([...panelsIn(grid)].map(panel => panel.getAttribute('data-kind')).sort(), entries.map(app => app.kind).sort());
    assert.doesNotMatch(grid.textContent!, /under construction|Simulated data|Demo data|Demo prices|Preview Demo|Tale of tape|\b(?:ORBX|NRTX)\b/i);
    assert.match(grid.textContent!, /No holdings|No open positions/);
    assert.match(grid.textContent!, /No NAAIM exposure reports available/);
    assert.match(byLabel('Team', grid).textContent!, /Team collaboration is unavailable on this deployment/);
  });

  it('a asa do gráfico tem watchlist própria: fechar a lateral dela não mexe na da página', async () => {
    seed([
      { id: 'chart', kind: 'chart', x: 0, y: 0, w: 18, h: 18 },
      { id: 'page-list', kind: 'watchlist', x: 18, y: 0, w: 18, h: 18 },
      { id: 'wing-list', kind: 'watchlist', wing: { side: 'left', of: 'chart', at: 0.5 }, x: 0, y: 0, w: 1, h: 1 },
    ]);
    const grid = await open();
    // A asa fica fora da grade: na página só aparecem o gráfico e a watchlist dela.
    assert.equal(panelsIn(grid).length, 2);
    const page = [...panelsIn(grid)][1];

    await click(byLabel('Watchlist wing', grid));
    const wing = grid.querySelector('.grid-panel[data-wing]')!;
    assert.equal(wing.getAttribute('data-wing'), 'left');

    await click(byLabel('Folders and Watchlist divider', wing));
    assert.equal(byLabel('Folders and watchlists', wing).hasAttribute('hidden'), true);
    assert.equal(byLabel('Folders and watchlists', page).hasAttribute('hidden'), false);
    // O que a asa escreve fica na asa; a watchlist da página usa o estado do painel.
    const saved = savedPanels()!;
    assert.equal(saved.find(panel => panel.id === 'wing-list')?.watchlist?.treeCollapsed, true);
    assert.equal(saved.find(panel => panel.id === 'page-list')?.watchlist, undefined);

    await click(keylessButton('Sectors', byLabel('Folders and watchlists', page)));
    assert.equal(savedPanels()!.find(panel => panel.id === 'wing-list')?.watchlist?.listId, undefined);
  });

  it('a asa aberta não se fecha por clique fora: quem a fecha é a própria asa', async () => {
    seed([
      { id: 'chart', kind: 'chart', x: 0, y: 0, w: 18, h: 18 },
      { id: 'wing-list', kind: 'watchlist', wing: { side: 'left', of: 'chart', at: 0.5 }, x: 0, y: 0, w: 1, h: 1 },
    ]);
    const grid = await open();
    const asa = byLabel('Watchlist wing', grid);
    await click(asa);
    assert.ok(grid.querySelector('.grid-panel[data-wing]'), 'a asa abriu');

    /* A gaveta abre por cima do gráfico, e mexer no gráfico com ela aberta é o uso
       normal dela: o clique ali não pode levar a asa embora. */
    await pointer(panelsIn(grid)[0], 'pointerdown', 400, 300);
    assert.ok(grid.querySelector('.grid-panel[data-wing]'), 'o clique no gráfico deixa a asa aberta');

    await click(asa);
    assert.equal(grid.querySelector('.grid-panel[data-wing]'), null, 'a mesma asa fecha');

    await click(asa);
    await key(grid, 'Escape');
    assert.equal(grid.querySelector('.grid-panel[data-wing]'), null, 'Escape também fecha');
  });

  it('o botão direito no fundo da página e no vazio da barra abre o menu da engrenagem', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 18, h: 18 }]);
    const grid = await open();
    const direito = (element: Element) => dispatch(element,
      new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 240, clientY: 180 }));
    const menu = () => document.querySelector<HTMLElement>('.action-menu[aria-label="Add Apps settings"]');

    /* Dentro de uma caixa o botão direito é do app que mora nela. */
    await direito(panelsIn(grid)[0]);
    assert.equal(menu(), null, 'dentro da caixa o menu da página não entra');

    await direito(grid.parentElement!);
    assert.ok(menu(), 'no fundo da página abre o menu da engrenagem');
    assert.ok(keylessButton('Themes', menu()!), 'com os mesmos itens da engrenagem');
    await key(menu()!, 'Escape');
    assert.equal(menu(), null, 'e Escape fecha');

    /* A barra de cima é da página do mesmo jeito que o fundo dela. */
    await direito(document.querySelector('.topbar')!);
    assert.ok(menu(), 'no vazio da barra de cima também abre');
    await key(menu()!, 'Escape');

    /* Em cima de um botão da barra não: ali o menu é o daquele botão. */
    await direito(byLabel('Open pages and dashboards'));
    assert.equal(menu(), null, 'em cima de um botão da barra o menu da página não entra');
  });

  it('mantém a lateral, a lista e o ativo selecionado independentes em duas caixas de Watchlist', async () => {
    seed([
      { id: 'first', kind: 'watchlist', x: 0, y: 0, w: 18, h: 18 },
      { id: 'second', kind: 'watchlist', x: 18, y: 0, w: 18, h: 18 },
    ]);
    const stored = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    stored.looseDashboards.find(dashboard => dashboard.id === dashboardId)!.marketData = { ...marketFixture(), symbol: 'ORBX' };
    localStorage.setItem(storageKey, JSON.stringify(stored));

    const grid = await open();
    const [first, second] = [...panelsIn(grid)];
    await click(byLabel('Folders and Watchlist divider', first));
    assert.equal(byLabel('Folders and watchlists', first).hasAttribute('hidden'), true);
    assert.equal(byLabel('Folders and watchlists', second).hasAttribute('hidden'), false);

    await click(keylessButton('NRTX', byLabel('Watchlist assets', second)));
    assert.equal(keylessButton('ORBX', byLabel('Watchlist assets', first)).getAttribute('aria-pressed'), 'true');
    assert.equal(keylessButton('NRTX', byLabel('Watchlist assets', second)).getAttribute('aria-pressed'), 'true');
    assert.doesNotMatch(first.textContent!, /Daily close/);
    assert.doesNotMatch(second.textContent!, /Daily close/);

    await click(keylessButton('Sectors', byLabel('Folders and watchlists', second)));
    assert.ok(keylessButton('ORBX', byLabel('Watchlist assets', first)));
    assert.equal(savedPanels()?.[1].watchlist?.listId, 'universe-sectors');
    await cleanup();
    const [restoredFirst, restoredSecond] = [...panelsIn(await open())];
    assert.equal(byLabel('Folders and watchlists', restoredFirst).hasAttribute('hidden'), true);
    assert.equal(byLabel('Folders and watchlists', restoredSecond).hasAttribute('hidden'), false);
    assert.ok(keylessButton('ORBX', byLabel('Watchlist assets', restoredFirst)));
  });

  it('começa vazia e cada clique no catálogo cria exatamente um painel, gravado na hora', async () => {
    seed();
    seedSymbol('AAPL');
    const grid = await open();
    assert.equal(panelsIn(grid).length, 0);
    const [toolbar, empty] = allByLabel('Apps');
    assert.ok(toolbar.closest('.topbar') && grid.contains(empty));

    await click(empty);
    assert.equal(empty.getAttribute('aria-expanded'), 'true');
    await click(await catalogItem('Chart'));
    assert.ok(catalog());
    assert.equal(panelsIn(grid).length, 1);
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart', x: 0, y: 0, w: 25, h: 20 }]);
    const chart = byLabel('Interactive chart', grid);
    // Background, series, crosshair and the drawings, which hold no memory while there are none.
    assert.deepEqual([...chart.querySelectorAll('canvas')].map(canvas => canvas.width > 0), [true, true, true, false]);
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
    assert.ok(byLabel('AAPL chart', chart));
    assert.doesNotMatch(chart.textContent!, /Simulated data/);
    await dispatch(header, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 180, clientY: 28 }));
    const headerMenu = byLabel('Actions for Chart', panel) as HTMLElement;
    assert.equal(headerMenu.style.left, '180px');
    assert.equal(headerMenu.style.top, '28px');
    options.getBoundingClientRect = () => ({ left: 18, right: 38, top: 10, bottom: 30, width: 20, height: 20, x: 18, y: 10, toJSON() {} });
    await click(options);
    assert.equal((byLabel('Actions for Chart', panel) as HTMLElement).style.top, '30px');
    await key(byLabel('Actions for Chart', panel), 'Escape');

    await openChartAction('Add');
    const picker = byLabel('Chart tools', panel);
    assert.ok(keylessButton('Public Library', picker));
    await click(keylessButton('Chart Types', picker));
    await click(byLabel('Pin Candles', picker));
    assert.equal(byLabel('Unpin Candles', picker).getAttribute('aria-pressed'), 'true');
    await click(keylessButton('Candles', picker));
    assert.equal(panel.querySelector('[aria-label="Chart tools"]'), null);
    assert.equal(savedPanels()?.[0].chartSettings?.type, 'candlestick');

    await dispatch(keylessButton('SMA 50', chart), new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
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
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart', x: 0, y: 0, w: 25, h: 20 }, { kind: 'watchlist', x: 25, y: 0, w: 6, h: 8 }]);
  });

  it('adds a saved indicator directly below the public library shortcut', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 16, h: 12 }]);
    const script = newScript('Indicator', [], 'indicator("Saved")\nplot(close)');
    localStorage.setItem(projectKey, JSON.stringify([script]));
    const grid = await open();
    await click(byLabel('Add', grid));
    const picker = byLabel('Chart tools', grid);
    const library = keylessButton('Public Library', picker);
    const saved = byLabel('Saved indicators', picker);
    assert.ok(library.compareDocumentPosition(saved) & 4);
    await click(keylessButton(script.name, saved));
    const restored = parseWorkspace(localStorage.getItem(storageKey)!);
    const chart = restored?.looseDashboards.find(item => item.id === dashboardId)?.panels[0];
    assert.equal(chart?.chartSettings?.indicators.at(-1)?.builder?.id, script.id);
  });

  it('gerencia templates do Add com ícone, ticker, período, sobrescrita e exclusão do pin', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 16, h: 12 }]);
    const savedState = () => JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    const dashboard = (state: Workspace) => state.looseDashboards.find(item => item.id === dashboardId)!;
    let state = savedState();
    dashboard(state).marketData = { ...marketFixture(), symbol: 'AAPL' };
    localStorage.setItem(storageKey, JSON.stringify(state));
    let grid = await open();
    const picker = async (section: string) => {
      await click(byLabel('Add', grid));
      const tools = byLabel('Chart tools', grid);
      await click(keylessButton(section, tools));
      return tools;
    };
    let tools = await picker('Timeframes');
    const customInput = byLabel('Add a timeframe', tools);
    assert.equal(customInput.hasAttribute('readonly'), true);
    for (const control of [customInput, byLabel('Add timeframe', tools)]) {
      assert.equal(control.getAttribute('aria-disabled'), 'true');
      assert.equal(control.getAttribute('title'), 'Custom timeframes are unavailable');
    }
    await enterValue(byLabel('Search chart tools', tools), '39m');
    await key(byLabel('Search chart tools', tools), 'Enter');
    // O piloto não aceita timeframe personalizado: nada é criado nem aplicado.
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, undefined);
    assert.equal(savedState().chartLibrary?.customTimeframes?.includes('39m') ?? false, false);
    await enterValue(byLabel('Search chart tools', tools), '30m');
    await click(keylessButton('30min', tools));
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '30m');
    // Escolher o timeframe já fecha o picker; não há o que fechar com Escape.
    assert.equal(allByLabel('Chart tools', grid).length, 0);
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
    assert.partialDeepStrictEqual(savedState().chartLibrary!.templates[0], { name: 'Timing v2', icon: 'T1', symbol: 'AAPL', timeframe: '30m' });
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
    dashboard(state).marketData = { ...marketFixture(), symbol: 'NVDA' };
    dashboard(state).panels![0].chartSettings = { ...savedChart, type: 'area', timeframe: '1D' };
    localStorage.setItem(storageKey, JSON.stringify(state));
    grid = await open();
    tools = await picker('Templates');
    await click(keylessButton('Timing v2', tools));
    assert.equal(dashboard(savedState()).marketData?.symbol, 'AAPL');
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '30m');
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
      lists: [...DEFAULT_MARKET.lists, { id: 'extra', name: 'Extra', folderId: null, symbols: ['AAPL', 'NVDA'] }], symbol: 'AAPL' };
    localStorage.setItem(storageKey, JSON.stringify(state));
    const grid = await open();
    const [first, second] = allByLabel('Chart', grid);
    const shownSymbol = (panel: Element) =>
      panel.querySelector('.chart-panel-canvas')!.getAttribute('aria-label')!.split(' ')[0];
    const pick = async (panel: Element, ticker: string) => {
      await click(byLabel('Search symbol', panel));
      await enterValue(byLabel('Symbol', panel), ticker);
      const result = [...byLabel('Symbol results', panel).querySelectorAll('button')]
        .find(button => button.querySelector('strong')?.textContent === ticker)!;
      await click(result);
    };

    // Ambos começam amarelos (mesmo grupo), então seguem o mesmo ativo.
    assert.equal(shownSymbol(first), 'AAPL');
    assert.equal(shownSymbol(second), 'AAPL');
    await pick(first, 'NVDA');
    assert.equal(shownSymbol(first), 'NVDA');
    assert.equal(shownSymbol(second), 'NVDA');

    // Pintando o segundo de vermelho, ele sai do grupo amarelo e deixa de seguir.
    await click(byLabel('Link color: Yellow', second));
    await click(byLabel('Red', second));
    assert.equal(shownSymbol(second), 'NVDA');
    await pick(first, 'AAPL');
    assert.equal(shownSymbol(first), 'AAPL');
    assert.equal(shownSymbol(second), 'NVDA');

    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const savedDash = saved.looseDashboards.find(item => item.id === dashboardId)!;
    assert.equal(savedDash.panels!.find(panel => panel.id === 'c2')!.color, 'red');
    assert.equal(savedDash.marketData!.symbol, 'AAPL');
    assert.equal(savedDash.marketData!.linkSymbols!.red, 'NVDA');
  });

  it('aplica LR no primeiro clique mesmo com uma pausa antes de soltar e mantém o arraste por movimento', async () => {
    const { DEFAULT_CHART } = await import('../chart/chartSettings.ts');
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    const { type, indicators, appearance } = DEFAULT_CHART;
    state.chartLibrary = { favorites: ['template:linda'], templates: [
      { id: 'linda', name: 'LR', settings: { type, indicators, appearance }, timeframe: '1W' },
    ] };
    localStorage.setItem(storageKey, JSON.stringify(state));
    seedSymbol('AAPL');
    const grid = await open();
    const toolbar = grid.querySelector<HTMLElement>('.chart-shortcuts')!;
    setBox(toolbar, 400, 21);
    const shortcut = byLabel('LR', toolbar);
    await pointer(shortcut, 'pointerdown', 67, 10);
    await new Promise(resolve => setTimeout(resolve, 200));
    await pointer(shortcut, 'pointerup', 67, 10);
    await dispatch(shortcut, new window.MouseEvent('click', { bubbles: true, detail: 1 }));
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '1W');
    assert.equal(allByLabel('Chart tools', grid).length, 0);
    await pointer(shortcut, 'pointerdown', 67, 10);
    await pointer(shortcut, 'pointermove', 148, 10);
    await pointer(shortcut, 'pointerup', 148, 10);
    assert.equal(shortcut.style.gridColumn, '6');
  });

  it('agrupa favoritos por arraste e continua com os atalhos ao remover o grupo', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    state.chartLibrary = { favorites: ['type:candlestick', 'timeframe:1W', 'timeframe:4h'], templates: [] };
    localStorage.setItem(storageKey, JSON.stringify(state));
    seedSymbol('AAPL');
    const grid = await open();
    const toolbar = grid.querySelector<HTMLElement>('.chart-shortcuts')!;
    setBox(toolbar, 400, 21);
    const weekly = byLabel('Weekly', toolbar);
    await dispatch(weekly, new window.MouseEvent('contextmenu', { bubbles: true, clientX: 94, clientY: 10 }));
    await click(byLabel('Options for Weekly', grid).querySelector('button')!);
    await enterValue(byLabel('Group name or emoji', grid), '📈');
    await click(keylessButton('Create', byLabel('Create group', grid)));
    const group = byLabel('📈', toolbar) as HTMLButtonElement;
    const x = (Number(group.style.gridColumn) - 0.5) * 27;
    await pointer(weekly, 'pointerdown', 94, 10);
    await pointer(weekly, 'pointermove', x, 10);
    await pointer(weekly, 'pointerup', x, 10);
    assert.equal(toolbar.querySelector('[aria-label="Weekly"]'), null);
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.deepEqual(saved.chartLibrary?.favoriteGroups?.[0].members, ['timeframe:1W']);
    const fourHours = byLabel('240 minutes (4 hours)', toolbar);
    await pointer(fourHours, 'pointerdown', 121, 10);
    await pointer(fourHours, 'pointermove', x, 10);
    await pointer(fourHours, 'pointerup', x, 10);
    await click(group);
    const menu = grid.querySelector('[role="menu"][aria-label="📈"]')!;
    assert.equal(menu.querySelector('.chart-group-title')?.textContent, '📈');
    assert.deepEqual([...menu.querySelectorAll('.chart-toolbar-menu-item')].map(item => item.textContent),
      ['Weekly', '240 minutes (4 hours)']);
    await click(byLabel('Move 240 minutes (4 hours) out of group', menu));
    assert.ok(byLabel('240 minutes (4 hours)', toolbar));
    await click(keylessButton('Weekly', menu));
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '1W');
    await dispatch(group, new window.MouseEvent('contextmenu', { bubbles: true }));
    await click(byLabel('Options for 📈', grid).querySelector('button:last-child')!);
    assert.ok(byLabel('Weekly', toolbar));
  });

  it('devolve o período à parte visível da barra mesmo que a posição antiga esteja fora dela', async () => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    seedSymbol('AAPL');
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    state.chartLibrary = {
      actionsMigrated: true, templates: [], favorites: ['group:tf', 'timeframe:1W', 'timeframe:4h'],
      favoriteSlots: { 'group:tf': 0, 'timeframe:1W': 18, 'timeframe:4h': 1 },
      favoriteGroups: [{ id: 'group:tf', label: 'TF', members: ['timeframe:1W', 'timeframe:4h'] }],
    };
    localStorage.setItem(storageKey, JSON.stringify(state));
    const grid = await open();
    const toolbar = grid.querySelector<HTMLElement>('.chart-shortcuts')!;
    await click(byLabel('TF', toolbar));
    const menu = grid.querySelector('[role="menu"][aria-label="TF"]')!;
    await pointer(byLabel('Move Weekly out of group', menu), 'pointerdown', 85, 24);
    assert.ok(byLabel('Weekly', toolbar));
    assert.equal(menu.querySelector('[aria-label="Move Weekly out of group"]'), null);
    const saved: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    assert.deepEqual(saved.chartLibrary?.favoriteGroups?.[0].members, ['timeframe:4h']);
    assert.equal(saved.chartLibrary?.favoriteSlots?.['timeframe:1W'], 1);
    assert.equal(saved.chartLibrary?.favoriteSlots?.['timeframe:4h'], 18);
    await cleanup();
    const reopened = await open();
    assert.ok(byLabel('Weekly', reopened.querySelector('.chart-shortcuts')!));
  });

  it('salva as posições dos atalhos do Chart e mantém as vagas entre eles', async t => {
    seed([{ id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }]);
    const state: Workspace = JSON.parse(localStorage.getItem(storageKey)!);
    state.chartLibrary = { favorites: ['type:candlestick', 'timeframe:1W'], templates: [] };
    localStorage.setItem(storageKey, JSON.stringify(state));
    seedSymbol('AAPL');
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
    await key(byLabel('Historical chart', grid), 'Escape');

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

  it('compartilha o catálogo entre Watchlist e Data Bar e restaura os campos por ativo', async () => {
    seed([
      { id: 'list', kind: 'watchlist', x: 0, y: 0, w: 12, h: 12 },
      { id: 'price', kind: 'chart', x: 12, y: 0, w: 16, h: 12 },
    ]);
    const state = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    const fixture = marketFixture();
    state.looseDashboards.find(item => item.id === dashboardId)!.marketData = {
      ...fixture, symbol: 'AAPL', listId: 'favorites',
      lists: fixture.lists.map(list => list.id === 'favorites' ? { ...list, symbols: ['AAPL', 'NVDA'] } : list),
      fundamentals: { AAPL: { 'RS Rating': 78 }, NVDA: { 'RS Rating': 92 } },
    };
    localStorage.setItem(storageKey, JSON.stringify(state));
    // A Data Bar só mostra métricas do ativo quando o gráfico está na ponta do histórico.
    const bars = [23, 24].map(day => ({ time: Date.UTC(2026, 11, day) / 1000, open: 10, high: 12, low: 9, close: 11, volume: 1000 }));
    mock.method(globalThis, 'fetch', async (input: string) => {
      const { pathname, searchParams } = new URL(input, 'http://localhost');
      if (pathname === '/api/chart-history' && ['AAPL', 'NVDA'].includes(searchParams.get('symbol')!)) {
        return Response.json({ bars, reachedStart: true });
      }
      if (pathname === '/api/chart-live') return Response.json({ session: null, symbols: {} });
      return new Response(null, { status: 404 });
    });
    let grid = await open();
    await click(byLabel('Add column', grid));
    const menu = grid.querySelector('[role=menu][aria-label="Add column"]')!;
    const categories = (root: Element) => [...root.querySelectorAll('.apps-section-heading .metric-field-count')]
      .map(count => count.closest('[role=group]')!.getAttribute('aria-label'));
    const groups = categories(menu);
    assert.equal(groups.length, 10);
    await enterValue(byLabel('Search columns', menu), 'MS_003');
    await click(keylessButton('RS Rating', menu));
    const table = byLabel('Watchlist assets', grid);
    assert.match(keylessButton('AAPL', table).closest('tr')!.textContent!, /78/);
    await click(byLabel('Options for Chart', grid));
    await click(keylessButton('Settings', byLabel('Actions for Chart', grid)));
    const drawer = byLabel('Chart settings', grid);
    await click(keylessButton('Data Bar', drawer));
    assert.deepEqual(categories(drawer), groups);
    await enterValue(byLabel('Search data points', drawer), 'MS_003');
    await click(byLabel('RS Rating', drawer));
    await key(drawer, 'Escape');
    await waitForDataBar(grid, /RS Rating 78/);
    await click(keylessButton('NVDA', table));
    await waitForDataBar(grid, /RS Rating 92/);
    await cleanup();
    grid = await open();
    assert.ok(keylessButton('RS Rating', byLabel('Watchlist assets', grid)));
    await waitForDataBar(grid, /RS Rating 92/);
  });

  it('configura a Data Bar, sincroniza opções e restaura a aparência dos gráficos', async () => {
    seed([
      { id: 'chart-a', kind: 'chart', x: 0, y: 0, w: 16, h: 12 },
      { id: 'chart-b', kind: 'chart', x: 16, y: 0, w: 16, h: 12 },
    ]);
    seedSymbol('AAPL');
    let grid = await open();
    const settings = async (panel: Element) => {
      await click(byLabel('Options for Chart', panel));
      await click(keylessButton('Settings', byLabel('Actions for Chart', panel)));
      return byLabel('Chart settings', panel);
    };
    const first = panelsIn(grid)[0];
    const savedDataBar = (index: number) => savedPanels()?.[index].chartSettings?.appearance.dataBar;
    let drawer = await settings(first);
    await click(keylessButton('Data Bar', drawer));
    await enterValue(byLabel('Search data points', drawer), 'Volume');
    const volume = byLabel('Volume', drawer);
    const dollarVolume = byLabel('Dollar volume', drawer);
    await click(volume);
    await click(dollarVolume);
    await key(byLabel('Reorder Dollar volume', drawer), 'ArrowUp');
    const custom = byLabel('Custom name for Dollar volume', drawer) as HTMLInputElement;
    await enterValue(custom, 'Turnover');
    await dispatch(custom, new window.FocusEvent('focusout', { bubbles: true }));
    assert.deepEqual(savedDataBar(0)?.selected, ['dollarVolume', 'volume']);
    assert.equal(savedDataBar(0)?.styles?.dollarVolume?.label, 'Turnover');
    assert.equal(allByLabel('Chart data bar', first).length, 0);
    await click(byLabel('Add rule for Dollar volume', drawer));
    await enterValue(byLabel('Dollar volume rule 1 value', drawer), '1K');
    const ruleColor = [...drawer.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Dollar volume rule 1 text')!.querySelector('input')!;
    await enterValue(ruleColor, '#ff0000');
    assert.partialDeepStrictEqual(savedDataBar(0)?.styles?.dollarVolume?.rules, [{ value: '1K', text: '#ff0000' }]);
    await click(keylessButton('Display', drawer));
    const sync = byLabel('Sync in dashboard', drawer);
    await click(sync.querySelector('label button')!);
    await key(drawer, 'Escape');
    await click(byLabel('Add', first));
    const picker = byLabel('Chart tools', first);
    await click(keylessButton('Timeframes', picker));
    await click(keylessButton('W', picker));
    assert.deepEqual(savedPanels()?.map(panel => panel.chartSettings?.timeframe), ['1W', '1W']);
    drawer = await settings(first);
    // Apply por secao, como no Lab: o botao do titulo leva so os campos daquela secao.
    await click(byLabel('Countdown', drawer));
    await click(byLabel('Color bars based on previous close', drawer));
    await click(byLabel('Apply scales to all charts on this dashboard', drawer));
    assert.equal(savedPanels()?.[1].chartSettings?.appearance.advanced?.countdown, true);
    assert.equal(savedPanels()?.[1].chartSettings?.appearance.advanced?.previousClose, undefined);
    await click(keylessButton('Apply All', drawer));
    assert.deepEqual(savedDataBar(1)?.selected, ['dollarVolume', 'volume']);
    assert.equal(savedDataBar(1)?.styles?.dollarVolume?.label, 'Turnover');
    const priceScale = [...drawer.querySelectorAll('label')].find(label => label.textContent?.startsWith('Price scale'))!.querySelector('select')!;
    priceScale.value = 'log';
    await dispatch(priceScale, new window.Event('change', { bubbles: true }));
    assert.equal(savedPanels()?.[0].chartSettings?.appearance.scale, 'log');
    await click(keylessButton('Reset Chart to Defaults', drawer));
    await click(keylessButton('Confirm reset', drawer));
    assert.equal(savedPanels()?.[0].chartSettings?.appearance.scale, 'linear');
    assert.equal(savedPanels()?.[0].chartSettings?.timeframe, '1W');
    assert.deepEqual(savedDataBar(0)?.selected, ['dollarVolume', 'volume']);

    await cleanup();
    grid = await open();
    assert.deepEqual(savedDataBar(1)?.selected, ['dollarVolume', 'volume']);
    assert.equal(savedDataBar(1)?.styles?.dollarVolume?.label, 'Turnover');
    drawer = await settings(panelsIn(grid)[0]);
    await click(keylessButton('Data Bar', drawer));
    await click(keylessButton('Clear Data Bar', drawer));
    assert.deepEqual(savedDataBar(0)?.selected, []);
    assert.deepEqual(savedDataBar(1)?.selected, ['dollarVolume', 'volume']);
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
    assert.equal(savedPanels()?.[0].chartSettings?.indicators[0].outputs?.legendValues, true);
    assert.equal(byLabel('SMA 32', chart).textContent, 'SMA 32');

    await click(keylessButton('Visibility', editor));
    const daily = [...editor.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Days')!.querySelector('input')!;
    await click(daily);
    // Com o piloto, o estudo oculto sai da legenda e é reaberto pela lista de aplicados do Add.
    assert.equal(allByLabel('SMA 32', chart).length, 0);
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

    await click(byLabel('Add', grid));
    const applied = byLabel('Chart tools', grid);
    await click(keylessButton('Indicators', applied));
    await click(keylessButton('SMA 32', applied));
    const reopened = byLabel('SMA 32 settings', grid);
    await click(keylessButton('Visibility', reopened));
    const restoredDaily = [...reopened.querySelectorAll('label')].find(label => label.textContent?.trim() === 'Days')!.querySelector('input')!;
    await click(restoredDaily);
    assert.equal(byLabel('SMA 32', chart).hasAttribute('data-off-timeframe'), false);
    assert.deepEqual(savedPanels()![0].chartSettings!.indicators.filter(item => item.kind === 'sma')
      .map(item => item.visibility?.Days.on), [true, false]);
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
    assert.doesNotMatch(rs.textContent!, /Simulated benchmark data/);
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
    // Existing catalog entries from the previous release remain manageable without an executable script.
    const prior = JSON.parse(localStorage.getItem(storageKey)!);
    prior.catalogApps = [{ kind: 'custom:legacy', name: 'Mapa de opções', section: 'RESEARCH' }];
    localStorage.setItem(storageKey, JSON.stringify(prior));
    let grid = await open();
    await click(allByLabel('Apps')[0]);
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
    assert.equal(allByLabel('Create panel', catalog()).length, 0);
    assert.equal(allByLabel('Create or browse apps', catalog()).length, 0);
    await click(settings);
    const settingsMenu = byLabel('Add Apps settings', catalog());
    assert.deepEqual([...settingsMenu.querySelectorAll('button, hr')].map(item => item.matches('hr') ? '—' : item.textContent),
      ['Public Library', 'Builder', 'Separator', '—', 'Themes', 'Panels', 'Page overflow', '—', 'Widgets', 'Shortcuts']);
    const shortcutsEntry = keylessButton('Shortcuts', settingsMenu);
    assert.ok(shortcutsEntry.querySelector('.apps-preference-icon'));
    await click(shortcutsEntry);
    const shortcuts = byLabel('Shortcuts', catalog());
    assert.equal(shortcuts.getAttribute('role'), 'dialog');
    assert.deepEqual([...shortcuts.querySelectorAll('th')].map(cell => cell.textContent), ['Action', 'Keyboard', 'Mouse']);
    assert.equal(shortcuts.querySelectorAll('tbody tr').length, 0);
    await key(shortcuts, 'Escape');
    await click(settings);
    await click(keylessButton('Builder', byLabel('Add Apps settings', catalog())));
    assert.ok(keylessButton('Builder', byLabel('Main navigation')));
    const builder = byLabel('Code workspace');
    assert.ok(byLabel('Source code', builder));
    assert.ok(byLabel('Preview', builder));
    await click(keylessButton('Save', builder));
    const name = byLabel('App name') as HTMLInputElement;
    setValue.call(name, 'Mapa de opções');
    await dispatch(name, new window.Event('input', { bubbles: true }));
    await click(byLabel('App category'));
    await click(keylessButton('Research', byLabel('App category options')));
    await click(byLabel('Save script').querySelector('button[type=submit]'));
    assert.match(byLabel('Save script').textContent ?? '', /empty/i);
    await click(keylessButton('Cancel', byLabel('Save script')));
    await click(byLabel('New', builder));
    await click(byLabel('New menu').querySelectorAll('[role=menuitem]')[2]);
    await enterValue(byLabel('Source code', builder), 'PRICE / MA200');
    await click(keylessButton('Save', builder));
    await enterValue(byLabel('App name', builder), 'PRICE_RATIO');
    await click(keylessButton('Save', byLabel('Save script')));
    assert.match(builder.textContent ?? '', /Saved to the dashboard Screener/);
    const workspace: Workspace = parseWorkspace(localStorage.getItem(storageKey)!)!;
    assert.equal(workspace.looseDashboards.find(item => item.id === dashboardId)?.marketData?.customWatchMetrics?.PRICE_RATIO, 'PRICE / MA200');
    await click(keylessButton('Grid Test', byLabel('Main navigation')));
    await click(byLabel('Apps', byLabel('Toolbar controls')));
    assert.equal(category('RESEARCH').getAttribute('aria-expanded'), 'true');
    const added = [...catalog().querySelectorAll<HTMLButtonElement>('.apps-catalog-item')].find(item => item.textContent === 'Mapa de opções')!;
    await click(added);
    assert.equal(panelsIn(byLabel('Panels for Grid Test'))[0].getAttribute('aria-label'), 'Mapa de opções');

    await cleanup();
    grid = await open();
    assert.equal(panelsIn(grid)[0].getAttribute('aria-label'), 'Mapa de opções');

    await click(allByLabel('Apps')[0]);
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
    await click(allByLabel('Apps')[0]);
    const sections = [...catalog().querySelectorAll('.apps-section-heading button')];
    assert.deepEqual(sections.map(button => button.textContent), ['Favorites', 'Core', 'Visualizations', 'Research', 'On-chain', 'Journal', 'Tools']);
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
    await click(allByLabel('Apps')[0]);
    await click(allByLabel('Apps')[0]);
    assert.equal(category('FAVORITES').getAttribute('aria-expanded'), 'false');
    assert.equal(category('TOOLS').getAttribute('aria-expanded'), 'false');

    await cleanup();
    await open();
    await click(allByLabel('Apps')[0]);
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
    await click(allByLabel('Apps')[0]);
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

    assert.deepEqual(names(), ['Watchlist', 'AI Terminal', 'Sazonalidade', 'Sentimento']);
    await moveSentiment('Sazonalidade', 'before');
    assert.deepEqual(names(), ['Watchlist', 'AI Terminal', 'Sentimento', 'Sazonalidade']);
    await moveSentiment('Watchlist', 'before');
    assert.deepEqual(names(), ['Sentimento', 'Watchlist', 'AI Terminal', 'Sazonalidade']);
    await moveSentiment('Watchlist', 'after');
    assert.deepEqual(names(), ['Watchlist', 'Sentimento', 'AI Terminal', 'Sazonalidade']);
    assert.equal(savedPanels(), undefined);

    await cleanup();
    await open();
    await click(allByLabel('Apps')[0]);
    assert.deepEqual(names(), ['Watchlist', 'Sentimento', 'AI Terminal', 'Sazonalidade']);
  });

  it('Alerts e Profile abrem caixas compactas independentes do Add Apps', async () => {
    seed();
    await open();
    await click(allByLabel('Apps')[0]);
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

  it('arrastar do catálogo mostra a prévia e cria um painel ao soltar num destino válido', async () => {
    seed();
    const grid = await open();
    await click(allByLabel('Apps')[0]);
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
    await click(allByLabel('Apps')[0]);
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
    // The frame follows the pointer before the place is saved, and stays there after the release and the next step.
    const before = parseFloat(floating.style.left);
    const grip = byLabel('Move Chart', floating);
    await pointer(grip, 'pointerdown', 100, 100);
    await pointer(grip, 'pointermove', 140, 100);
    assert.equal(parseFloat(floating.style.left), before + 40);
    await pointer(grip, 'pointerup', 140, 100);
    assert.equal(parseFloat(floating.style.left), before + 40);
    await key(byLabel('Move Chart', floating), 'ArrowRight');
    assert.equal(parseFloat(floating.style.left), before + 56);
    await click(byLabel('Options for Chart', floating));
    await click(keylessButton('Return to dashboard', byLabel('Actions for Chart', floating)));
    assert.equal(byLabel('Chart', grid).hasAttribute('data-popup'), false);

    await click(await action('Chart', 'Pop up'));
    await click(keylessButton('Open in separate window', byLabel('Pop up Chart')));
    assert.equal(popUp.mock.callCount(), 1);
    assert.equal(popupDocument.title, 'Chart');
    assert.equal(popupDocument.querySelectorAll('.chart-panel-canvas canvas').length, 4);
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
    await click(allByLabel('Apps')[1]);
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
    assert.partialDeepStrictEqual(savedPanels(), [{ kind: 'chart', x: 0, y: 0, w: 29, h: 22 }, { kind: 'alerts', x: 29, y: 0, w: 6, h: 6 }]);
  });
});

describe('painéis de Markets', () => {
  it('troca o template de Metrics pela classe de ativo e edita métricas em lote', async () => {
    seedMarkets();
    const state = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    const data = state.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData!;
    data.assetClasses = { ORBX: 'Stocks', NRTX: 'Currencies' };
    data.metricsProfiles = [{ id: 'fx-template', name: 'FX', hiddenFundamentals: ['Composite Rating'] }];
    localStorage.setItem(storageKey, JSON.stringify(state));
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    const table = byLabel('Watchlist assets', grid);
    const metrics = byLabel('Metrics', grid);
    await click(keylessButton('NRTX', table));
    await click(byLabel('Customize', metrics));
    const customize = byLabel('Customize Metrics', metrics);
    const options = byLabel('Metrics selection options', customize);
    const classes = keylessButton('By asset class', byLabel('Favorite Metrics templates', customize));
    await click(classes);
    const classMenu = byLabel('Templates by asset class', customize);
    assert.equal((byLabel('Template asset class', classMenu) as HTMLSelectElement).value, 'Currencies');
    await enterValue(byLabel('Default template for asset class', classMenu), 'profile:fx-template');
    assert.equal(classMenu.querySelector('[aria-label="Current asset class"]'), null);
    await click(classes);
    assert.doesNotMatch(metrics.querySelector('.market-metrics')!.textContent!, /Composite Rating/);
    await click(options);
    await click(keylessButton('Select', customize.querySelector('[role="menu"][aria-label="Metrics selection options"]')!));
    await enterValue(byLabel('Search metrics', customize), 'Rating');
    await click(keylessButton('RS Rating', customize));
    await click(keylessButton('EPS Rating', customize));
    await click(keylessButton('Hide', byLabel('Selection actions', customize)));
    const visibleFields = [...metrics.querySelectorAll('.market-metrics dt')].map(item => item.textContent);
    assert.ok(!visibleFields.includes('RS Rating') && !visibleFields.includes('EPS Rating'));
    await key(byLabel('Search metrics', customize), 'Escape');
    await click(keylessButton('ORBX', table));
    assert.match(metrics.querySelector('.market-metrics')!.textContent!, /Composite Rating/);
  });

  it('seleciona ativos em lote, adiciona colunas e salva a divisão de Notes', async () => {
    seedMarkets();
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    const watch = byLabel('Watchlist', grid);
    const table = byLabel('Watchlist assets', watch);
    await dispatch(keylessButton('ORBX', table), new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Select', byLabel('Actions for ORBX', watch)));
    await click(byLabel('Select NRTX', table));
    await click(keylessButton('Copy to', byLabel('Selection actions', watch)));
    await click(keylessButton('Sectors', byLabel('Copy to selected', watch)));
    assert.ok(byLabel('2 assets in Sectors', watch));
    const sidebar = byLabel('Folders and watchlists', watch);
    await click(byLabel('Options for Sectors', sidebar));
    await click(keylessButton('Select', byLabel('Watchlist options', sidebar)));
    await click(byLabel('Select Indices', sidebar));
    await click(keylessButton('Share', byLabel('Selection actions', sidebar)));
    const sharing = byLabel('Share selected', sidebar);
    assert.match((byLabel('Share selection', sharing) as HTMLTextAreaElement).value, /Sectors\nORBX, NRTX/);
    await key(sharing, 'Escape');
    await click(keylessButton('Done', byLabel('Selection actions', sidebar)));
    await dispatch(table.querySelector('thead [data-column="Ticker"]')!, new window.MouseEvent('contextmenu', { bubbles: true }));
    await click(keylessButton('Delete column', byLabel('Column options', watch)));
    await click(byLabel('Add column', watch));
    await click(byLabel('Column selection options', watch));
    const columnMenu = watch.querySelector('[role="menu"][aria-label="Column selection options"]')!;
    await click(keylessButton('Select', columnMenu));
    await click(keylessButton('Ticker', watch.querySelector('[aria-label="Add column"][role="menu"]')!));
    await click(keylessButton('Add columns', byLabel('Selection actions', watch)));
    assert.ok(table.querySelector('th[data-column="Ticker"]'));
    const notes = byLabel('Notes', grid);
    await click(byLabel('Note options Checklist', notes));
    await click(keylessButton('Add divider below', byLabel('Note options', notes)));
    assert.match(notes.querySelector('[data-divider-after]')!.textContent!, /Checklist/);
    await click(byLabel('Note options Checklist', notes));
    await click(keylessButton('Select', byLabel('Note options', notes)));
    await click(byLabel('Select Tale of tape', notes));
    await click(keylessButton('Open', byLabel('Selection actions', notes)));
    assert.ok(byLabel('Note title', notes));
  });

  it('move watchlists e copia pastas com suas listas pelo seletor de destino', async () => {
    seedMarkets();
    const saved = parseWorkspace(localStorage.getItem(storageKey)!)!;
    const data = saved.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData!;
    data.folders.push({ id: 'testing-folder', name: 'Testing folder' });
    data.lists.push({ id: 'testing-list', name: 'Testing list', folderId: 'testing-folder', symbols: ['ORBX'] });
    localStorage.setItem(storageKey, JSON.stringify(saved));
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const sidebar = byLabel('Folders and watchlists');
    const transfer = async (name: string, operation: 'Copy' | 'Move', destination: string) => {
      await click(allByLabel('Options for ' + name, sidebar).at(-1)!);
      await click(keylessButton(operation + ' to', byLabel('Watchlist options', sidebar)));
      const dialog = byLabel(operation + ' ' + name, sidebar);
      await enterValue(byLabel('Destination folder', dialog), destination);
      await click(keylessButton(operation, dialog));
    };
    await transfer('Testing folder', 'Copy', 'folder:favorite-watchlists');
    await transfer('Testing list', 'Copy', 'folder:universe');
    await transfer('Testing list', 'Move', 'folder:my-watchlists');
    await transfer('Testing folder', 'Move', 'folder:my-watchlists');
    const result = parseWorkspace(localStorage.getItem(storageKey)!)!;
    const updated = result.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData!;
    const copy = updated.folders.find(folder => folder.name === 'Testing folder' && folder.id !== 'testing-folder')!;
    assert.equal(copy.parentId, 'favorite-watchlists');
    assert.deepEqual(updated.lists.find(item => item.folderId === copy.id)?.symbols, ['ORBX']);
    assert.deepEqual(updated.lists.find(item => item.name === 'Testing list' && item.folderId === 'universe')?.symbols, ['ORBX']);
    assert.equal(updated.lists.find(item => item.id === 'testing-list')?.folderId, 'my-watchlists');
    assert.equal(updated.folders.find(item => item.id === 'testing-folder')?.parentId, 'my-watchlists');
  });
  beforeEach(seedMarkets);

  it('abre o menu do ativo, e no fundo do dashboard o menu da engrenagem', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    const table = byLabel('Watchlist assets', grid);
    const context = (element: Element) => dispatch(element, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 150, clientY: 120 }));
    const assetMenu = async () => { await context(keylessButton('ORBX', table)); return byLabel('Actions for ORBX', grid); };
    const menu = await assetMenu();
    assert.ok([...menu.querySelectorAll('[role="menuitem"]')].every(item => item.querySelector('svg[aria-hidden="true"]')));
    assert.deepEqual([...menu.querySelectorAll('button')].map(button => button.textContent), ['Select', 'Add alert', 'Create note', 'Show news', 'Show fundamentals', 'Show seasonality', 'Compare assets', 'Add to', 'Move to', 'Copy', 'Delete']);
    assert.equal(document.querySelector('[aria-label="Dashboard actions"]'), null);
    assert.equal(allByLabel('Price comparison, indexed to 100', grid).length, 0);
    await click(keylessButton('Compare assets', menu));
    assert.equal(grid.querySelector('.action-menu[aria-label="Compare assets"]'), null);
    const nrtx = byLabel('Compare NRTX', table) as HTMLInputElement;
    assert.equal(nrtx.closest('tr')?.querySelector('th')?.textContent, 'NRTX');
    assert.equal(nrtx.checked, false);
    await click(nrtx);
    assert.equal(nrtx.checked, true);
    assert.equal(byLabel('Price comparison, indexed to 100', grid).querySelectorAll('polyline').length, 1);
    assert.deepEqual([...byLabel('Metrics comparison', grid).querySelectorAll('thead th')].map(cell => cell.textContent), ['Metric', 'ORBX', 'NRTX']);
    const back = byLabel('Back to watchlist', grid);
    assert.ok(back.querySelector('svg[data-direction="left"]'));
    await click(back);
    assert.equal(allByLabel('Compare NRTX', table).length, 0);
    assert.equal(byLabel('Price comparison, indexed to 100', grid).querySelectorAll('polyline').length, 1);
    await click(keylessButton('Compare assets', await assetMenu()));
    const restored = byLabel('Compare NRTX', table) as HTMLInputElement;
    assert.equal(restored.checked, true);
    await click(restored);
    assert.equal(restored.checked, false);
    await click(byLabel('Back to watchlist', grid));
    assert.equal(allByLabel('Price comparison, indexed to 100', grid).length, 0);
    assert.equal(allByLabel('Metrics comparison', grid).length, 0);
    await click(keylessButton('Show seasonality', await assetMenu()));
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
    await click(keylessButton('Create Alert', alert));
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
    /* O fundo do dashboard não é mais do navegador: ali o botão direito abre o menu da
       engrenagem do Add Apps, que é o menu da página inteira. */
    const background = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await dispatch(grid, background);
    assert.equal(background.defaultPrevented, true);
    assert.ok(document.querySelector('.action-menu[aria-label="Add Apps settings"]'));
    assert.equal(document.querySelector('[aria-label="Dashboard actions"]'), null);
  });

  it('desloca as colunas fora das linhas e deixa a rolagem vertical sobre os ativos', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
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
    await openMarketsDashboard();
    const metrics = byLabel('Metrics', byLabel('Panels for Markets'));
    await click(keylessButton('ORBX', byLabel('Watchlist assets')));
    const trigger = byLabel('Customize', metrics);
    assert.equal(trigger.textContent, '+');
    assert.equal(trigger.className, byLabel('Add column', byLabel('Panels for Markets')).className);
    await click(trigger);
    const customize = byLabel('Customize Metrics', metrics);
    const profiles = byLabel('Metrics templates', customize);
    assert.equal(customize.querySelector('.action-menu-scroll')?.firstElementChild, profiles);
    assert.doesNotMatch(customize.textContent!, /Text style/);
    await click(keylessButton('New template', byLabel('Favorite Metrics templates', customize)));
    await enterValue(byLabel('Profile name', profiles), 'Deep research');
    await click(keylessButton('Save', profiles));
    assert.equal(keylessButton('Deep research', profiles).getAttribute('aria-checked'), 'true');
    assert.equal(metrics.querySelector('.market-metrics, .market-quarterly'), null);
    await click(byLabel('Pin Deep research', profiles));
    assert.equal(byLabel('Unpin Deep research', profiles).getAttribute('aria-pressed'), 'true');
    assert.equal(profiles.querySelector('[role="menuitemradio"]')?.textContent, 'Deep research');
    assert.ok(keylessButton('Deep research', byLabel('Favorite Metrics templates', customize)));
    await click(byLabel('Proprietary Ratings', customize).querySelector('button')!);
    await click(byLabel('IBD Ratings', customize).querySelector('button')!);
    await click(keylessButton('Composite Rating', customize));
    assert.deepEqual([...metrics.querySelectorAll('.market-metrics dt')].map(item => item.textContent), ['Composite Rating']);
    await click(keylessButton('Results table', customize));
    await click(keylessButton('Annual', customize));
    assert.ok(byLabel('Annual results', metrics));
    await click(keylessButton('Quarter', customize));
    assert.equal(byLabel('Quarterly results', metrics).querySelectorAll('tbody tr').length, 9);
    assert.equal(byLabel('Annual results', metrics).querySelectorAll('tbody tr').length, 7);
    await click(byLabel('Metrics selection options', customize));
    await click(keylessButton('Add separator', metrics.querySelector('[role="menu"][aria-label="Metrics selection options"]')!));
    assert.equal(metrics.querySelectorAll('hr.metric-divider').length, 2);
    const line = byLabel('Metric separator', metrics) as HTMLElement;
    setBox(line, 100, 14);
    setBox(metrics.querySelector('.market-metrics')!, 300, 240);
    const resize = byLabel('Resize metric separator', line);
    setBox(metrics.querySelector('.market-metrics-scroll')!, 1000, 240);
    await pointer(resize, 'pointerdown', 98, 7);
    await pointer(resize, 'pointermove', 1200, 7);
    assert.equal(line.style.getPropertyValue('--metric-divider-length'), '1000px');
    await pointer(resize, 'pointercancel', 1200, 7);
    await pointer(resize, 'pointerdown', 98, 7);
    await pointer(resize, 'pointermove', 178, 7);
    assert.equal(line.style.getPropertyValue('--metric-divider-length'), '180px');
    await pointer(resize, 'pointerup', 178, 7);
    setBox(line, 180, 14);
    await dispatch(line, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Vertical', byLabel('Metric separator actions', metrics)));
    assert.equal(line.getAttribute('data-orientation'), 'vertical');
    assert.equal(line.style.getPropertyValue('--metric-divider-length'), '180px');
    setBox(line, 14, 180);
    await pointer(resize, 'pointerdown', 7, 178);
    await pointer(resize, 'pointermove', 7, 390);
    await pointer(resize, 'pointerup', 7, 390);
    assert.equal(line.style.getPropertyValue('--metric-divider-length'), '392px');
    await key(byLabel('Adjust metric separator thickness', line), 'ArrowRight');
    assert.equal(line.style.getPropertyValue('--metric-divider-thickness'), '2px');
    await click(trigger);
    assert.deepEqual([...metrics.querySelectorAll('.market-metrics dt')].map(item => item.textContent), ['Composite Rating']);
    const reopenedProfiles = byLabel('Metrics templates', metrics);
    await click(keylessButton('Default', reopenedProfiles));
    assert.ok(byLabel('Quarterly results', metrics));
    assert.match(metrics.querySelector('.market-metrics')!.textContent!, /Composite Rating/);
    await click(keylessButton('Deep research', reopenedProfiles));
    await cleanup();
    await render(<App />);
    const restored = byLabel('Metrics', byLabel('Panels for Markets'));
    assert.ok(byLabel('Annual results', restored));
    assert.ok(byLabel('Quarterly results', restored));
    assert.deepEqual([...restored.querySelectorAll('.market-metrics dt')].map(item => item.textContent), ['Composite Rating']);
    const restoredLine = byLabel('Metric separator', restored) as HTMLElement;
    assert.equal(restoredLine.style.getPropertyValue('--metric-divider-length'), '392px');
    assert.equal(restoredLine.style.getPropertyValue('--metric-divider-thickness'), '2px');

    setBox(restored.querySelector('.grid-panel-content')!, 400, 400);
    metricTestBox(byLabel('Quarterly results', restored), 10, 20, 200, 80);
    metricTestBox(byLabel('Annual results', restored), 10, 110, 200, 80);
    await dragSeparator(restoredLine.querySelector('.metric-separator-move')!, 75, 105);
    const gap = byLabel('Between results tables', restored);
    const betweenTables = byLabel('Metric separator', gap);
    assert.equal((betweenTables as HTMLElement).style.getPropertyValue('--metric-divider-thickness'), '2px');
    assert.ok(gap.previousElementSibling?.contains(byLabel('Quarterly results', restored)));
    assert.ok(gap.nextElementSibling?.contains(byLabel('Annual results', restored)));

    await dispatch(betweenTables, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Delete separator', byLabel('Metric separator actions', restored)));
    assert.equal(restored.querySelectorAll('hr.metric-divider').length, 1);
    await click(byLabel('Customize', restored));
    const restoredCustomize = byLabel('Customize Metrics', restored);
    await click(keylessButton('Results table', restoredCustomize));
    await click(keylessButton('Quarter', restoredCustomize));
    assert.equal(allByLabel('Quarterly results', restored).length, 0);
    assert.ok(byLabel('Annual results', restored));
    const restoredProfiles = byLabel('Metrics templates', restored);
    assert.equal(byLabel('Unpin Deep research', restoredProfiles).getAttribute('aria-pressed'), 'true');
    await click(byLabel('Options for Deep research', restoredProfiles));
    await click(keylessButton('Delete template', byLabel('Metrics template options', restoredProfiles)));
    await click(keylessButton('Delete', byLabel('Confirm deletion of Deep research', restoredProfiles)));
    assert.doesNotMatch(restoredProfiles.textContent!, /Deep research/);
    assert.ok(byLabel('Quarterly results', restored));
  });


  it('encaixa o separador vertical e salva sua posição e a altura dos resultados', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const metrics = () => byLabel('Metrics', byLabel('Panels for Markets'));
    await click(keylessButton('ORBX', byLabel('Watchlist assets')));
    await click(byLabel('Customize', metrics()));
    const customize = byLabel('Customize Metrics', metrics());
    await click(byLabel('Metrics selection options', customize));
    await click(keylessButton('Add separator', metrics().querySelector('[role="menu"][aria-label="Metrics selection options"]')!));

    const columns = setMetricColumnBoxes(metrics());
    await dragSeparator(byLabel('Metric separator', metrics()), 43, 124, 'horizontal');
    assert.ok(columns[0].children[1].querySelector('[aria-label="Metric separator"]'));
    await dragSeparator(byLabel('Metric separator', metrics()), 114, 110, 'vertical');
    const line = byLabel('Metric separator', metrics()) as HTMLElement;
    assert.equal(line.getAttribute('data-orientation'), 'vertical');
    const metricGrid = () => metrics().querySelector<HTMLElement>('.market-metrics')!;
    assert.equal(metricGrid().style.getPropertyValue('--metric-boundary-0'), '');
    setBox(line, 14, 65);
    setBox(metrics().querySelector('.market-metrics-scroll')!, 300, 240);
    await pointer(line, 'pointerdown', 5, 15);
    await pointer(line, 'pointermove', 28, 15);
    assert.match(metricGrid().style.getPropertyValue('--metric-boundary-0'), /23px/);
    await pointer(line, 'pointerup', 28, 15);

    const split = byLabel('Resize results and metrics', metrics());
    const results = split.previousElementSibling as HTMLElement;
    const viewport = metrics().querySelector('.grid-panel-content')!;
    setBox(viewport, 300, 420);
    setBox(results, 300, 160);
    await pointer(split, 'pointerdown', 5, 160);
    await pointer(split, 'pointermove', 5, 0);
    assert.equal(results.style.getPropertyValue('--metrics-result-height'), '0px');
    await pointer(split, 'pointerup', 5, 0);
    setBox(results, 300, 0);
    await key(split, 'ArrowDown');
    await view.unmount();

    await render(<App />);
    assert.match(metricGrid().style.getPropertyValue('--metric-boundary-0'), /23px/);
    const restored = byLabel('Resize results and metrics', metrics()).previousElementSibling as HTMLElement;
    assert.equal(restored.style.getPropertyValue('--metrics-result-height'), '8px');
  });

  it('reordena as tabelas de resultados e salva quando ficam lado a lado abaixo das métricas', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const metrics = () => byLabel('Metrics', byLabel('Panels for Markets'));
    await click(keylessButton('ORBX', byLabel('Watchlist assets')));
    await click(byLabel('Customize', metrics()));
    const customize = byLabel('Customize Metrics', metrics());
    await click(keylessButton('Results table', customize));
    await click(keylessButton('Annual', customize));
    await key(byLabel('Search metrics', customize), 'Escape');

    const quarter = 'Quarterly results';
    const annual = 'Annual results';
    const order = () => [...metrics().querySelectorAll('table.market-quarterly, [aria-label="Metrics columns"]')]
      .map(item => item.getAttribute('aria-label'));
    async function move(table: string, destination: string) {
      const transfer = dataTransfer();
      await dispatch(byLabel(table, metrics()).querySelector('thead')!, dragEvent('dragstart', transfer));
      const target = byLabel('Drop ' + destination, metrics());
      await dispatch(target, dragEvent('dragover', transfer));
      await dispatch(target, dragEvent('drop', transfer));
    }

    assert.deepEqual(order(), [quarter, annual, 'Metrics columns']);
    await move(quarter, 'below ' + annual);
    assert.deepEqual(order(), [annual, quarter, 'Metrics columns']);
    await move(quarter, 'below metrics');
    assert.deepEqual(order(), [annual, 'Metrics columns', quarter]);
    await move(annual, 'right ' + quarter);
    assert.deepEqual(order(), ['Metrics columns', quarter, annual]);
    assert.ok(byLabel(annual, metrics()).closest('.metric-result-row[data-side-by-side]')?.contains(byLabel(quarter, metrics())));
    await click(byLabel('Customize', metrics()));
    await click(byLabel('Metrics selection options', metrics()));
    await click(keylessButton('Add separator', metrics().querySelector('[role="menu"][aria-label="Metrics selection options"]')!));
    setBox(metrics().querySelector('.grid-panel-content')!, 400, 400);
    const pair = byLabel(quarter, metrics()).closest('.metric-result-row')!;
    metricTestBox(pair.firstElementChild!, 10, 200, 180, 95);
    metricTestBox(pair.lastElementChild!, 198, 200, 180, 95);
    await dragSeparator(byLabel('Metric separator', metrics()), 194, 240, 'vertical');
    const gap = byLabel('Between results tables', metrics());
    const divider = byLabel('Metric separator', gap);
    assert.equal(divider.getAttribute('data-orientation'), 'vertical');
    setBox(divider, 14, 65);
    setBox(gap.previousElementSibling!, 180, 95);
    setBox(gap.nextElementSibling!, 180, 95);
    await pointer(divider, 'pointerdown', 5, 20);
    await pointer(divider, 'pointermove', -250, 20);
    assert.equal(pair.style.getPropertyValue('--metric-results-offset'), '-180px');
    await pointer(divider, 'pointerup', -250, 20);

    await view.unmount();
    await render(<App />);
    assert.deepEqual(order(), ['Metrics columns', quarter, annual]);
    assert.equal(metrics().querySelectorAll('.metric-result-row[data-side-by-side] table').length, 2);
    assert.equal(metrics().querySelector<HTMLElement>('.metric-result-row[data-side-by-side]')?.style.getPropertyValue('--metric-results-offset'), '-180px');
    const restoredGap = byLabel('Between results tables', metrics());
    const restoredDivider = byLabel('Metric separator', restoredGap);
    setBox(restoredDivider, 14, 65);
    setBox(restoredGap.previousElementSibling!, 0, 95);
    setBox(restoredGap.nextElementSibling!, 280, 95);
    await pointer(restoredDivider, 'pointerdown', 5, 20);
    await pointer(restoredDivider, 'pointermove', 25, 20);
    assert.equal((restoredGap.parentElement as HTMLElement).style.getPropertyValue('--metric-results-offset'), '-120px');
    await pointer(restoredDivider, 'pointerup', 25, 20);
    setMetricColumnBoxes(metrics());
    await dragSeparator(restoredDivider.querySelector('.metric-separator-move')!, 114, 110, 'vertical');
    assert.equal(byLabel('Metric separator', metrics()).closest('.market-metrics') !== null, true);
    await move(annual, 'above metrics');
    assert.deepEqual(order(), [annual, 'Metrics columns', quarter]);
  });

  it('salva a visibilidade e as abas do widget de perfil da empresa em Metrics', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const metrics = () => byLabel('Metrics', byLabel('Panels for Markets'));
    await click(keylessButton('ORBX', byLabel('Watchlist assets')));
    async function openWidgets() {
      const panel = metrics();
      await click(byLabel('Customize', panel));
      await click(byLabel('Metrics selection options', panel));
      await click(keylessButton('Widgets', panel));
      return byLabel('Metrics widgets', panel);
    }

    assert.ok(byLabel('Company profile', metrics()));
    const widgets = await openWidgets();
    await click(keylessButton('History', widgets));
    await click(keylessButton('Partnerships', widgets));
    await click(keylessButton('Company profile', widgets));
    assert.equal(allByLabel('Company profile', metrics()).length, 0);

    await view.unmount();
    await render(<App />);
    assert.equal(allByLabel('Company profile', metrics()).length, 0);
    const restoredWidgets = await openWidgets();
    assert.equal(keylessButton('History', restoredWidgets).getAttribute('aria-checked'), 'false');
    assert.equal(keylessButton('No. of Funds', restoredWidgets).getAttribute('aria-checked'), 'true');
    await click(keylessButton('Company profile', restoredWidgets));
    await key(keylessButton('Company profile', restoredWidgets), 'Escape');
    await key(byLabel('Search metrics', metrics()), 'Escape');
    await click(byLabel('Company profile', metrics()));
    const tabs = byLabel('Profile sections', metrics());
    assert.deepEqual([...tabs.querySelectorAll('button')].map(tab => tab.textContent), ['No. of Funds']);
    assert.equal(keylessButton('No. of Funds', tabs).getAttribute('aria-pressed'), 'true');
  });

  it('salva métricas repetidas e permite arrastá-las até a oitava coluna', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const metrics = byLabel('Metrics', byLabel('Panels for Markets'));
    await click(keylessButton('ORBX', byLabel('Watchlist assets')));
    await click(byLabel('Customize', metrics));
    const customize = byLabel('Customize Metrics', metrics);
    await enterValue(byLabel('Search metrics', customize), 'EPS Rating');
    const eps = keylessButton('EPS Rating', customize);
    await click(eps);
    await click(eps);
    assert.equal(metrics.querySelectorAll('dt[title="EPS Rating"]').length, 3);
    await key(byLabel('Search metrics', customize), 'Escape');

    const columns = (panel: Element) => panel.querySelectorAll('.market-metrics dl');
    for (let side = 2; side < 8; side++) {
      const row = columns(metrics)[0].querySelector('dt[title]')!.parentElement!;
      const transfer = dataTransfer();
      await dispatch(row, dragEvent('dragstart', transfer, 0, 0));
      assert.equal(columns(metrics).length, side + 1);
      const target = columns(metrics)[side];
      await dispatch(target, dragEvent('dragover', transfer, 0, 0));
      await dispatch(target, dragEvent('drop', transfer, 0, 0));
      assert.ok(target.querySelector('dt'));
    }
    const row = columns(metrics)[0].querySelector('dt[title="EPS Rating"]')!.parentElement!;
    const transfer = dataTransfer();
    await dispatch(row, dragEvent('dragstart', transfer, 0, 0));
    assert.equal(columns(metrics).length, 8);
    await dispatch(row, dragEvent('dragend', transfer, 0, 0));
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Metrics', byLabel('Panels for Markets'));
    assert.equal(columns(restored).length, 8);
    assert.equal(restored.querySelectorAll('dt[title="EPS Rating"]').length, 3);
    const duplicate = restored.querySelector('dt[title="EPS Rating"]')!;
    await dispatch(duplicate, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Remove metric', byLabel('Metric actions', restored)));
    assert.equal(restored.querySelectorAll('dt[title="EPS Rating"]').length, 2);
  });

  it('salva templates independentes e abre os 20 maiores do setor com opção de ver todos', async () => {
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
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    await click(byLabel('Options for Universe', watchlistRow('Universe', grid)));
    await click(keylessButton('Lot of Charts', byLabel('Watchlist options', grid)));
    await enterValue(byLabel('Search watchlists, sectors and themes', grid), 'Industrials');
    await click(keylessButton('IndustrialsSector', byLabel('Results for search watchlists, sectors and themes', grid)));
    await click(keylessButton('Columns', grid.querySelector('.market-company-group')!));
    const table = byLabel('Watchlist assets', grid);
    assert.equal(table.querySelectorAll('tbody tr').length, 20);
    assert.equal(table.querySelector('tbody th')?.textContent, 'TEST50');
    await click(keylessButton('Top 20', grid));
    assert.ok(keylessButton('All', grid.querySelector('.market-company-group')!));
    assert.equal(table.querySelectorAll('tbody tr').length, 51);
    await click(keylessButton('Lot of Charts', grid.querySelector('.market-company-group')!));
    assert.ok(byLabel('Chart for TEST50', grid));
    await click(keylessButton('Columns', grid.querySelector('.market-company-group')!));
    await click(byLabel('Back to watchlist', grid));
    await click(byLabel('Options for Universe', watchlistRow('Universe', grid)));
    await click(keylessButton('Columns', byLabel('Watchlist options', grid)));
    const originTable = byLabel('Watchlist assets', grid);
    assert.equal(originTable.querySelectorAll('tbody tr').length, 2);
    await click(keylessButton('ORBX', originTable));
    const metrics = byLabel('Metrics', grid);
    await click(byLabel('Company profile', metrics));
    assert.match(byLabel('Company information', metrics).textContent!, /Test executive/);
    await click(keylessButton('No. of Funds', metrics));
    assert.equal(metrics.querySelectorAll('time').length, 5);
    assert.equal(metrics.querySelector('time')?.dateTime, '2025-01-06');
    await click(byLabel('Add column', grid));
    assert.equal(grid.querySelector('[aria-label="Template name"]'), null);
    await click(keylessButton('Add template', grid.querySelector('[role="menu"][aria-label="Add column"]')!));
    await enterValue(byLabel('Template name', grid), 'Layout A');
    await dispatch(byLabel('Template name', grid).closest('form')!, new window.Event('submit', { bubbles: true, cancelable: true }));
    await click(byLabel('Options for Layout A', grid));
    await click(keylessButton('Add to Favorites', byLabel('Watchlist template options', grid)));
    const shortcuts = byLabel('Favorite Watchlist templates', grid);
    assert.ok(keylessButton('Layout A', shortcuts));
    await click(keylessButton('Templates▾', grid));
    assert.ok(keylessButton('Layout A', shortcuts));
    await click(keylessButton('Templates▸', grid));
    await key(byLabel('Search columns', grid), 'Escape');
    await click(keylessButton('Sectors', grid));
    assert.equal(byLabel('Watchlist assets', grid).querySelector('th[data-column^="custom:Formula:"]'), null);
    await click(byLabel('Add column', grid));
    await click(keylessButton('Layout A', grid));
    assert.ok(byLabel('Watchlist assets', grid).querySelector('th[data-column^="custom:Formula:"]'));
    await click(byLabel('Add column', grid));
    await click(byLabel('Options for Layout A', grid));
    await click(keylessButton('Delete template', byLabel('Watchlist template options', grid)));
    await click(keylessButton('Delete', byLabel('Confirm deletion of Layout A', grid)));
    assert.equal(grid.querySelector('[aria-label="Options for Layout A"]'), null);
    assert.ok(byLabel('Watchlist assets', grid).querySelector('th[data-column^="custom:Formula:"]'));
    const savedSignal = byLabel('Watchlist assets', grid).querySelector('th[data-column^="custom:Formula:"]')!;
    await dispatch(savedSignal, new window.MouseEvent('contextmenu', { bubbles: true }));
    await click(keylessButton('Delete column', byLabel('Column options', grid)));
    await click(keylessButton('Universe', watchlistRow('Universe', grid)));
    assert.ok(byLabel('Watchlist assets', grid).querySelector('th[data-column^="custom:Formula:"]'));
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
    assert.ok(byLabel('NRTX chart', byLabel('Chart', grid)));
    assert.equal(savedPanels()?.length, 2);
    assert.ok(savedPanels()?.every(panel => !('symbolGroup' in panel) && !('panelSymbol' in panel)));
  });

  it('abre Markets com quatro caixas, lista apps e guarda pastas, ativos e notas', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    assert.deepEqual([...panelsIn(grid)].map(panel => panel.getAttribute('aria-label')), ['Metrics', 'Notes', 'Chart', 'Watchlist']);

    await click(keylessButton('ORBX', grid));
    assert.equal(byLabel('Metrics', grid).querySelector('footer'), null);
    assert.ok(byLabel('ORBX chart', byLabel('Chart', grid)));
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
    await click(folderOptions.parentElement!.querySelector('.market-note-folder-link')!);
    const noteList = byLabel('All notes', notesPanel);
    assert.equal(noteList.querySelectorAll('.market-note-row').length, 1);
    assert.ok(byLabel('Note options ORBX · Nota de abertura', noteList));
    await chooseNoteDate(notesPanel);
    const dateFilter = byLabel('Note date', notesPanel) as HTMLInputElement;
    const todayForNotes = dateFilter.value;
    assert.match(todayForNotes, /^\d{4}-\d{2}-\d{2}$/);
    await enterValue(dateFilter, '2000-01-01');
    assert.equal(noteList.querySelectorAll('.market-note-row:not(.market-note-folder-row)').length, 0);
    await enterValue(dateFilter, todayForNotes);
    assert.equal(noteList.querySelectorAll('.market-note-row:not(.market-note-folder-row)').length, 1);
    await enterValue(dateFilter, '');
    await click(keylessButton('All', notesPanel));
    await click(byLabel('Note flag ORBX · Nota de abertura', notesPanel));
    await click(byLabel('Red', byLabel('Note flag color', notesPanel)));
    await click(byLabel('Filter by flag color', notesPanel));
    await click(byLabel('Red', byLabel('Note color filter', notesPanel)));
    const row = noteList.querySelector('.market-note-row:not(.market-note-folder-row)')!;
    assert.equal(noteList.querySelectorAll('.market-note-row:not(.market-note-folder-row)').length, 1);
    assert.equal(row.lastElementChild?.getAttribute('aria-label'), 'Note options ORBX · Nota de abertura');
    await click(byLabel('Filter by flag color', notesPanel));
    const flagsMenu = byLabel('Note color filter', notesPanel);
    assert.doesNotMatch(flagsMenu.textContent!, /All colors/);
    await click(keylessButton('All notes', flagsMenu));
    assert.equal(byLabel('Filter by flag color', notesPanel).getAttribute('data-flag'), null);
    await click(byLabel('Folder options Pesquisa de notas', notesPanel));
    const folderMenu = byLabel('Folder options', notesPanel);
    await click(keylessButton('Rename folder', folderMenu));
    await enterValue(byLabel('Note folder name', notesPanel), 'Pesquisa');
    await click(keylessButton('Save', byLabel('Rename note folder', notesPanel)));
    await click(byLabel('Folder options Pesquisa', notesPanel));
    await click(keylessButton('Add to Favorites', byLabel('Folder options', notesPanel)));
    assert.ok(keylessButton('Pesquisa', byLabel('Favorites', notesPanel)));
    assert.ok(keylessButton('Pesquisa', noteList));
    await createNoteItem(notesPanel, 'New folder');
    await enterValue(byLabel('Note folder name', notesPanel), 'Arquivo');
    await click(keylessButton('Save', byLabel('New note folder', notesPanel)));
    await click(byLabel('Folder options Pesquisa', notesPanel));
    await click(keylessButton('Move to folder', byLabel('Folder options', notesPanel)));
    const parent = byLabel('Destination folder', notesPanel) as HTMLSelectElement;
    assert.deepEqual([...parent.options].map(item => item.text), ['No folder', 'Arquivo']);
    await enterValue(parent, parent.options[1].value);
    await click(keylessButton('Save', byLabel('Move note folder', notesPanel)));
    const movedFolder = byLabel('Folder options Pesquisa', notesPanel).closest<HTMLElement>('.market-note-folder-row')!;
    assert.equal(movedFolder.previousElementSibling?.querySelector('.market-note-folder-link')?.textContent, 'Arquivo');
    assert.equal(movedFolder.style.paddingInlineStart, '9px');
    const noteShortcuts = byLabel('Favorites', notesPanel);
    await click(keylessButton('Pesquisa', noteShortcuts));
    assert.deepEqual([...noteList.querySelectorAll('.market-note-link strong')].map(item => item.textContent), ['ORBX · Nota de abertura']);
    assert.equal(noteList.querySelector('.market-note-folder-row'), null);
    await click(keylessButton('All', noteShortcuts));
    assert.equal(noteList.querySelectorAll('.market-note-folder-row').length, 2);
    const fundamentals = byLabel('Metrics', grid);
    await click(byLabel('Company profile', fundamentals));
    assert.match(byLabel('Company information', fundamentals).textContent!, /Test executive/);
    await click(keylessButton('No. of Funds', fundamentals));
    assert.equal(fundamentals.querySelectorAll('time').length, 5);
    setBox(fundamentals, 220, 400);
    await click(byLabel('Customize', fundamentals));
    const customizeMenu = byLabel('Customize Metrics', fundamentals) as HTMLDivElement;
    assert.match(customizeMenu.style.maxHeight, /200px/);
    const searchMetrics = byLabel('Search metrics', customizeMenu);
    assert.equal(document.activeElement, searchMetrics);
    assert.ok(customizeMenu.firstElementChild?.contains(searchMetrics));
    assert.ok(customizeMenu.lastElementChild?.classList.contains('action-menu-scroll'));
    await enterValue(searchMetrics, ' eps rating ');
    const metric = keylessButton('EPS Rating', customizeMenu);
    assert.equal(metric.getAttribute('role'), 'menuitem');
    assert.equal(metric.hasAttribute('aria-checked'), false);
    await click(metric);
    assert.equal(fundamentals.querySelectorAll('dt[title="EPS Rating"]').length, 2);
    await key(searchMetrics, 'Escape');
    await click(byLabel('Customize', fundamentals));
    const groups = byLabel('Customize Metrics', fundamentals);
    const growth = byLabel('Earnings', groups).querySelector('button')!;
    assert.equal(growth.getAttribute('aria-expanded'), 'false');
    await click(growth);
    await key(byLabel('Search metrics', groups), 'Escape');
    await click(byLabel('Customize', fundamentals));
    assert.equal(byLabel('Earnings', fundamentals).querySelector('button')?.getAttribute('aria-expanded'), 'true');
    const defaults = byLabel('Customize Metrics', fundamentals).querySelector('[role="group"][aria-label="Default"]')!;
    assert.ok(keylessButton('EPS Rating', defaults));
    const results = byLabel('Customize Metrics', fundamentals).querySelector('[role="group"][aria-label="Results"]')!;
    assert.equal(results.querySelector('button')?.getAttribute('aria-expanded'), 'true');
    assert.equal([...results.querySelectorAll('button')].some(button => button.textContent === 'Annual'), false);
    await click(keylessButton('Results table', results));
    await click(keylessButton('Annual', results));
    assert.equal(byLabel('Annual results', fundamentals).querySelectorAll('tbody tr').length, 7);
    const quarterlyResults = byLabel('Quarterly results', fundamentals);
    const quarters = [...quarterlyResults.querySelectorAll('tbody tr')];
    assert.equal(quarters.length, 9);
    assert.deepEqual(quarters.filter(row => row.hasAttribute('data-estimated')), quarters.slice(-2));
    assert.deepEqual([...quarterlyResults.querySelectorAll('abbr[title="Estimate"]')].map(marker => marker.textContent), ['E', 'E']);
    assert.ok(quarterlyResults.querySelector('td[data-trend="up"]'));
    assert.ok(quarterlyResults.querySelector('td[data-trend="down"]'));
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
    // As sugestões vêm do catálogo de histórico: um ativo fictício não aparece.
    await enterValue(tickerInput, 'NRTX');
    assert.equal(allByLabel('Ticker suggestions', grid).length, 0);
    await enterValue(tickerInput, 'NVD');
    await click([...byLabel('Ticker suggestions', grid).querySelectorAll('button')]
      .find(button => button.querySelector('strong')?.textContent === 'NVDA')!);
    assert.equal(tickerInput.value, 'NVDA, ');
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
    const research = keylessButton('Pesquisa', byLabel('Folders and watchlists', grid)).closest('.market-tree-row')!;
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
    await enterValue(columnSearch, 'unknown-column');
    assert.match(columnMenu.textContent!, /No columns found/);
    for (const field of ['Sector', 'Industry', 'Sub-Industry']) {
      await enterValue(columnSearch, field);
      assert.ok(keylessButton(field, columnMenu));
    }
    await key(columnSearch, 'Escape');
    const table = byLabel('Watchlist assets', grid);
    const signal = table.querySelector('thead [data-column^="custom:Formula:"]')!;
    const ticker = table.querySelector('thead [data-column="Ticker"]')!;
    await moveWatchElement(signal.querySelector('.market-column-label')!, ticker, -10, -10);
    await key(byLabel('Resize column Signal', grid), 'ArrowRight');
    await moveWatchElement(keylessButton('NRTX', table).closest('tr')!, keylessButton('ORBX', table).closest('tr')!, -10, -10);

    await click(byLabel('Apps', document.querySelector('.topbar')!));
    for (const app of ['Metrics', 'Notes', 'Chart', 'Watchlist']) assert.ok(await catalogItem(app));
    await view.unmount();

    await render(<App />);
    const restored = byLabel('Panels for Markets');
    assert.ok(keylessButton('Novas ideias', restored));
    const restoredTable = byLabel('Watchlist assets', restored);
    assert.equal(restoredTable.querySelector('thead th')?.textContent, 'Signal');
    assert.equal(restoredTable.querySelector('tbody th')?.textContent, 'NRTX');
    assert.equal(restoredTable.querySelector('col')?.getAttribute('style'), 'width: 104px;');
    await click(byLabel('Options for Novas ideias', restored));
    const actions = byLabel('Watchlist options', restored);
    assert.ok([...actions.querySelectorAll('[role^="menuitem"]')].every(item => item.querySelector('svg')));
    const menuOrder = (menu: Element) => [...menu.querySelectorAll('button, hr')].map(item => item.matches('hr') ? '—' : item.textContent);
    assert.deepEqual(menuOrder(actions), ['Columns', 'Lot of Charts', 'Seasonality', '—', 'Screener', 'Add alert', '—', 'Edit', 'Select', 'Duplicate', '—', 'Move to', 'Copy to', 'Share', 'Delete watchlist']);
    await click(keylessButton('Edit', actions));
    const watchlistEditor = byLabel('Edit watchlist', restored);
    assert.equal(watchlistEditor.getAttribute('role'), 'dialog');
    assert.equal(byLabel('Options for Novas ideias', restored).getAttribute('aria-expanded'), 'true');
    await enterValue(byLabel('Name', watchlistEditor), 'Favoritas');
    await click(keylessButton('Save', watchlistEditor));
    const universeFolder = restored.querySelector('.market-tree-folder:has([aria-label="Options for Universe"])')!;
    assert.equal(universeFolder.querySelector('.folder-color-button, .market-tree-name svg'), null);
    const watchlistColor = byLabel('Color for Favoritas', watchlistRow('Favoritas', restored));
    assert.equal(watchlistColor.nextElementSibling?.textContent, 'Favoritas');
    await click(watchlistColor);
    await click(byLabel('Red', byLabel('Folder colors', restored)));
    assert.equal(watchlistColor.getAttribute('data-flag'), 'red');
    const savedWorkspace = parseWorkspace(localStorage.getItem(storageKey)!)!;
    const savedMarket = savedWorkspace.folders.find(folder => folder.name === 'Markets')?.dashboards[0].marketData;
    assert.equal(savedMarket?.lists.find(list => list.name === 'Favoritas')?.color, 'red');
    await click(byLabel('Options for Universe', universeFolder));
    const watchFolderMenu = byLabel('Watchlist options', restored);
    assert.deepEqual(menuOrder(watchFolderMenu), ['Screener', 'Add alert', '—', 'Edit', 'Select', 'Duplicate', '—', 'Move to', 'Copy to', 'Share', 'Delete folder']);
    await click(keylessButton('Add alert', watchFolderMenu));
    const folderAlert = restored.querySelector('[aria-label^="Add alert for "]')!;
    assert.ok(byLabel('Target price', folderAlert));
    await key(folderAlert, 'Escape');
    await click(byLabel('Options for Universe', universeFolder));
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
    const archiveRow = archiveOptions.closest('.market-note-folder-row')!;
    setBox(archiveRow, 220, 24);
    await moveWatchElement(restoredRow, archiveRow, 30, 12);
    await click(archiveRow.querySelector('.market-note-folder-link')!);
    assert.equal(byLabel('All notes', restoredNotes).querySelectorAll('.market-note-row').length, 1);
    await click(keylessButton('All', restoredNotes));
    await click(byLabel('Folder options Arquivo', restoredNotes));
    await click(keylessButton('Delete folder', byLabel('Folder options', restoredNotes)));
    await click(keylessButton('Delete', byLabel('Confirm note folder deletion', restoredNotes)));
    assert.equal(restoredNotes.querySelector('[aria-label="Folder options Arquivo"]'), null);
    assert.ok(byLabel('Folder options Pesquisa', restoredNotes));
    assert.ok(byLabel('Note options ORBX · Nota de abertura', restoredNotes));
    assert.equal(byLabel('Metrics', restored).querySelectorAll('dt[title="EPS Rating"]').length, 2);
  });

  it('ordena, edita e remove colunas e mantém as listas de bandeira em sincronia', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    const table = byLabel('Watchlist assets', grid);
    const day = table.querySelector(`thead [data-column="${testSignal}"]`)!;
    await dispatch(day, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    let menu = byLabel('Column options', grid);
    assert.deepEqual([...menu.querySelectorAll('button')].map(item => item.textContent), ['Edit column', 'Add separator on the left', 'Add separator on the right', 'Delete column']);
    assert.doesNotMatch(menu.textContent!, /Colored number|Colored background/);
    await click(keylessButton('Edit column', menu));
    const colorEditor = byLabel('Edit column', grid);
    assert.equal(colorEditor.parentElement?.getAttribute('role'), 'dialog');
    const colorToggle = (label: string) => [...colorEditor.querySelectorAll('label')]
      .find(item => item.textContent === label)!.querySelector('input')!;
    await click(colorToggle('Colored background'));
    await click(keylessButton('Add background rule', colorEditor));
    await enterValue(byLabel('Background threshold 1', colorEditor), '3.4');
    await enterValue(byLabel('Background color 1', colorEditor), '#315820');
    await click(colorToggle('Colored number'));
    await click(keylessButton('Add number rule', colorEditor));
    await enterValue(byLabel('Number condition 1', colorEditor), 'lt');
    await enterValue(byLabel('Number threshold 1', colorEditor), '3');
    await enterValue(byLabel('Number color 1', colorEditor), '#4a7be4');
    await click(colorToggle('Add true/false'));
    await enterValue(byLabel('True/false rule', colorEditor), 'manual');
    await click(keylessButton('Save', colorEditor));
    const mark = byLabel('Signal (2): true/false for ORBX', grid) as HTMLSelectElement;
    await enterValue(mark, 'true');
    await enterValue(byLabel('Signal (2): true/false for NRTX', grid), 'false');
    const customCells = [...table.querySelectorAll<HTMLElement>(`tbody td[data-column^="custom:Formula:"]:not([data-column="${testSignal}"])`)];
    assert.equal(customCells[0].style.getPropertyValue('--background-rule-color'), '#315820');
    assert.equal(customCells[0].querySelector('[data-colored-text]'), null);
    assert.equal(customCells[1].hasAttribute('data-colored-background'), false);
    assert.equal(customCells[1].querySelector<HTMLElement>('[data-colored-text]')?.style.color, 'rgb(74, 123, 228)');
    assert.equal(table.querySelectorAll(`tbody td[data-column="${testSignal}"][data-colored-background]`).length, 0);
    await dispatch(day, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Edit column', byLabel('Column options', grid)));
    const comparison = byLabel('Edit column', grid);
    await click([...comparison.querySelectorAll('label')].find(label => label.textContent === 'Colored background')!.querySelector('input')!);
    await click([...comparison.querySelectorAll('label')].find(label => label.textContent === 'Add true/false')!.querySelector('input')!);
    await enterValue(byLabel('Comparison value', comparison), '3');
    await click(keylessButton('Save', comparison));
    const compared = [...table.querySelectorAll<HTMLElement>('[data-colored-background]')].filter(cell => cell.querySelector('.market-boolean-mark'));
    assert.equal(compared.length, 2);
    assert.deepEqual(compared.map(cell => cell.querySelector('.market-boolean-mark')?.getAttribute('data-pass')), ['true', 'false']);
    const tickerHeader = table.querySelector('thead [data-column="Ticker"]')!;
    await click(keylessButton('Ticker', tickerHeader));
    const sortMenu = byLabel('Sort column', grid);
    assert.deepEqual([...sortMenu.querySelectorAll('button')].map(item => item.textContent), [
      'Ascending', 'Descending', 'Alphabetical',
    ]);
    assert.ok([...sortMenu.querySelectorAll('button')].every(button => button.querySelector('svg[aria-hidden="true"]')));
    await click(keylessButton('Alphabetical', sortMenu));
    assert.equal(tickerHeader.getAttribute('aria-sort'), 'ascending');
    assert.equal(tickerHeader.querySelector('.market-column-sort-mark'), null);
    await click(keylessButton('Signal', day));
    assert.equal(grid.querySelector('[aria-label="Sort column"]'), null);
    assert.equal(day.getAttribute('aria-sort'), 'ascending');
    await click(keylessButton('Signal', day));
    assert.equal(day.getAttribute('aria-sort'), 'descending');
    assert.ok(day.querySelector('.market-column-sort-mark[data-descending]'));
    await click(keylessButton('Signal', day));
    assert.equal(table.querySelector('tbody th')?.textContent, 'NRTX');
    assert.equal(day.hasAttribute('aria-sort'), false);
    assert.equal(tickerHeader.getAttribute('aria-sort'), 'ascending');
    const theme = table.querySelector('thead [data-column="' + testAlias + '"]')!;
    await dispatch(theme, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    menu = byLabel('Column options', grid);
    await click(keylessButton('Edit column', menu));
    await enterValue(byLabel('Column name', grid), 'Setor');
    await click(keylessButton('Save', byLabel('Edit column', grid)));
    assert.ok(keylessButton('Setor', table));
    assert.ok(keylessButton('Symbol alias', theme));
    await dispatch(theme, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Delete column', byLabel('Column options', grid)));
    assert.equal(table.querySelector('thead [data-column="' + testAlias + '"]'), null);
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
    assert.equal(restoredTable.querySelector('thead [data-column="Ticker"]')?.getAttribute('aria-sort'), 'ascending');
    assert.equal(restoredTable.querySelector('thead [data-column="' + testAlias + '"]'), null);
    assert.ok(byLabel('Flag ORBX, Blue', restored));
    assert.equal((byLabel('Signal (2): true/false for ORBX', restored) as HTMLSelectElement).value, 'true');
    assert.equal((byLabel('Signal (2): true/false for NRTX', restored) as HTMLSelectElement).value, 'false');
    assert.equal(restoredTable.querySelector<HTMLElement>('tbody td[data-colored-background]:has(.market-column-boolean)')?.style
      .getPropertyValue('--background-rule-color'), '#315820');
  });

  it('alterna a lateral por clique, muda o lado em Settings e exclui pastas ou listas sob confirmação', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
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
    const settings = byLabel('Watchlist settings', restored);
    await click(keylessButton('Move sidebar to the right', settings));
    assert.ok(restoredDivider.parentElement?.hasAttribute('data-tree-right'));
    assert.ok(keylessButton('Move sidebar to the left', settings));
    await key(settings, 'Escape');
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, true);
    await click(restoredDivider);
    assert.equal(restoredSide.hidden, false);
    await click(byLabel('Options for Universe', restored));
    assert.ok(keylessButton('Delete folder', byLabel('Watchlist options', restored)).hasAttribute('disabled'));
    await click(byLabel('Options for Universe', restored));
    assert.ok(keylessButton('Universe', restoredSide));
    assert.ok(keylessButton('Favorites', restoredSide));
    await click(byLabel('Options for Universe', watchlistRow('Universe', restored)));
    const universeMenu = byLabel('Watchlist options', restored);
    assert.ok(keylessButton('Delete watchlist', universeMenu).hasAttribute('disabled'));
    assert.doesNotMatch(universeMenu.textContent!, /Edit/);
    await click(byLabel('Options for Universe', watchlistRow('Universe', restored)));
    await click(byLabel('Create folder or watchlist', restored));
    await click(keylessButton('Create watchlist', restored));
    await enterValue(byLabel('Name', restored), 'Temporary list');
    await click(keylessButton('Save', byLabel('Configure Watchlist', restored)));
    await click(byLabel('Options for Temporary list', restored));
    await click(keylessButton('Delete watchlist', byLabel('Watchlist options', restored)));
    await click(keylessButton('Delete', byLabel('Confirm deletion of Temporary list', restored)));
    await click(byLabel('Create folder or watchlist', restored));
    await click(keylessButton('Create folder', restored));
    await enterValue(byLabel('Name', restored), 'Temporary folder');
    await click(keylessButton('Save', byLabel('Create folder', restored)));
    await click(byLabel('Options for Temporary folder', restored));
    await click(keylessButton('Delete folder', byLabel('Watchlist options', restored)));
    await click(keylessButton('Delete', byLabel('Confirm deletion of Temporary folder', restored)));
    assert.ok(byLabel('2 assets in Universe', restored));
    const saved = parseWorkspace(localStorage.getItem(storageKey)!)!;
    const prefs = saved.folders.find(item => item.name === 'Markets')!.dashboards[0].marketData!;
    assert.equal(prefs.treeOnRight, true);
    assert.deepEqual(prefs.folders.map((item: { name: string }) => item.name), ['Favorites', 'Universe', 'My watchlists']);
    assert.deepEqual(prefs.lists.map((list: { name: string; folderId: string | null }) => [list.name, list.folderId]),
      marketFixture().lists.map(list => [list.name, list.folderId]));
  });

  it('duplica listas e copia os filhos de uma pasta sem alterar os originais', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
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
    const saved: Workspace = parseWorkspace(localStorage.getItem(storageKey)!)!;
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
    await openMarketsDashboard();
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

  it('abre o mesmo menu do ativo pelos três pontos e alterna o modo da watchlist', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    await click(byLabel('Options for ORBX', grid));
    const actions = byLabel('Actions for ORBX', grid);
    assert.ok(keylessButton('Show seasonality', actions));
    await key(actions, 'Escape');
    const tree = byLabel('Folders and watchlists', grid);
    const universe = watchlistRow('Universe', tree);
    await dispatch(universe, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Lot of Charts', byLabel('Watchlist options', tree)));
    assert.ok(byLabel('Chart for ORBX', grid));
    await click(byLabel('Favorite Candle interval', grid));
    assert.equal(byLabel('Favorite Candle interval', grid).getAttribute('aria-pressed'), 'true');
    assert.ok(keylessButton('1 day', byLabel('Favorite chart periods', grid)));
    const source = JSON.parse(localStorage.getItem(storageKey)!) as Workspace;
    const company = source.folders.find(folder => folder.name === 'Markets')?.dashboards[0].marketData?.companies?.ORBX;
    assert.ok(company?.theme);
    const chartSearch = byLabel('Search watchlists, sectors and themes', grid);
    const add = byLabel('Add asset', grid);
    assert.equal(chartSearch.getAttribute('placeholder'), 'Search');
    assert.equal(chartSearch.nextElementSibling, add);
    assert.ok(add.nextElementSibling === byLabel('Chart controls', grid));
    assert.equal(allByLabel('Watchlist date', grid).length, 0);
    assert.equal(allByLabel('Previous asset', grid).length, 0);
    assert.equal(allByLabel('Next asset', grid).length, 0);
    await enterValue(chartSearch, 'ORBX');
    const results = () => byLabel('Results for search watchlists, sectors and themes', grid);
    assert.match(results().textContent ?? '', /No results/);
    await enterValue(chartSearch, company.theme);
    const groupResult = [...results().querySelectorAll('button')]
      .find(button => button.querySelector('strong')?.textContent === company.theme && button.querySelector('span')?.textContent === 'Theme');
    assert.ok(groupResult);
    await click(groupResult);
    assert.ok(byLabel('Chart for ORBX', grid));
    await click(byLabel('Back to watchlist', grid));
    assert.ok(byLabel('Chart for ORBX', grid));
    await enterValue(chartSearch, 'Sectors');
    await click(results().querySelector('button')!);
    const sectors = watchlistRow('Sectors', tree);
    assert.equal(sectors.querySelector('.market-tree-name')?.getAttribute('aria-pressed'), 'true');
    assert.ok(byLabel('Search watchlists, sectors and themes', grid));
    await click(keylessButton('Universe', universe));
    await click(byLabel('Options for Universe', universe));
    await click(keylessButton('Columns', byLabel('Watchlist options', tree)));
    assert.ok(byLabel('Watchlist assets', grid));
  });

  it('salva a planilha de uma nota geral e mantém seu formato ao reabrir', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const notes = byLabel('Notes', byLabel('Panels for Markets'));
    await createNoteItem(notes, 'New general');
    await enterValue(byLabel('Note title', notes), 'Trading journal');
    await click(byLabel('Spreadsheet format', notes));
    await enterValue(byLabel('A1', notes), 'Ticker');
    await enterValue(byLabel('B1', notes), 'Entry');
    const viewport = notes.querySelector<HTMLElement>('.note-sheet-scroll')!;
    Object.defineProperties(viewport, { clientWidth: { value: 1840 }, clientHeight: { value: 572 } });
    await dispatch(window, new window.Event('resize'));
    assert.equal(byLabel('Note spreadsheet', notes).querySelectorAll('tbody tr').length, 25);
    await enterValue(byLabel('AA25', notes), 'Expanded cell');
    await click(keylessButton('All', notes));
    await view.unmount();

    await render(<App />);
    const restored = byLabel('Notes', byLabel('Panels for Markets'));
    await click(keylessButton('Trading journal', restored));
    assert.equal((byLabel('A1', restored) as HTMLInputElement).value, 'Ticker');
    assert.equal((byLabel('B1', restored) as HTMLInputElement).value, 'Entry');
    assert.equal((byLabel('AA25', restored) as HTMLInputElement).value, 'Expanded cell');
    assert.equal(restored.querySelector('[aria-label="Spreadsheet format"]'), null);
  });

  it('cria notas gerais independentes, guarda data e formatação e abre All no ano atual', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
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
    const right = byLabel('Right note column', notes) as HTMLDivElement;
    right.focus();
    right.textContent = 'Right side';
    await dispatch(right, new window.Event('input', { bubbles: true }));
    assert.match(first.textContent!, /Revisar/);
    assert.doesNotMatch(first.textContent!, /Right side/);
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
    assert.equal(saved.parentElement?.getAttribute('data-two-columns'), 'true');
    assert.equal(byLabel('Right note column', restored).textContent, 'Right side');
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

  it('intercala pastas e notas por criação, salva a ordem manual e mantém itens fixados no topo', async () => {
    const view = await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const notes = byLabel('Notes', byLabel('Panels for Markets'));
    await createNoteItem(notes, 'New folder');
    await enterValue(byLabel('Note folder name', notes), 'Research');
    await click(keylessButton('Save', byLabel('New note folder', notes)));
    await createNoteItem(notes, 'New general');
    await enterValue(byLabel('Note title', notes), 'Market recap');
    await click(keylessButton('All', notes));

    function order(scope: Element) {
      return [...byLabel('All notes', scope).querySelectorAll('.market-note-link')].map(link => link.querySelector('strong, span:last-child')?.textContent);
    }

    assert.deepEqual(order(notes), ['Tale of tape', 'Checklist', 'Research', 'Market recap']);
    const colorPicker = byLabel('Color for Research', notes);
    await click(colorPicker);
    await click(byLabel('Red', byLabel('Folder colors', notes)));
    assert.equal(colorPicker.getAttribute('data-flag'), 'red');
    assert.equal(colorPicker.nextElementSibling?.hasAttribute('data-flag'), false);
    await click(colorPicker);
    const folderPalette = byLabel('Folder colors', notes);
    await click(keylessButton('Apply color to title', folderPalette));
    assert.equal(colorPicker.parentElement?.querySelector('.market-note-folder-link')?.getAttribute('data-flag'), 'red');
    await key(folderPalette, 'Escape');
    const folderPin = byLabel('Pin folder Research', notes);
    const folder = folderPin.closest('.market-note-row')!;
    const checklist = byLabel('Note options Checklist', notes).closest('.market-note-row')!;
    const recap = byLabel('Note options Market recap', notes).closest('.market-note-row')!;
    setBox(checklist, 220, 32);
    setBox(folder, 220, 24);
    await moveWatchElement(folder, checklist, 30, 2);
    assert.equal(order(notes)[1], 'Research');
    await moveWatchElement(recap, folder, 30, 2);
    assert.deepEqual(order(notes).slice(1, 3), ['Market recap', 'Research']);
    await click(folderPin);
    await click(byLabel('Pin note Market recap', notes));
    assert.deepEqual(order(notes).slice(0, 2), ['Research', 'Market recap']);

    await view.unmount();
    await render(<App />);
    const restored = byLabel('Notes', byLabel('Panels for Markets'));
    assert.equal(byLabel('Pin folder Research', restored).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(order(restored).slice(0, 2), ['Research', 'Market recap']);
    await click(byLabel('Pin folder Research', restored));
    await click(byLabel('Pin folder Research', restored));
    assert.deepEqual(order(restored).slice(0, 2), ['Market recap', 'Research']);
    await click(byLabel('Pin note Market recap', restored));
    await click(byLabel('Pin folder Research', restored));
    assert.deepEqual(order(restored).slice(1, 3), ['Market recap', 'Research']);
  });

  it('mantém a sequência dos pins de notas e pastas separada da ordem manual', async () => {
    const state = initialWorkspace();
    const markets = state.folders.find(folder => folder.name === 'Markets')!;
    const dashboard = markets.dashboards[0];
    const data = marketFixture();
    dashboard.marketData = { ...data, noteBook: {
      entries: { ...data.noteBook.entries, checklist: { ...data.noteBook.entries.checklist, pinned: true } },
      folders: [{ id: 'research', name: 'Research', pinned: true }, { id: 'archive', name: 'Archive' }],
      order: ['note:checklist', 'folder:research', 'folder:archive', 'note:tale-of-tape'],
    } };
    state.activeFolderId = markets.id;
    state.activeDashboardId = dashboard.id;
    localStorage.setItem(storageKey, JSON.stringify(state));
    const view = await render(<App />);
    const notes = byLabel('Notes', byLabel('Panels for Markets'));
    const order = (panel: Element) => [...byLabel('All notes', panel).querySelectorAll('.market-note-link')].map(link =>
      link.querySelector('strong, span:last-child')?.textContent);

    const checklist = byLabel('Pin note Checklist', notes).closest('.market-note-row')!;
    const research = byLabel('Pin folder Research', notes).closest('.market-note-row')!;
    setBox(checklist, 220, 32);
    await moveWatchElement(research, checklist, 30, 2);
    assert.deepEqual(order(notes), ['Checklist', 'Research', 'Archive', 'Tale of tape']);
    await click(byLabel('Pin note Tale of tape', notes));
    await click(byLabel('Pin folder Archive', notes));
    assert.deepEqual(order(notes), ['Checklist', 'Research', 'Tale of tape', 'Archive']);
    await click(byLabel('Pin note Checklist', notes));
    await click(byLabel('Pin note Checklist', notes));

    await view.unmount();
    await render(<App />);
    assert.deepEqual(order(byLabel('Notes', byLabel('Panels for Markets'))), ['Research', 'Tale of tape', 'Archive', 'Checklist']);
  });

  it('ordena pastas, watchlists e ativos por ordem de fixação', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    const tree = byLabel('Folders and watchlists', grid);
    const names = (selector: string) => [...tree.querySelectorAll(selector)].map(row => row.querySelector('.market-tree-name')!.lastChild?.textContent);
    await click(byLabel('Pin Sectors in folder', tree));
    await click(byLabel('Pin Universe in folder', tree));
    assert.deepEqual(names('.market-list-row').slice(0, 2), ['Sectors', 'Universe']);
    await click(byLabel('Pin My watchlists', tree));
    await click(byLabel('Pin Universe', tree));
    assert.deepEqual(names('.market-tree-folder').slice(0, 2), ['My watchlists', 'Universe']);
    const table = byLabel('Watchlist assets', grid);
    const tickers = () => [...table.querySelectorAll('tbody th')].map(cell => cell.textContent);
    await click(byLabel('Pin NRTX', table));
    await click(byLabel('Pin ORBX', table));
    assert.deepEqual(tickers(), ['NRTX', 'ORBX']);
    await click(byLabel('Pin NRTX', table));
    await click(byLabel('Pin NRTX', table));
    assert.deepEqual(tickers(), ['ORBX', 'NRTX']);
  });

  it('grava várias notas do mesmo ativo, fixa notas e preserva a escolha de tamanho', async () => {
    await render(<App />);
    await click(byLabel('Open pages and dashboards'));
    await openMarketsDashboard();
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
    await openMarketsDashboard();
    const grid = byLabel('Panels for Markets');
    await click(byLabel('Options for Indices', grid));
    await click(keylessButton('Screener', byLabel('Watchlist options', grid)));
    await pointer(byLabel('Metrics', grid), 'pointerdown', 30, 30);
    assert.equal(grid.querySelector('[aria-label="Configure Screener"]'), null);
    await click(byLabel('Options for Indices', grid));
    await click(keylessButton('Screener', byLabel('Watchlist options', grid)));
    const reopened = byLabel('Configure Screener', grid);
    await enterValue(byLabel('Screener universe', reopened), 'list:favorites');
    const choose = byLabel('Select metric or indicator', reopened);
    await click(choose);
    const categories = byLabel('Screener categories', reopened);
    const indicators = byLabel('Metrics and indicators', reopened);
    assert.ok(keylessButton('Price', indicators));
    await click(keylessButton('Indicators', categories));
    assert.ok(![...indicators.querySelectorAll('button')].some(item => item.textContent === 'Price'));
    assert.ok(keylessButton('Simple Moving Average', indicators));
    await click(keylessButton('Metrics', categories));
    await click(keylessButton('Price', indicators));
    await enterValue(byLabel('Compare rule 1 with', reopened), 'metric:MA200');
    await click(choose);
    await enterValue(byLabel('Search metrics and indicators', reopened), 'ADR');
    await click(keylessButton('Average Daily Range (ADR)', byLabel('Metrics and indicators', reopened)));
    await enterValue(byLabel('Value for rule 2', reopened), '5');
    await click(keylessButton('Apply', reopened));
    const table = byLabel('Watchlist assets', grid);
    assert.deepEqual([...table.querySelectorAll('tbody th')].map(row => row.textContent), ['ORBX']);
    await click(byLabel('Options for Indices', grid));
    await click(keylessButton('Screener', byLabel('Watchlist options', grid)));
    const savedScreen = byLabel('Configure Screener', grid);
    assert.equal((byLabel('Compare rule 1 with', savedScreen) as HTMLSelectElement).value, 'metric:MA200');
    assert.equal((byLabel('Value for rule 2', savedScreen) as HTMLInputElement).value, '5');
    await click(keylessButton('Cancel', savedScreen));
    const tickerColumn = table.querySelector('thead [data-column="Ticker"]')!;
    await dispatch(tickerColumn, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await click(keylessButton('Edit column', byLabel('Column options', grid)));
    const editor = byLabel('Edit column', grid);
    await enterValue(byLabel('Formula method', editor), 'code');
    await enterValue(byLabel('Column formula', editor), 'return PRICE - MA200;');
    await click([...editor.querySelectorAll('label')].find(label => label.textContent === 'Add true/false')!.querySelector('input')!);
    await enterValue(byLabel('True/false rule', editor), 'formula');
    await enterValue(byLabel('True/false condition', editor), 'ADR > 5');
    await click(keylessButton('Save', editor));
    assert.equal(table.querySelector('tbody [data-column="Ticker"]')?.textContent, 'ORBX');
    assert.ok(keylessButton('Ticker (2)', table));
    assert.equal(table.querySelector(`tbody [data-column^="custom:Formula:"]:not([data-column="${testSignal}"]) .market-stock-value`)?.textContent, '15,00');
    assert.equal(table.querySelector(`tbody [data-column^="custom:Formula:"]:not([data-column="${testSignal}"]) [data-pass="true"]`)?.textContent, '✓');

    const firstCopy = keylessButton('Ticker (2)', table).closest('th')!;
    async function editCopy() {
      await dispatch(firstCopy, new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await click(keylessButton('Edit column', byLabel('Column options', grid)));
      return byLabel('Edit column', grid);
    }
    await click(keylessButton('Save', await editCopy()));
    assert.equal(table.querySelectorAll(`thead [data-column^="custom:Formula:"]:not([data-column="${testSignal}"])`).length, 1);
    const calculation = await editCopy();
    await enterValue(byLabel('Column name', calculation), 'Double distance');
    await enterValue(byLabel('Formula method', calculation), 'calculation');
    await enterValue(byLabel('Column formula', calculation), '(PRICE - MA200) * 2');
    await click(keylessButton('Save', calculation));
    const values = [...table.querySelectorAll(`tbody [data-column^="custom:Formula:"]:not([data-column="${testSignal}"]) .market-stock-value`)].map(cell => cell.textContent);
    assert.deepEqual(values, ['15,00', '30,00']);

    const target = { kind: 'list', id: 'universe-indices' } as const;
    const data = { ...marketFixture(), customWatchMetrics: { DISTANCIA: 'PRICE - MA200' },
      lists: marketFixture().lists.map(list => list.id === target.id ? { ...list,
        screen: { source: { kind: 'list' as const, id: 'favorites' }, condition: 'DISTANCIA > 0 && ADR > 5' } } : list) };
    assert.deepEqual(watchSymbolsFor(data, target), ['ORBX']);
    assert.deepEqual(watchSymbolsFor({ ...data, watchMetrics: {
      ORBX: { PRICE: 90, MA200: 100, ADR: 6 }, NRTX: { PRICE: 110, MA200: 100, ADR: 6 },
    } }, target), ['NRTX']);
  });

  it('adiciona ativos com o Screener ligado ao universo da própria watchlist', async () => {
    const state = initialWorkspace();
    const markets = state.folders.find(folder => folder.name === 'Markets')!;
    const dashboard = markets.dashboards[0];
    const data = marketFixture();
    const condition = 'PRICE > MA200';
    dashboard.marketData = { ...data, listId: 'favorites', lists: data.lists.map(list => list.id === 'favorites' ?
      { ...list, name: 'FTMO', symbols: ['NRTX'], screen: { condition } } : list) };
    state.activeFolderId = markets.id;
    state.activeDashboardId = dashboard.id;
    localStorage.setItem(storageKey, JSON.stringify(state));
    await render(<App />);
    const grid = byLabel('Panels for Markets');
    await click(byLabel('Add asset', grid));
    const dialog = byLabel('Add assets', grid);
    await enterValue(byLabel('Tickers', dialog), 'ORBX, VELX');
    await click(keylessButton('Add', dialog));
    const table = byLabel('Watchlist assets', grid);
    assert.deepEqual([...table.querySelectorAll('tbody th')].map(row => row.textContent), ['ORBX']);
    const saved: Workspace = parseWorkspace(localStorage.getItem(storageKey)!)!;
    const list = saved.folders.find(folder => folder.id === markets.id)!.dashboards[0].marketData!.lists.find(item => item.id === 'favorites')!;
    assert.deepEqual(list.symbols, ['NRTX', 'ORBX', 'VELX']);
    assert.equal(list.screen?.condition, condition);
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
    assert.equal(table.querySelector(`tbody [data-column="${testSignal}"]`)?.textContent, '—');
    assert.equal(add.disabled, true);
    await enterValue(date, noHistory);
    assert.match(grid.textContent!, /No history saved for this date/);
    await enterValue(date, past);
    await view.unmount();
    await render(<App />);
    const restored = byLabel('Panels for Markets');
    const restoredDate = byLabel('Watchlist date', restored) as HTMLInputElement;
    assert.equal(restoredDate.value, past);
    const tree = byLabel('Folders and watchlists', restored);
    const universe = watchlistRow('Universe', tree);
    await click(byLabel('Options for Universe', universe));
    await click(keylessButton('Lot of Charts', byLabel('Watchlist options', tree)));
    assert.ok(byLabel('Chart for ORBX', restored));
    assert.equal(allByLabel('Chart for VELX', restored).length, 0);
    assert.equal((byLabel('Add asset', restored) as HTMLButtonElement).disabled, false);
    await click(byLabel('Options for Universe', universe));
    await click(keylessButton('Columns', byLabel('Watchlist options', tree)));
    const columnsDate = byLabel('Watchlist date', restored) as HTMLInputElement;
    assert.equal(columnsDate.value, past);
    await enterValue(columnsDate, columnsDate.max);
    assert.equal(byLabel('2 assets in Universe', restored).textContent, '2');
    const saved: Workspace = parseWorkspace(localStorage.getItem(storageKey)!)!;
    assert.deepEqual(saved.folders.find(folder => folder.name === 'Markets')!.dashboards[0].marketData?.lists[0].history?.[columnsDate.max], ['ORBX', 'NRTX']);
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


function metricTestBox(element: Element, x: number, y: number, width: number, height: number) {
  element.getBoundingClientRect = () => ({
    x, y, width, height, left: x, right: x + width, top: y, bottom: y + height, toJSON() {},
  });
}

function setMetricColumnBoxes(panel: Element) {
  setBox(panel.querySelector('.grid-panel-content')!, 400, 400);
  metricTestBox(panel.querySelector('.market-metrics-scroll')!, 10, 100, 208, 90);
  const columns = [...panel.querySelectorAll('.market-metrics > dl')];
  for (const [index, column] of columns.entries()) {
    const x = 10 + index * 108;
    metricTestBox(column, x, 100, 100, 90);
    for (const [row, item] of [...column.querySelectorAll('[data-metric-item]')].entries()) {
      if (!item.querySelector('.metric-separator')) metricTestBox(item, x, 100 + row * 16, 100, 16);
    }
  }
  return columns;
}

async function dragSeparator(line: Element, x: number, y: number, orientation?: 'vertical' | 'horizontal') {
  await pointer(line, 'pointerdown', 5, 0);
  await pointer(line, 'pointermove', x, y);
  if (orientation) assert.equal(document.querySelector('.metric-placement-preview')?.getAttribute('data-orientation'), orientation);
  await pointer(line, 'pointerup', x, y);
  assert.equal(document.querySelector('.metric-placement-preview'), null);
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
