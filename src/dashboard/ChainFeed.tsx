import { historyPilot } from '../chart/historyPilot.ts';
import { usePanelFeed } from './usePanelFeed.ts';
import { validDepthBook, defaultDepth } from './liquidityDepth.ts';
import type { DepthBook, DepthSettings } from './liquidityDepth.ts';
import { defaultTransfers, validTransferBuckets } from './largeTransfers.ts';
import type { TransferBucket, TransferSettings } from './largeTransfers.ts';
import { LargeTransfers } from './LargeTransfers.tsx';
import { LiquidityDepth } from './LiquidityDepth.tsx';

type ChainData = { token: string; kind: string; network: string; source: string; tier?: string; start?: string; end?: string;
  pool?: string; book?: DepthBook; transfers?: TransferBucket[]; sample?: boolean };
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
  const saved = props.kind === 'depth' ? props.saved?.steps.length && props.saved.token === token : props.saved?.length;
  const feed = usePanelFeed(historyPilot && !saved ? '/api/chain?' +
    new URLSearchParams({ token, kind: props.kind, ...(tier ? { tier } : {}) }) : undefined, valid, tier ? 180_000 : 60_000);
  const data = feed.data?.token === token && feed.data.kind === props.kind && feed.data.tier === tier ? feed.data : undefined;
  if (!data && feed.status === 'loading') return <p className="news-empty" role="status">Loading {token} {props.kind}…</p>;
  if (!data && feed.status === 'failed') return <p className="news-empty" role="status">
    {token} {props.kind} feed unavailable. <button onClick={feed.retry}>Retry</button>
  </p>;
  const label = data && [feed.status !== 'ready' && 'Last received', data.source, data.network, data.pool,
    data.start, data.end].filter(Boolean).join(' · ');
  return <>
    {label && <small className="panel-price-source" title={label}>{label}</small>}
    {props.kind === 'depth' ? <LiquidityDepth settings={props.settings} book={data?.book ?? props.saved} pool={data?.pool} />
      : <LargeTransfers settings={props.settings} transfers={data?.transfers ?? props.saved} sample={data?.sample} />}
  </>;
}
