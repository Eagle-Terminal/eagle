// Opt-in staging diagnostics, mounted only after IAM and AccountGate.
// No workspace storage, sync, custom scripts or personal dashboard in this tree.
import { useCallback, useLayoutEffect, useState } from 'react';
import { DashboardGrid } from './dashboard/DashboardGrid.tsx';
import { DEFAULT_MARKET } from './dashboard/marketData.ts';
import { DEFAULT_CHART, DEFAULT_CHART_LIBRARY } from './chart/chartSettings.ts';
import { meter } from './eagleTimings.ts';
import { locateOnce, workspaceReducer, type Action, type Dashboard, type Workspace } from './workspace.ts';

const symbols = ['AAPL', 'NVDA', 'MSFT', 'TSLA', 'AMD', 'SPY', 'QQQ', 'CVX', 'BTCUSD'];
const frames = ['1m', '5m', '15m', '1h', '1D', '1W'] as const;
const pins = ['action:search', ...frames.map(t => 'timeframe:' + t)];
const library = { ...DEFAULT_CHART_LIBRARY, favorites: pins,
  favoriteSlots: Object.fromEntries(pins.map((key, index) => [key, index])) };
const query = new URLSearchParams(location.search);
const count = [1, 4, 8, 16, 25, 50].find(n => String(n) === query.get('testGrid')) ?? 1;
const joined = query.has('joined');
const layout = { joined, verticalScroll: false };
const noop = () => {};

// Sample after layout only during a resize. Observe a separate element so a
// stale canvas cannot hide a missed frame by failing to trigger an observer.
function observeDrag() {
  const probe = document.createElement('i');
  probe.style.cssText = 'position:fixed;top:0;left:0;height:1px;visibility:hidden';
  document.body.append(probe);
  let frames = 0, apart = 0, changes = 0, previous = '', request = 0, early = 0;
  // Observer delivery follows creation order. Keep the early reading to
  // distinguish pre-draw dimensions from the dimensions after chart layout.
  const before = new ResizeObserver(() => {
    for (const canvas of document.querySelectorAll('.chart-panel-canvas canvas[data-layer=series]')) {
      const box = canvas.closest('.chart-panel-canvas')!.getBoundingClientRect();
      const drawn = canvas.getBoundingClientRect();
      if (Math.max(Math.abs(box.right - drawn.right), Math.abs(box.bottom - drawn.bottom)) > 1) early++;
    }
  });
  let observer: ResizeObserver | undefined;
  function measure() {
    frames++;
    let signature = '';
    for (const canvas of document.querySelectorAll('.chart-panel-canvas canvas[data-layer=series]')) {
      const box = canvas.closest('.chart-panel-canvas')!.getBoundingClientRect();
      const drawn = canvas.getBoundingClientRect();
      signature += [box.width, box.height].join(',') + '|';
      if (Math.max(Math.abs(box.right - drawn.right), Math.abs(box.bottom - drawn.bottom)) > 1) apart++;
    }
    if (previous && signature !== previous) changes++;
    previous = signature;
  }
  let until = 0;
  function sample() {
    if (performance.now() > until) return;
    probe.style.width = probe.style.width === '1px' ? '2px' : '1px';
    request = requestAnimationFrame(sample);
  }
  function begin(event: PointerEvent) {
    if (!(event.target as Element).closest('.grid-panel-resize,.joined-panel-divider')) return;
    cancelAnimationFrame(request);
    frames = apart = changes = early = 0;
    previous = '';
    until = performance.now() + 30000;
    observer?.disconnect();
    observer = new ResizeObserver(measure);
    before.observe(probe);
    observer.observe(probe);
    sample();
  }
  function finish() {
    if (!until) return;
    until = 0;
    before.disconnect();
    observer?.disconnect();
    const out = document.getElementById('drag-result');
    if (out) out.textContent = ' frames ' + frames + ' steps ' + changes + ' apart ' + apart + ' early ' + early;
  }
  window.addEventListener('pointerdown', begin, true);
  window.addEventListener('pointerup', finish, true);
  window.addEventListener('pointercancel', finish, true);
  return () => {
    cancelAnimationFrame(request);
    before.disconnect();
    observer?.disconnect();
    probe.remove();
    window.removeEventListener('pointerdown', begin, true);
    window.removeEventListener('pointerup', finish, true);
    window.removeEventListener('pointercancel', finish, true);
  };
}

// Native automation can compress a drag into one frame. Exercise the same
// React handlers with a deterministic path, including changes of direction.
// Only the disposable single-chart workspace can run this diagnostic.
function sweep() {
  if (count !== 1 || joined || !query.has('sweep')) return;
  const edges = ['e', 'w', 'n', 's', 'se', 'nw', 'ne', 'sw'];
  const out = document.getElementById('sweep-result')!;
  const start = performance.now();
  let request = 0, index = 0, step = -1;
  let handle: Element | null = null;
  let x = 0, y = 0;
  function send(type: string, dx = 0, dy = 0) {
    handle?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1,
      pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      clientX: x + dx, clientY: y + dy }));
  }
  function run(now: number) {
    if (now - start > 45000 || document.hidden) {
      send('pointercancel');
      out.textContent += ' interrupted';
      return;
    }
    if (document.getElementById('chart-result')?.textContent?.includes('ready')) {
      const edge = edges[index];
      if (step === -1) {
        handle = document.querySelector('.grid-panel-resize-' + edge);
        if (!handle) { out.textContent += ' missing handle'; return; }
        const rect = handle.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
        send('pointerdown');
      } else if (step <= 90) {
        const distance = Math.sin(step * Math.PI / 45);
        send('pointermove', (edge.includes('e') ? 1 : edge.includes('w') ? -1 : 0) * 224 * distance,
          (edge.includes('s') ? 1 : edge.includes('n') ? -1 : 0) * 92 * distance);
      } else {
        send('pointerup');
        const values = document.getElementById('drag-result')?.textContent?.match(/\d+/g);
        out.textContent += ' ' + edge + '=' + (values?.join('/') ?? 'missing');
        if (++index === edges.length) return;
        step = -2;
      }
      step++;
    }
    request = requestAnimationFrame(run);
  }
  request = requestAnimationFrame(run);
  return () => cancelAnimationFrame(request);
}

function scenario(): Workspace {
  const across = count > 25 ? 6 : count > 16 ? 5 : count > 4 ? 4 : count > 1 ? 2 : 1;
  const rows = Math.ceil(count / across);
  const w = count === 1 ? 20 : Math.floor(36 / across);
  const h = count === 1 ? 24 : Math.floor(36 / rows);
  const chartCount = count > 16 ? (count === 25 ? 4 : 8) : count;
  const dashboard: Dashboard = { id: 'preview', name: 'Preview', bookmarked: true,
    chartSync: { crosshair: true }, preferences: { joined },
    marketData: { ...DEFAULT_MARKET, symbol: symbols[0], listId: 'sample', treeCollapsed: true,
      lists: [{ id: 'sample', name: 'Sample', folderId: DEFAULT_MARKET.folders[0].id, symbols }] },
    panels: Array.from({ length: count }, (_, i) => ({
      id: 'p' + i, x: (count === 1 ? 10 : i % across * w), y: count === 1 ? 5 : Math.floor(i / across) * h, w, h,
      kind: i < chartCount ? 'chart' : ['watchlist', 'position-size-calculator', 'performance-chart'][i % 3],
      ...(i < chartCount && { chartSettings: DEFAULT_CHART }),
    })) };
  if (count === 1 && query.has('list')) dashboard.panels!.push({ id: 'list', kind: 'watchlist', x: 0, y: 0, w: 8, h: 36 });
  return { version: 4, folders: [], looseDashboards: [dashboard], activeFolderId: null, activeDashboardId: dashboard.id };
}

// First frame with a close in every chart, independently of the first React
// commit. Mixed dashboards may still have non-chart requests in flight.
function observeOpening() {
  const expected = count > 16 ? (count === 25 ? 4 : 8) : count;
  const output = document.getElementById('chart-result')!;
  const started = performance.now();
  let frame = requestAnimationFrame(check);
  function check() {
    const lines = document.querySelectorAll('.chart-data-line');
    const ready = [...lines].filter(line => [...line.querySelectorAll('span')].some(s => /^C [\d.]/.test(s.textContent ?? '')));
    if (ready.length === expected) {
      output.textContent = ' ready ' + expected + ' at ' + Math.round(performance.now());
    } else if (performance.now() - started < 20000) frame = requestAnimationFrame(check);
    else output.textContent = ' timeout ' + ready.length + '/' + expected;
  }
  return () => cancelAnimationFrame(frame);
}

// Measure an actual Watchlist click separately from chart readiness. The
// selected row may be painted while a request for the new symbol is pending.
function observeChoice() {
  let frame = 0;
  function choose(event: MouseEvent) {
    const row = (event.target as Element).closest<HTMLElement>('.market-stock-row');
    const symbol = row?.dataset.symbol;
    if (!row || !symbol || row.dataset.selected) return;
    const started = performance.now();
    meter?.begin('watch', symbol);
    cancelAnimationFrame(frame);
    function check() {
      const elapsed = Math.round(performance.now() - started);
      if (row?.dataset.selected && row.isConnected) {
        const out = document.getElementById('choice-result');
        if (out) out.textContent = ' row ' + symbol + ' ' + elapsed + 'ms';
      } else if (elapsed < 2000) frame = requestAnimationFrame(check);
    }
    frame = requestAnimationFrame(check);
  }
  document.addEventListener('click', choose, true);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('click', choose, true);
  };
}

export default function PreviewGrid() {
  const [workspace, set] = useState(scenario);
  const dashboard = locateOnce(workspace.looseDashboards[0]);
  const apply = useCallback(async (action: Action) => {
    set(current => workspaceReducer(current, action));
    return true;
  }, []);
  useLayoutEffect(() => meter?.mark('layout'), []);
  useLayoutEffect(observeDrag, []);
  useLayoutEffect(observeOpening, []);
  useLayoutEffect(observeChoice, []);
  useLayoutEffect(sweep, []);
  return <>
    <header style={{ height: 'var(--header-height)', fontSize: 12 }}>Preview · in memory · {count}
      {symbols.map(symbol => <button key={symbol} onClick={() => {
        meter?.begin('asset', symbol);
        set(state => {
          const page = state.looseDashboards[0];
          return { ...state, looseDashboards: [{ ...page, marketData: { ...page.marketData!, symbol } }] };
        });
      }}>{symbol}</button>)}
      {frames.map(timeframe => <button key={timeframe} onClick={() => {
        meter?.begin('interval', dashboard.marketData!.symbol!);
        set(state => {
          const page = state.looseDashboards[0];
          return { ...state, looseDashboards: [{ ...page, panels: page.panels!.map(panel =>
            panel.chartSettings ? { ...panel, chartSettings: { ...panel.chartSettings, timeframe } } : panel) }] };
        });
      }}>{timeframe}</button>)}
      <output id="chart-result" /><output id="drag-result" /><output id="choice-result" /><output id="sweep-result" />
    </header>
    <main className="workspace">
      <DashboardGrid dashboard={dashboard} apply={apply} chartLibrary={library} layout={layout}
        catalogAnchor={null} onCatalog={noop} themeSettings={null} onOpenAppPage={noop} onToggleCatalog={noop}/>
    </main>
  </>;
}
