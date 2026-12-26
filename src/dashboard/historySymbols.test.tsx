// Tickers of the history catalog in a saved dashboard, in history-pilot mode. One spelling per asset in the Eagle: BRK.A
// and BTCUSD are typed, searched, shown and saved as such, and only Alpaca hears BTC/USD. The chart search ranks the exact
// ticker or alias before its limit of 30 results.
import '../../test/historyPilotEnv.mjs';
import { allByLabel, byLabel, click, cleanup, dispatch, key, render, setBox } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { App } from '../App.tsx';
import { initialWorkspace } from '../workspace.ts';
import type { DashboardPanel, Workspace } from '../workspace.ts';
import { DEFAULT_MARKET } from './marketData.ts';
import { chartService, settle } from '../../test/chartFlow.mjs';
import { configureHistoryCache, historySearch } from '../chart/historyPilot.ts';
import { configureLiveSessions } from '../chart/liveSession.ts';
import { financialResultsFromInputs } from '../metrics/reportedResults.ts';

const storageKey = 'eagle.workspace.v1';
const dashboardId = 'history-symbols';
let service: ReturnType<typeof chartService>;
const realClientWidth = Object.getOwnPropertyDescriptor(window.Element.prototype, 'clientWidth')!.get!;

beforeEach(() => {
  localStorage.clear();
  service = chartService();
  mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) =>
    input === '/api/asset-names' ? Promise.resolve(Response.json({
      NVDA: 'NVIDIA Corporation', 'BF-B': 'Brown-Forman Corporation Class B',
    })) : service.fetch(input, init));
  // jsdom reports 0 for clientWidth: a toolbar wide enough to show the search pin.
  mock.getter(window.Element.prototype, 'clientWidth', function (this: Element) {
    return this.classList?.contains('chart-shortcuts') ? 400 : realClientWidth.call(this);
  });
});
afterEach(async () => {
  await cleanup();
  mock.restoreAll();
  configureLiveSessions({ reset: true });
  configureHistoryCache({ reset: true });
  service.close();
});

/** A dashboard with a chart and a watchlist of the same link color, the favorites holding AAPL only. */
function seed(extraPanels: DashboardPanel[] = []) {
  const initial = initialWorkspace();
  const marketData = { ...DEFAULT_MARKET, symbol: 'AAPL',
    lists: DEFAULT_MARKET.lists.map(list => list.id === 'favorites' ? { ...list, symbols: ['AAPL'] } : list) };
  const dashboard = { id: dashboardId, name: 'History Symbols', bookmarked: false, marketData, panels: [
    { id: 'chart', kind: 'chart', x: 0, y: 0, w: 8, h: 8 }, { id: 'list', kind: 'watchlist', x: 8, y: 0, w: 6, h: 8 },
    ...extraPanels,
  ] };
  const state = { ...initial, looseDashboards: [...initial.looseDashboards, dashboard], activeDashboardId: dashboardId } as Workspace;
  localStorage.setItem(storageKey, JSON.stringify(state));
}
const saved = () => (JSON.parse(localStorage.getItem(storageKey)!) as Workspace).looseDashboards.find(item => item.id === dashboardId)!.marketData!;

async function open() {
  await render(<App />);
  setBox(byLabel('Panels for History Symbols'), 1080, 1012);
  await settle(service);
  return byLabel('Chart', byLabel('Panels for History Symbols'));
}
const shown = (chart: Element) => chart.querySelector('.chart-panel-canvas')!.getAttribute('aria-label');
const legend = (chart: Element) => [...chart.querySelectorAll('.chart-overlay span')].map(item => item.textContent);
async function search(chart: Element, text: string) {
  if (!chart.querySelector('input[aria-label="Symbol"]')) await click(byLabel('Search symbol', chart));
  const input = byLabel('Symbol', chart) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
  await dispatch(input, new window.Event('input', { bubbles: true }));
  return [...byLabel('Symbol results', chart).querySelectorAll('button strong')].map(item => item.textContent);
}
async function enter(chart: Element) {
  await key(byLabel('Symbol', chart), 'Enter');
  await settle(service);
}

const asked = (symbol: string) => service.requests.some(params => params.get('symbol') === symbol);
/** Types tickers in the watchlist's + box and adds them. */
async function add(text: string) {
  const list = byLabel('Watchlist');
  await click(byLabel('Add asset', list));
  const input = byLabel('Tickers') as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
  await dispatch(input, new window.Event('input', { bubbles: true }));
  await click([...input.form!.querySelectorAll('button')].find(item => item.textContent === 'Add')!);
  await settle(service);
}

describe('history symbols in a saved dashboard', () => {
  it('converts annual revenue once, preserving growth, zero and missing values', () => {
    const annual = [
      { date: '2025-12-31', fiscalYear: 2025, revenue: 114_477_000_000 },
      { date: '2024-12-31', fiscalYear: 2024, revenue: 100_000_000_000 },
      { date: '2023-12-31', fiscalYear: 2023, revenue: 0 },
      { date: '2022-12-31', fiscalYear: 2022, eps: 1 },
    ];
    const rows = financialResultsFromInputs({ annual }, '2026-03-01').annual;
    assert.deepEqual(rows.map(row => row.sales), [114.477, 100, 0, undefined]);
    assert.equal(rows[0].salesChange, 14.477);
    assert.equal(rows[1].salesChange, undefined);
    assert.equal(annual[0].revenue, 114_477_000_000);
  });

  it('fills a calculator quote and reported results from the configured feeds without persisting the feeds', async () => {
    mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
      if (input === '/api/asset-names') return Promise.resolve(Response.json({ AAPL: 'Apple Inc.' }));
      if (input === '/api/metric-inputs?symbol=AAPL') return Promise.resolve(Response.json({
        profile: { ceo: 'Example CEO', description: 'Company profile', website: 'https://example.com' },
        ownership: [{ date: '2025-12-31', published: '2026-02-01', fundCount: 123 }],
        quarter: [
          { date: '2026-09-30', published: '2026-10-30', fiscalYear: 2026, quarter: 4, eps: 2.15, revenue: 95_000_000_000 },
          { date: '2025-09-30', published: '2025-10-30', fiscalYear: 2025, quarter: 4, eps: 2, revenue: 80_000_000_000 },
        ],
        annual: [
          { date: '2025-09-30', published: '2025-10-30', fiscalYear: 2025, eps: 8, revenue: 320_000_000_000,
            operatingCashFlow: 80_000_000_000, totalDebt: 35_000_000_000, researchAndDevelopment: 15_000_000_000 },
          { date: '2024-09-30', published: '2024-10-30', fiscalYear: 2024, eps: 6.4, revenue: 240_000_000_000 },
        ],
        earnings: [{ date: '2026-10-30', published: '2026-10-30', fiscalYear: 2026, quarter: 4, eps: 2.15, epsEstimate: 2 }],
      }));
      return service.fetch(input, init);
    });
    seed([
      { id: 'position', kind: 'position-size-calculator', x: 14, y: 0, w: 12, h: 8 },
      { id: 'metrics', kind: 'fundamentals', x: 0, y: 8, w: 8, h: 12 },
      { id: 'breadth', kind: 'market-breadth', x: 8, y: 8, w: 12, h: 12 },
    ]);
    await open();
    const calculator = byLabel('Position Size Calculator');
    const getQuote = [...calculator.querySelectorAll('button')].find(button => button.textContent === 'Get Quote')!;
    await click(getQuote);
    assert.ok(Number((byLabel('Entry point in dollars', calculator) as HTMLInputElement).value) > 0);
    const results = byLabel('Quarterly results');
    assert.match(results.textContent!, /Q4 2026/);
    assert.match(results.textContent!, /2\.15/);
    assert.deepEqual([...results.querySelectorAll('tbody tr:first-child td')].map(cell => cell.textContent),
      ['Q4 2026', '2.15', '+7.5%', '95.00', '+18.8%']);
    const metrics = byLabel('Metrics');
    await click(byLabel('Company profile', metrics));
    assert.match(byLabel('Company information', metrics).textContent!, /Example CEO/);
    await click([...metrics.querySelectorAll('button')].find(button => button.textContent === 'No. of Funds')!);
    assert.match(byLabel('Company information', metrics).textContent!, /123/);
    const fields = new Map([...metrics.querySelectorAll('dt')].map(item => [item.textContent, item.nextElementSibling?.textContent]));
    assert.equal(fields.get('EPS Growth Rate'), '+25%');
    assert.equal(fields.get('Sales Growth Rate'), '+33.3%');
    assert.equal(fields.get('Earnings Surprise'), '+7.5%');
    assert.equal(fields.get('Cash Flow'), '80.00 B');
    assert.equal(fields.get('Debt'), '35.00 B');
    assert.equal(fields.get('R&D'), '15.00 B');
    assert.equal(fields.get('Composite Rating'), '-');
    const breadthCounts = byLabel('Advance vs Decline', byLabel('Market Breadth')).querySelectorAll('.market-breadth-counts span');
    assert.deepEqual([...breadthCounts].map(item => item.textContent), ['— Advance', '— Decline']);
    assert.equal(saved().priceBars, undefined);
    assert.equal(saved().financialResults, undefined);
  });

  it('finds an asset by name in the watchlist when the asset names endpoint is unavailable', async () => {
    mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) =>
      input === '/api/asset-names' ? Promise.resolve(new Response(null, { status: 503 })) : service.fetch(input, init));
    seed();
    await open();
    await click(byLabel('Add asset', byLabel('Watchlist')));
    const input = byLabel('Tickers') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Apple Inc');
    await dispatch(input, new window.Event('input', { bubbles: true }));
    const suggestion = byLabel('Ticker suggestions').querySelector('button')!;
    assert.equal(suggestion.querySelector('strong')?.textContent, 'AAPL');
    assert.match(suggestion.querySelector('span')?.textContent ?? '', /Apple Inc/);
  });

  it('finds an asset by company name in the chart and adds the same asset from the watchlist', async () => {
    seed();
    const chart = await open();
    assert.equal((await search(chart, 'nvidia corporation'))[0], 'NVDA');
    assert.match(byLabel('Symbol results', chart).textContent!, /NVIDIA Corporation/);
    await enter(chart);
    assert.equal(shown(chart), 'NVDA chart');
    assert.deepEqual(saved().lists.find(item => item.id === 'favorites')!.symbols, ['AAPL']);

    await click(byLabel('Add asset', byLabel('Watchlist')));
    const input = byLabel('Tickers') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'nvidia corporation');
    await dispatch(input, new window.Event('input', { bubbles: true }));
    const suggestion = byLabel('Ticker suggestions').querySelector('button')!;
    assert.match(suggestion.textContent!, /NVDANVIDIA Corporation/);
    await key(input, 'ArrowDown');
    assert.equal(input.getAttribute('aria-activedescendant'), suggestion.id);
    assert.equal(document.activeElement, input);
    await key(input, 'Enter');
    assert.equal(input.value, 'NVDA, ');
    await click([...input.form!.querySelectorAll('button')].find(item => item.textContent === 'Add')!);
    await settle(service);
    assert.deepEqual(saved().lists.find(item => item.id === 'favorites')!.symbols, ['AAPL', 'NVDA']);
    assert.equal(shown(chart), 'NVDA chart');

    await add('BF.B, BTCUSD');
    assert.deepEqual(saved().lists.find(item => item.id === 'favorites')!.symbols, ['AAPL', 'NVDA', 'BF-B', 'BTCUSD']);
    assert.equal(shown(chart), 'BF-B chart');
  });

  it('adds BTCUSD and BRK.A with the + of the watchlist, and the linked chart opens each under the same spelling', async () => {
    seed();
    const chart = await open();
    assert.equal(shown(chart), 'AAPL chart');
    const list = byLabel('Watchlist');
    const rows = () => [...list.querySelectorAll<HTMLButtonElement>('tbody th button')];
    const row = (label: string) => rows().find(item => item.textContent === label)!;
    await add('BTCUSD');
    assert.equal(saved().symbol, 'BTCUSD');
    assert.equal(shown(chart), 'BTCUSD chart');
    assert.ok(legend(chart).includes('BTCUSD'), 'the legend shows BTCUSD');
    assert.ok(asked('BTC/USD') && !asked('BTCUSD'), 'Alpaca hears BTC/USD');
    await add('BRK.A');
    assert.equal(saved().symbol, 'BRK.A');
    assert.equal(shown(chart), 'BRK.A chart');
    assert.ok(asked('BRK.A'));
    assert.deepEqual(saved().lists.find(item => item.id === 'favorites')!.symbols, ['AAPL', 'BTCUSD', 'BRK.A']);
    assert.deepEqual(rows().map(item => item.textContent), ['AAPL', 'BTCUSD', 'BRK.A']);
    assert.equal(row('BRK.A').getAttribute('aria-pressed'), 'true', 'the linked row is selected');
    await click(row('BTCUSD'));
    await settle(service);
    assert.equal(shown(chart), 'BTCUSD chart');
    await click(row('AAPL'));
    await settle(service);
    assert.equal(shown(chart), 'AAPL chart');
    assert.equal(saved().symbol, 'AAPL');
  });

  it('ranks the exact ticker or alias first, before the limit of 30 results, and Enter opens it', async () => {
    seed();
    const chart = await open();
    assert.ok(historySearch.filter(item => [item.ticker, item.alias].some(text => text?.includes('V'))).length > 30, 'more than 30 matches for V');
    const forV = await search(chart, 'v');
    assert.equal(forV.length, 30);
    assert.equal(forV[0], 'V', 'Visa first');
    const input = byLabel('Symbol', chart);
    const options = byLabel('Symbol results', chart).querySelectorAll('[role="option"]');
    assert.equal(options[0].getAttribute('aria-selected'), 'true');
    await key(input, 'ArrowDown');
    assert.equal(input.getAttribute('aria-activedescendant'), options[1].id);
    assert.equal(document.activeElement, input, 'typing continues in the same field while navigating');
    await key(input, 'ArrowUp');
    assert.equal(options[0].getAttribute('aria-selected'), 'true');
    await enter(chart);
    assert.equal(saved().symbol, 'V');
    assert.equal(shown(chart), 'V chart');
    // Berkshire's two classes, each its own series.
    assert.equal((await search(chart, 'BRK.A'))[0], 'BRK.A');
    await enter(chart);
    assert.equal(saved().symbol, 'BRK.A');
    assert.equal(shown(chart), 'BRK.A chart');
    assert.equal((await search(chart, 'BRK.B'))[0], 'BRK.B');
    await enter(chart);
    assert.equal(saved().symbol, 'BRK.B');
    assert.equal(shown(chart), 'BRK.B chart');
    assert.ok(asked('BRK.B'));
    // The funds added to the catalog; the other spreadsheet tickers keep the Eagle's spelling, found by Alpaca's too.
    for (const text of ['USO', 'UNG']) assert.equal((await search(chart, text))[0], text);
    for (const text of ['BF-B', 'BF.B']) assert.equal((await search(chart, text))[0], 'BF-B', text);
    await enter(chart);
    assert.equal(saved().symbol, 'BF-B');
    assert.equal(shown(chart), 'BF-B chart');
    assert.ok(asked('BF.B'));
    // The crypto pairs under their tickers without a slash.
    for (const text of ['BTCUSD', 'LINKUSD']) assert.deepEqual((await search(chart, text)).slice(0, 1), [text], text);
    await enter(chart);
    assert.equal(saved().symbol, 'LINKUSD');
    assert.equal(shown(chart), 'LINKUSD chart');
    assert.ok(asked('LINK/USD') && !asked('LINKUSD'));
    assert.equal(allByLabel('Symbol results', chart).length, 0, 'the search closes');
  });
});
