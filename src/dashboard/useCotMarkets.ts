import { eagleFetch } from '../eagleFetch.ts';
import { useEffect, useMemo, useState } from 'react';
import { historyPilot } from '../chart/historyPilot.ts';
import { validCotMarkets } from './cotPositioning.ts';
import type { CotMarket } from './cotPositioning.ts';
import { worse } from '../monitor/catalog.ts';
import type { Health } from '../monitor/catalog.ts';
import { useDelivery } from '../monitor/delivery.ts';
import { sessionEnded } from './usePanelFeed.ts';

const EMPTY: CotMarket[] = [];
const code = /^[A-Z0-9]{6}$/;
// The last valid copy is returned on a refresh error. Older servers have no status header.
const staleReports = new WeakSet<object>();
const MAX_REPORT_AGE = 21 * 86_400_000;
const cache = new Map<string, { until: number; pending: Promise<unknown> }>();

function cotRequest(market: string) {
  const cached = cache.get(market);
  if (cached && Date.now() < cached.until) return cached.pending;
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  const pending = eagleFetch('/api/cot' + (market ? '?' + new URLSearchParams({ market }) : ''), { signal: AbortSignal.timeout(25_000) })
    .then(async response => {
      if (!response.ok) throw new Error('COT report unavailable', { cause: response.status });
      const value: unknown = await response.json();
      if (value && typeof value === 'object' && response.headers?.get?.('X-Eagle-Source-Status') === 'stale') staleReports.add(value);
      return value;
    }).catch(error => {
      cache.delete(market);
      throw error;
    });
  cache.set(market, { until: Date.now() + 15 * 60_000, pending });
  return pending;
}

/** Undefined for a refused or ended session, which says nothing about the CFTC. */
function failureState(error: unknown): Health | undefined {
  if (!(error instanceof Error) || error.cause === 401 || error.cause === 403 || sessionEnded(error)) return undefined;
  return error.cause === 404 ? 'partial' : 'error';
}
function reportState({ reports }: CotMarket): Health {
  const latest = reports.at(-1);
  return !latest ? 'partial' : Date.now() - Date.parse(latest.date) > MAX_REPORT_AGE ? 'stale' : 'ok';
}

function validContracts(value: unknown): value is { contracts: { id: string; name: string }[] } {
  if (!value || typeof value !== 'object' || !('contracts' in value) || !Array.isArray(value.contracts)) return false;
  return value.contracts.every(item => item && typeof item.id === 'string' && code.test(item.id) && typeof item.name === 'string');
}

export function useCotMarkets(enabled: boolean, selectedIds: readonly string[], saved: CotMarket[] = EMPTY, visibleIds = selectedIds) {
  const [catalog, setCatalog] = useState<CotMarket[]>(EMPTY);
  const [reports, setReports] = useState<Record<string, CotMarket>>({});
  // How the catalog ('') and each report arrived. A pending one has no entry.
  const [outcomes, setOutcomes] = useState<Record<string, Health | undefined>>({});
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = historyPilot && enabled;
  useEffect(() => {
    if (!active) return;
    let current = true;
    void cotRequest('').then(data => {
      if (!validContracts(data)) throw new Error('Invalid COT contract catalog');
      if (!current) return;
      setCatalog(data.contracts.map(value => ({ ...value, reports: [] })));
      setOutcomes(old => ({ ...old, '': data.contracts.length ? 'ok' : 'partial' }));
    }).catch(error => {
      if (!current) return;
      setFailed(true);
      setOutcomes(old => ({ ...old, '': failureState(error) }));
    });
    return () => { current = false; };
  }, [active, attempt]);
  const markets = useMemo(() => {
    const contracts = [...new Map([...catalog, ...saved].map(item => [item.id, reports[item.id] ?? item])).values()];
    const gold = contracts.findIndex(item => item.id === '088691');
    if (gold > 0) contracts.unshift(...contracts.splice(gold, 1));
    return contracts;
  }, [catalog, saved, reports]);
  const wanted = [...new Set(selectedIds.map(id => markets.some(item => item.id === id) ? id : markets[0]?.id))]
    .filter((id): id is string => !!id && code.test(id)).join(',');
  useEffect(() => {
    if (!active || !wanted) return;
    let current = true;
    for (const id of wanted.split(',')) {
      void cotRequest(id).then(data => {
        const market = data as CotMarket;
        if (!validCotMarkets([market]) || market.id !== id) throw new Error('Invalid COT report');
        if (!current) return;
        setReports(old => ({ ...old, [id]: market }));
        setOutcomes(old => ({ ...old, [id]: staleReports.has(market) ? 'stale' : reportState(market) }));
      }).catch(error => {
        if (!current) return;
        setFailed(true);
        setOutcomes(old => ({ ...old, [id]: failureState(error) }));
      });
    }
    return () => { current = false; };
  }, [active, wanted, attempt]);
  // Each panel is judged by the report it asked for. The catalog alone is not a delivery.
  const states = !active ? [] : visibleIds.map(asked => {
    const shown = markets.find(item => item.id === asked) ?? markets[0];
    if (!shown) return outcomes[''];
    const state = outcomes[shown.id] === 'error' && shown.reports.length ? 'stale' : outcomes[shown.id];
    // Another contract stands in for the one asked for: not a full delivery, and not final before the catalog.
    if (asked && shown.id !== asked) return state && outcomes[''] && worse(state, 'partial');
    return state && outcomes[''] === 'error' ? worse(state, 'partial') : state;
  }).filter(state => state !== undefined);
  useDelivery('cot', 'cot-positioning', states.length ? states.reduce(worse) : undefined, outcomes);
  const loading = active && !failed && (!catalog.length || wanted.split(',').some(id => id && !reports[id]));
  return { markets, loading, retry: failed ? () => { setFailed(false); setOutcomes({}); setAttempt(value => value + 1); } : undefined };
}
