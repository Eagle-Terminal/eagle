import type { ReactNode } from 'react';
import { historyPilot } from '../chart/historyPilot.ts';
import { validDexBuckets } from './dexFlow.ts';
import type { DexBucket } from './dexFlow.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { feedState, useDelivery } from '../monitor/delivery.ts';
import { validWhaleBuckets } from './whaleFlow.ts';
import type { WhaleBucket } from './whaleFlow.ts';

type DexTrades = {
  pool: string;
  network: string;
  count: number;
  start?: string;
  end?: string;
  flow: DexBucket[];
  large: Record<string, WhaleBucket[]>;
};

function validTrades(value: unknown): value is DexTrades {
  const feed = value as DexTrades;
  return !!feed && typeof feed.pool === 'string' && typeof feed.network === 'string' &&
    Number.isInteger(feed.count) && feed.count >= 0 && validDexBuckets(feed.flow) &&
    !!feed.large && Object.values(feed.large).every(validWhaleBuckets) &&
    [feed.start, feed.end].every(date => date === undefined || typeof date === 'string' && Number.isFinite(Date.parse(date)));
}

const utc = new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' });

export function DexTradeFeed({ token, saved, monitorPanel, children }: {
  token: string;
  saved?: boolean;
  monitorPanel?: 'dex-volume' | 'on-chain-cvd' | 'whale-volume';
  children: (data: DexTrades | undefined) => ReactNode;
}) {
  const feed = usePanelFeed(historyPilot && !saved ? '/api/dex-trades?' + new URLSearchParams({ token }) : undefined,
    validTrades, 180_000);
  const data = feed.data;
  useDelivery('dex', monitorPanel ?? '', !monitorPanel || feed.denied ? undefined :
    feedState(feed.status, !!data && data.count > 0 && data.flow.length > 0), data);
  if (!data && feed.status === 'loading') return <p className="news-empty" role="status">Loading pool trades…</p>;
  if (!data && feed.status === 'failed') return <p className="news-empty" role="status">
    Pool trade feed unavailable. <button type="button" onClick={feed.retry}>Retry</button>
  </p>;
  return <>
    {data && <small className="panel-price-source" title="GeckoTerminal · Recent swaps from one pool">
      {data.pool} · {data.network} · {data.count} swaps
      {data.start && data.end ? ` · ${utc.format(new Date(data.start))}–${utc.format(new Date(data.end))} UTC` : ''}
      {(feed.status === 'stale' || feed.status === 'failed') && ' · Last received'}
    </small>}
    {children(data)}
  </>;
}
