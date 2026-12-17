/**
 * Whale Buy/Sell Volume: o mesmo comprado e vendido da caixa de volume, mas só o
 * dinheiro grande. O indexador separa o giro por tamanho de negócio, então a pessoa
 * escolhe o corte — cem mil, meio milhão, um milhão — e vê o que a baleia fez, com o
 * giro de todo mundo desenhado atrás para dar a proporção.
 */
import { dexBucketsBy, dexWindowOf } from './dexFlow.ts';
import type { DexBucket } from './dexFlow.ts';

/** Um balde da baleia: o giro grande e quantos negócios grandes foram. */
export type WhaleBucket = DexBucket & { trades: number };

export const WHALE_TIERS = [
  { id: '100K', name: '$100K+', over: 100_000, share: 0.38, size: 280_000 },
  { id: '500K', name: '$500K+', over: 500_000, share: 0.19, size: 860_000 },
  { id: '1M', name: '$1M+', over: 1_000_000, share: 0.11, size: 1_900_000 },
];

export const whaleTierOf = (id: string) => WHALE_TIERS.find(tier => tier.id === id) ?? WHALE_TIERS[0];

export type WhaleSettings = { token: string; window: string; tier: string };
export const defaultWhale: WhaleSettings = { token: 'WETH', window: '7D', tier: '100K' };

export function validWhale(value: unknown): value is WhaleSettings {
  if (!value || typeof value !== 'object') return false;
  const { token, window, tier } = value as WhaleSettings;
  return typeof token === 'string' && /^[A-Z0-9]{2,10}$/.test(token)
    && WHALE_TIERS.some(item => item.id === tier)
    && typeof window === 'string';
}

export function validWhaleBuckets(value: unknown): value is WhaleBucket[] {
  return Array.isArray(value) && value.length <= 4000 && value.every(item =>
    !!item && typeof item === 'object'
    && typeof item.at === 'string' && !Number.isNaN(Date.parse(item.at))
    && typeof item.buy === 'number' && Number.isFinite(item.buy) && item.buy >= 0
    && typeof item.sell === 'number' && Number.isFinite(item.sell) && item.sell >= 0
    && typeof item.trades === 'number' && Number.isInteger(item.trades) && item.trades >= 0);
}

/** Agrupa na janela somando também os negócios, que o agrupador comum não conhece. */
export function whaleWindowBuckets(buckets: WhaleBucket[], window: string, now?: Date): WhaleBucket[] {
  const range = dexWindowOf(window);
  const grouped = dexBucketsBy(buckets, range.bucket, range.hours, now);
  // Apply the very same window boundaries to counts. A sparse first bar
  // doesn't necessarily begin at the left edge of its four-hour slot.
  const counts = dexBucketsBy(buckets.map(({ at, trades }) => ({ at, buy: trades, sell: 0 })), range.bucket, range.hours, now);
  return grouped.map((item, index) => ({ ...item, trades: counts[index].buy }));
}

/** Match by hour, not position. A real swap hour with no qualifying trade
 * contributes zero to that tier. Never synthesize hours without swaps. */
export function alignWhales(flow: WhaleBucket[], all: DexBucket[]) {
  const actual = new Set(flow.map(item => Date.parse(item.at)));
  return [...flow, ...all.filter(item => !actual.has(Date.parse(item.at)))
    .map(({ at }) => ({ at, buy: 0, sell: 0, trades: 0 }))];
}

export type WhaleTotals = {
  buy: number;
  sell: number;
  net: number;
  trades: number;
  /** O tamanho médio do negócio grande na janela. */
  print: number;
  /** Quanto do giro de todo mundo foi dinheiro grande, em %. */
  share: number;
  heaviest?: WhaleBucket;
};

export function whaleTotals(whale: WhaleBucket[], all: DexBucket[] = []): WhaleTotals {
  const buy = whale.reduce((total, item) => total + item.buy, 0);
  const sell = whale.reduce((total, item) => total + item.sell, 0);
  const trades = whale.reduce((total, item) => total + item.trades, 0);
  const everyone = all.reduce((total, item) => total + item.buy + item.sell, 0);
  const heaviest = whale.reduce<WhaleBucket | undefined>((found, item) =>
    !found || Math.abs(item.buy - item.sell) > Math.abs(found.buy - found.sell) ? item : found, undefined);
  return {
    buy, sell, net: buy - sell, trades,
    print: trades ? (buy + sell) / trades : 0,
    share: everyone ? (buy + sell) / everyone * 100 : 0,
    heaviest,
  };
}
