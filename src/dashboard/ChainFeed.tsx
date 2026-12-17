import { historyPilot } from '../chart/historyPilot.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { validDepthBook, defaultDepth } from './liquidityDepth.ts';
import type { DepthBook, DepthSettings } from './liquidityDepth.ts';
import { defaultTransfers, validTransferBuckets } from './largeTransfers.ts';
import type { TransferBucket, TransferSettings } from './largeTransfers.ts';
import { LargeTransfers } from './LargeTransfers.tsx';
import { LiquidityDepth } from './LiquidityDepth.tsx';

type ChainData = { token: string; kind: string; network: string; source: string; tier?: string; start?: string; end?: string;
  pool?: string; book?: DepthBook; transfers?: TransferBucket[] };
function valid(value: unknown): value is ChainData {
  const data = value as ChainData;
  return !!data && typeof data.network === 'string' && typeof data.source === 'string' &&
    (data.kind === 'depth' ? validDepthBook(data.book) && data.book.token === data.token
      : data.kind === 'transfers' && validTransferBuckets(data.transfers));
}
export function ChainFeed(props: { kind: 'depth'; settings?: DepthSettings; saved?: DepthBook } |
  { kind: 'transfers'; settings?: TransferSettings; saved?: TransferBucket[] }) {
  const token = props.settings?.token ?? defaultDepth.token;
  const tier = props.kind === 'transfers' ? props.settings?.tier ?? defaultTransfers.tier : undefined;
  const feed = usePanelFeed(historyPilot && !props.saved ? '/api/chain?' +
    new URLSearchParams({ token, kind: props.kind, ...(tier ? { tier } : {}) }) : undefined, valid, 60_000);
  const data = feed.data?.token === token && feed.data.kind === props.kind && feed.data.tier === tier ? feed.data : undefined;
  return <>
    {data && <small className="panel-price-source">{[data.source, data.network, data.pool, data.start, data.end,
      feed.status !== 'ready' && 'Last received'].filter(Boolean).join(' · ')}</small>}
    {feed.status === 'failed' && !data && <small role="status">Feed unavailable. <button onClick={feed.retry}>Retry</button></small>}
    {props.kind === 'depth' ? <LiquidityDepth settings={props.settings} book={props.saved ?? data?.book} />
      : <LargeTransfers settings={props.settings} transfers={props.saved ?? data?.transfers} />}
  </>;
}
