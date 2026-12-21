import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { accountLocal } from '../accountStorage.ts';
import { PreviewMarket } from '../builder/previewMarket.ts';
import { applyEffect, checkKey, emptyLink, validAlert, validFilter, type LinkData, type PanelEffect, type PanelLink, type Selection } from '../eagle/connection.ts';
import { universeTicker, type UniverseDirectory } from '../eagle/universes.ts';
import type { DashboardPanel } from '../workspace.ts';
import type { CatalogEntry } from './catalog.ts';
import { DEFAULT_LINK_COLOR, DEFAULT_MARKET, WATCH_FLAG_IDS, watchLocalDate, watchSelection, type MarketData, type WatchFlag } from './marketData.ts';
import { useWatchlistMarket } from './useWatchlistMarket.ts';
import { createPanelEventHub } from './PanelEvents.ts';

type Group = Pick<LinkData, 'filters' | 'alerts'> & { period: string; symbol?: string };
type Storage = LinkData['storage'];
type Preferences = { groups: Partial<Record<WatchFlag, Group>>; panels: Record<string, Storage> };
const initial: Group = { period: 'D', filters: {}, alerts: [] };
const emptyStorage: Storage = {};

function validKeys(value: Storage, max: number) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length <= max && Object.keys(value).every(checkKey);
}

function restore(key?: string): Preferences {
  if (key) try {
    const raw = accountLocal.getItem(key);
    if (raw) {
      const { groups, panels } = JSON.parse(raw) as Preferences;
      const result: Preferences = { groups: {}, panels: {} };
      for (const color of WATCH_FLAG_IDS) {
        const group = groups[color];
        if (group && typeof group.period === 'string' && validKeys(group.filters, 32) &&
          Object.values(group.filters).every(validFilter) && Array.isArray(group.alerts) && group.alerts.length <= 50 &&
          group.alerts.every(rule => typeof rule?.symbol === 'string' && validAlert(rule, [{ symbol: rule.symbol, period: group.period }]))) {
          result.groups[color] = { filters: group.filters, alerts: group.alerts, period: group.period };
        }
      }
      result.panels = Object.fromEntries(Object.entries(panels).filter(([, values]) =>
        validKeys(values, 64) && JSON.stringify(values).length <= 16_384));
      return result;
    }
  } catch { /* An invalid or unavailable preference store never blocks a dashboard. */ }
  return { groups: {}, panels: {} };
}

// Each mounted dashboard owns the bus and preferences. A preview has its own in-memory
// session. Never persist events, quotes, list membership or another panel's source.
function createSession(key?: string) {
  let state = restore(key);
  const listeners = new Set<() => void>();
  const group = (color: WatchFlag) => state.groups[color] ?? initial;
  const storage = (id: string) => Object.hasOwn(state.panels, id) ? state.panels[id] : emptyStorage;
  function commit(next: Preferences) {
    if (key) try { accountLocal.setItem(key, JSON.stringify(next)); }
    catch { /* Keep the live session usable when browser storage is full or disabled. */ }
    state = next;
    listeners.forEach(listener => listener());
  }
  return {
    hub: createPanelEventHub(), group, storage,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    prune(ids: Set<string>) {
      if (Object.keys(state.panels).some(id => !ids.has(id))) {
        commit({ ...state, panels: Object.fromEntries(Object.entries(state.panels).filter(([id]) => ids.has(id))) });
      }
    },
    apply(id: string, color: WatchFlag, choices: Selection[], effects: PanelEffect[]) {
      if (!effects.length || effects.length > 16) return;
      const before = group(color);
      const own = storage(id);
      let next = { ...emptyLink(choices), filters: before.filters, alerts: before.alerts, storage: own };
      let selected: Selection | undefined;
      // Revalidate the whole batch against the current group, including changes
      // received while the worker was busy. Do not commit partial operations.
      for (const effect of effects) {
        next = applyEffect(next, effect);
        if (effect.type === 'chart') selected = effect.selection;
      }
      const period = selected?.period ?? before.period;
      // In a dashboard the authoritative ticker is the native color selection.
      const symbol = key ? undefined : selected?.symbol ?? before.symbol;
      const changed = before.period !== period || before.symbol !== symbol ||
        before.filters !== next.filters || before.alerts !== next.alerts;
      if (changed || next.storage !== own) commit({
        groups: changed ? { ...state.groups, [color]: { period, symbol, filters: next.filters, alerts: next.alerts } } : state.groups,
        panels: next.storage === own ? state.panels : { ...state.panels, [id]: next.storage },
      });
      return selected;
    },
  };
}

type Connection = {
  session: ReturnType<typeof createSession>;
  id: string;
  color: WatchFlag;
  panels: LinkData['panels'];
  market?: MarketData;
  companies?: UniverseDirectory;
  symbol: string | null;
  onSymbol: (symbol: string) => void;
};
export const PanelConnectionContext = createContext<Connection | undefined>(undefined);

export function useDashboardConnections(dashboardId: string, panels: readonly DashboardPanel[],
  catalog: ReadonlyMap<string, CatalogEntry>, market: MarketData) {
  const session = useMemo(() => createSession('eagle.builder.links.v1.' + dashboardId), [dashboardId]);
  const members = useMemo(() => {
    const groups = new Map<WatchFlag, LinkData['panels']>();
    for (const panel of panels) {
      const app = catalog.get(panel.kind);
      if (!app || !(app.engine === 'jsx' || ['watchlist', 'chart', 'fundamentals', 'notes'].includes(panel.kind))) continue;
      const color = panel.color ?? DEFAULT_LINK_COLOR;
      const group = groups.get(color) ?? [];
      group.push({ name: app.name, kind: app.engine === 'jsx' ? 'panel' : panel.kind });
      groups.set(color, group);
    }
    return groups;
  }, [panels, catalog]);
  useEffect(() => {
    session.prune(new Set(panels.map(panel => panel.id)));
  }, [panels, session]);
  return {
    hub: session.hub,
    connect(id: string, color: WatchFlag, symbol: string | null, onSymbol: Connection['onSymbol']): Connection {
      const peers = members.get(color) ?? [];
      return { session, id, color, symbol, onSymbol, panels: peers, companies: market.companies,
        market: peers.some(p => p.kind === 'watchlist') ? market : undefined };
    },
  };
}

// Resolve on the host. A panel gets the resulting membership and coverage,
// never a private formula, source folder, or the underlying price history.
const selections = new WeakMap<MarketData, LinkData['watchlists']>();
function linkedWatchlists(market: MarketData) {
  const cached = selections.get(market);
  if (cached) return cached;
  const date = market.watchDate && market.watchDate < watchLocalDate() ? market.watchDate : undefined;
  const lists = market.lists.filter(list => list.name !== 'Todos').map(list => {
    const { name } = list;
    if (date) {
      const saved = list.history?.[date];
      return saved ? { name, symbols: saved } : { name, symbols: [], unavailable: 'No watchlist history for this date.' };
    }
    const active = market.screener?.kind === 'list' && market.screener.id === list.id;
    if (!list.screen && !active) return { name, symbols: list.symbols };
    const target = active ? market.screener! : { kind: 'list' as const, id: list.id };
    const { symbols, excluded, unresolved, invalid } = watchSelection(market, target);
    return { name, symbols, ...(excluded ? { excluded } : {}), ...(unresolved ? { unresolved } : {}),
      ...(invalid ? { unavailable: 'Invalid watchlist source.' } : {}) };
  });
  selections.set(market, lists);
  return lists;
}

export function usePanelConnection(choices: Selection[], initialSymbol?: string): PanelLink & { unavailable: boolean } {
  const host = useContext(PanelConnectionContext);
  const preview = useContext(PreviewMarket);
  const previewData = useWatchlistMarket(preview ?? DEFAULT_MARKET, !host && preview ? 'preview' : undefined);
  const market = host ? host.market : preview && previewData;
  const profiles = host ? host.companies : preview?.companies;
  const { id = 'preview', color = DEFAULT_LINK_COLOR } = host ?? {};
  const session = useMemo(() => host?.session ?? createSession(), [host?.session]);
  const group = useSyncExternalStore(session.subscribe, () => session.group(color));
  const storage = useSyncExternalStore(session.subscribe, () => session.storage(id));
  const ticker = host?.symbol ?? group.symbol ?? initialSymbol;
  // Discard late worker replies after changing symbols or groups, replacing a panel or closing a dashboard.
  const owner = useMemo(() => ({ active: false }), [session, id, color, ticker]);
  useLayoutEffect(() => {
    owner.active = true;
    return () => { owner.active = false; };
  }, [owner]);
  const eligible = useMemo(() => new Set(choices.map(choice => choice.symbol)), [choices]);
  const watchlists = useMemo(() => market ? linkedWatchlists(market).map(list => {
    const tickers = new Set(list.symbols.map(universeTicker));
    const symbols = [...tickers].filter(symbol => eligible.has(symbol));
    const missing = tickers.size - symbols.length;
    return { ...list, symbols, ...(missing ? { missing } : {}) };
  }) : [], [market, eligible]);
  const companies = useMemo(() => {
    if (!profiles) return;
    const rows: UniverseDirectory = {};
    for (const [symbol, profile] of Object.entries(profiles)) {
      const ticker = universeTicker(symbol);
      if (!eligible.has(ticker)) continue;
      const { sector, industry } = profile;
      if (sector || industry) rows[ticker] = { sector, industry };
    }
    return rows;
  }, [profiles, eligible]);
  // Preserve the actual linked ticker, even if it is outside the history catalog.
  const available = ticker ? choices.filter(c => c.symbol === ticker) : [];
  const select = available.find(c => c.period === group.period) ?? available.find(c => c.period === 'D') ??
    available[0] ?? { symbol: ticker ?? '', period: group.period };
  return {
    select, unavailable: !available.length,
    data: { ...emptyLink(choices), linked: !!host, panels: host?.panels ?? [], watchlists, companies,
      filters: group.filters, alerts: group.alerts.filter(alert => validAlert(alert, choices)), storage },
    apply(effects) {
      if (!owner.active) return;
      const next = session.apply(id, color, choices, effects);
      if (next && next.symbol !== select.symbol) host?.onSymbol(next.symbol);
    },
  };
}
