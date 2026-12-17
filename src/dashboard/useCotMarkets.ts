import { researchCache } from './researchCache.ts';
import { useEffect, useMemo, useState } from 'react';
import { historyPilot } from '../chart/historyPilot.ts';
import { validCotMarkets } from './cotPositioning.ts';
import type { CotMarket } from './cotPositioning.ts';

const EMPTY: CotMarket[] = [];
const code = /^[A-Z0-9]{6}$/;
function cotRequest(market: string, retry: boolean) {
  return researchCache.load('/api/cot' + (market ? '?' + new URLSearchParams({ market }) : ''), 900_000, retry);
}

function validContracts(value: unknown): value is { contracts: { id: string; name: string }[] } {
  if (!value || typeof value !== 'object' || !('contracts' in value) || !Array.isArray(value.contracts)) return false;
  return value.contracts.every(item => item && typeof item.id === 'string' && code.test(item.id) && typeof item.name === 'string');
}

export function useCotMarkets(enabled: boolean, selectedIds: readonly string[], saved: CotMarket[] = EMPTY) {
  const [catalog, setCatalog] = useState<CotMarket[]>(EMPTY);
  const [reports, setReports] = useState<Record<string, CotMarket>>({});
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = historyPilot && enabled;
  useEffect(() => {
    if (!active) return;
    let current = true;
    void cotRequest('', attempt > 0).then(data => {
      if (!validContracts(data)) throw new Error('Invalid COT contract catalog');
      if (current) setCatalog(data.contracts.map(value => ({ ...value, reports: [] })));
    }).catch(() => { if (current) setFailed(true); });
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
      void cotRequest(id, attempt > 0).then(data => {
        const market = data as CotMarket;
        if (!validCotMarkets([market]) || market.id !== id) throw new Error('Invalid COT report');
        if (current) setReports(old => ({ ...old, [id]: market }));
      }).catch(() => { if (current) setFailed(true); });
    }
    return () => { current = false; };
  }, [active, wanted, attempt]);
  const loading = active && !failed && (!catalog.length || wanted.split(',').some(id => id && !reports[id]));
  return { markets, loading, retry: failed ? () => { setFailed(false); setAttempt(value => value + 1); } : undefined };
}
