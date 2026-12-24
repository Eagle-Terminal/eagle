import { delivered } from './monitor/delivery.ts';
import { eagleFetch } from './eagleFetch.ts';
import { useEffect, useState } from 'react';
import { assetNamesSnapshot } from './assetNamesSnapshot.ts';

const cryptoNames: Record<string, string> = {
  AAVEUSD: 'Aave', ADAUSD: 'Cardano', AVAXUSD: 'Avalanche', BCHUSD: 'Bitcoin Cash', BTCUSD: 'Bitcoin',
  DOGEUSD: 'Dogecoin', DOTUSD: 'Polkadot', ETHUSD: 'Ethereum', GRTUSD: 'The Graph', LINKUSD: 'Chainlink',
  LTCUSD: 'Litecoin', SOLUSD: 'Solana', UNIUSD: 'Uniswap', XRPUSD: 'XRP', XTZUSD: 'Tezos',
};

const fallbackNames = { ...assetNamesSnapshot, ...cryptoNames };
let names = fallbackNames;
let hasCatalog = false;
let request: Promise<Record<string, string>> | undefined;

function fetchNames() {
  request ??= eagleFetch('/api/asset-names').then(async response => {
    hasCatalog = false;
    if (!response.ok) return names;
    const data: unknown = await response.json();
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      hasCatalog = response.headers?.get?.('X-Eagle-Source-Status') !== 'stale' && Object.values(data).some(value => typeof value === 'string' && value.trim());
      names = { ...fallbackNames, ...Object.fromEntries(Object.entries(data).filter(([, value]) => typeof value === 'string' && value.trim())) };
    }
    return names;
  }).catch(() => { hasCatalog = false; return names; }).finally(() => { request = undefined; });
  return request;
}

export function useAssetNames(enabled: boolean) {
  const [assetNames, setAssetNames] = useState(names);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetchNames().then(result => { if (active) {
      setAssetNames(result);
      delivered('assets', 'search', hasCatalog ? 'ok' : 'stale');
    } });
    return () => { active = false; };
  }, [enabled]);
  return assetNames;
}
