import { useLayoutEffect, useRef, useState } from 'react';
import { ActionMenu, contextMenuHandlers } from './ActionMenu.tsx';
import type { MenuAnchor } from './ActionMenu.tsx';
import { tickerSpeeds } from './appearance.ts';
import type { TickerSettings } from './appearance.ts';
import { UNIVERSE_WATCHLIST_ID, watchFolderPath, watchSymbolsFor } from './dashboard/marketData.ts';
import { PREVIEW_MARKET, withPreviewData } from './dashboard/marketPreview.ts';
import { MARKETS_DASHBOARD_ID } from './workspace.ts';
import type { LocatedDashboard } from './workspace.ts';

const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const change = new Intl.NumberFormat('en-US', { style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function MarketTicker({ dashboard, dashboards, onChange }: {
  dashboard: LocatedDashboard; dashboards: LocatedDashboard[]; onChange: (changes: Partial<TickerSettings>) => void;
}) {
  const settings = dashboard.ticker;
  const [menu, setMenu] = useState<MenuAnchor<HTMLDivElement>>();
  const bar = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLUListElement>(null);
  const [measurement, setMeasurement] = useState({ repeats: 1, duration: 0 });
  const sources = dashboards.flatMap(item => {
    const data = item.marketData ? withPreviewData(item.marketData) : item.id === MARKETS_DASHBOARD_ID ? PREVIEW_MARKET : undefined;
    return data ? data.lists.map(list => ({
      dashboardId: item.id, listId: list.id, data,
      name: [item.name, ...watchFolderPath(data.folders, list.folderId).map(folder => folder.name), list.name].join(' · '),
    })) : [];
  });
  const source = settings?.source;
  const selected = sources.find(item => item.dashboardId === source?.dashboardId && item.listId === source.listId);
  const fallback = sources.find(item => item.dashboardId === dashboard.id && item.listId === UNIVERSE_WATCHLIST_ID)
    ?? sources.find(item => item.dashboardId === MARKETS_DASHBOARD_ID && item.listId === UNIVERSE_WATCHLIST_ID) ?? sources[0];
  const active = selected ?? fallback;
  const symbols = active ? watchSymbolsFor(active.data, { kind: 'list', id: active.listId }) : [];
  const speed = settings?.speed ?? 'slow';

  useLayoutEffect(() => {
    const viewport = bar.current;
    const items = strip.current;
    if (!viewport || !items) return;
    function measure() {
      const width = items!.offsetWidth;
      if (!width) return;
      const repeats = Math.max(1, Math.ceil(viewport!.clientWidth / width));
      const duration = width * repeats / tickerSpeeds[speed];
      setMeasurement(previous => previous.repeats === repeats && previous.duration === duration ? previous : { repeats, duration });
    }
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
    observer?.observe(viewport);
    observer?.observe(items);
    return () => observer?.disconnect();
  }, [speed, symbols.length]);

  function renderQuotes(duplicate = false, first = false) {
    return <ul ref={first ? strip : undefined} aria-hidden={duplicate || undefined}>
      {symbols.map(symbol => {
        const quote = active?.data.watchMetrics?.[symbol];
        const move = quote?.PCT_D;
        return <li key={symbol}><strong>{symbol}</strong><span>{quote?.PRICE === undefined ? '—' : price.format(quote.PRICE)}</span>
          {move !== undefined && <span data-trend={move > 0 ? 'up' : move < 0 ? 'down' : undefined}>{change.format(move / 100)}</span>}
        </li>;
      })}
    </ul>;
  }

  return <div ref={bar} className="market-ticker" role="region" aria-label="Market ticker" tabIndex={0}
    aria-haspopup="dialog" aria-expanded={Boolean(menu)} data-paused={settings?.paused || Boolean(menu) || undefined}
    {...contextMenuHandlers<HTMLDivElement>(setMenu)}>
    {symbols.length ? <div className="market-ticker-track" style={{ animationDuration: measurement.duration ? measurement.duration + 's' : undefined }}>
      {[false, true].map(duplicate => <div key={String(duplicate)} className="market-ticker-sequence" aria-hidden={duplicate || undefined}>
        {Array.from({ length: measurement.repeats }, (_, index) =>
          <div className="market-ticker-copy" key={index}>{renderQuotes(duplicate || index > 0, !duplicate && index === 0)}</div>)}
      </div>)}
    </div> : <span className="market-ticker-empty">No assets in the selected watchlist.</span>}
    {menu && <ActionMenu {...menu} dialog label="Ticker settings" onClose={() => setMenu(undefined)}>
      <div className="ticker-settings">
        <label>Watchlist<select aria-label="Ticker watchlist" value={active ? String(sources.indexOf(active)) : ''}
          onChange={event => {
            const item = sources[Number(event.target.value)];
            if (item) onChange({ source: { dashboardId: item.dashboardId, listId: item.listId } });
          }}>
          {!sources.length && <option value="">No watchlists</option>}
          {sources.map((item, index) => <option key={item.dashboardId + ':' + item.listId} value={index}>{item.name}</option>)}
        </select></label>
        <label>Speed<select aria-label="Ticker speed" value={speed}
          onChange={event => onChange({ speed: event.target.value as keyof typeof tickerSpeeds })}>
          <option value="slow">Slow</option><option value="normal">Normal</option><option value="fast">Fast</option>
        </select></label>
        <label className="settings-check"><input type="checkbox" checked={Boolean(settings?.paused)}
          onChange={event => onChange({ paused: event.target.checked })} />Pause ticker</label>
      </div>
    </ActionMenu>}
  </div>;
}
