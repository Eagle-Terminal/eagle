/**
 * Large Transaction Volume: as transferências grandes da rede, que não são só as trocas
 * em corretora de rede. O que importa nelas é o destino — moeda indo para corretora é
 * oferta chegando perto do botão de vender; moeda saindo de corretora é alguém tirando
 * do mercado; e o resto é dinheiro andando de carteira em carteira, que não diz nada
 * sozinho mas conta o tamanho da movimentação.
 */
import { dexWindowOf } from './dexFlow.ts';
import { WHALE_TIERS } from './whaleFlow.ts';

export type TransferBucket = {
  at: string;
  /** Entrando em corretora: oferta se aproximando do mercado. */
  toExchange: number;
  /** Saindo de corretora: tirando do mercado. */
  fromExchange: number;
  /** De carteira para carteira. */
  between: number;
  count: number;
};

export type TransferSettings = { token: string; window: string; tier: string };
export const defaultTransfers: TransferSettings = { token: 'WETH', window: '7D', tier: '100K' };

export function validTransfers(value: unknown): value is TransferSettings {
  if (!value || typeof value !== 'object') return false;
  const { token, window, tier } = value as TransferSettings;
  return typeof token === 'string' && /^[A-Z0-9]{2,10}$/.test(token)
    && WHALE_TIERS.some(item => item.id === tier)
    && typeof window === 'string';
}

const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function validTransferBuckets(value: unknown): value is TransferBucket[] {
  return Array.isArray(value) && value.length <= 4000 && value.every(item =>
    !!item && typeof item === 'object'
    && typeof item.at === 'string' && !Number.isNaN(Date.parse(item.at))
    && positive(item.toExchange) && positive(item.fromExchange) && positive(item.between)
    && typeof item.count === 'number' && Number.isInteger(item.count) && item.count >= 0);
}

export const transferMoved = (bucket: TransferBucket) =>
  bucket.toExchange + bucket.fromExchange + bucket.between;

/** Agrupa na janela somando os três destinos e a contagem. */
export function transferWindowBuckets(buckets: TransferBucket[], window: string, now?: Date): TransferBucket[] {
  const range = dexWindowOf(window);
  const sorted = [...buckets].sort((first, second) => Date.parse(first.at) - Date.parse(second.at));
  if (!sorted.length) return [];
  const last = Date.parse(sorted[sorted.length - 1].at);
  const end = now ? Math.max(last, now.getTime()) : last;
  const from = end - range.hours * 3600_000;
  const size = range.bucket * 3600_000;
  const groups = new Map<number, TransferBucket>();
  for (const item of sorted) {
    const time = Date.parse(item.at);
    if (time <= from) continue;
    const slot = Math.floor((end - time) / size);
    const found = groups.get(slot);
    if (found) {
      found.toExchange += item.toExchange;
      found.fromExchange += item.fromExchange;
      found.between += item.between;
      found.count += item.count;
      if (time < Date.parse(found.at)) found.at = item.at;
    } else groups.set(slot, { ...item });
  }
  return [...groups.values()].sort((first, second) => Date.parse(first.at) - Date.parse(second.at));
}

export type TransferTotals = {
  moved: number;
  toExchange: number;
  fromExchange: number;
  between: number;
  count: number;
  /** Entrada menos saída de corretora: para cima é oferta chegando. */
  net: number;
  /** O tamanho médio da transferência grande. */
  print: number;
  /** O balde de maior entrada líquida em corretora, para qualquer lado. */
  heaviest?: TransferBucket;
};

export function transferTotals(buckets: TransferBucket[]): TransferTotals {
  const sum = (pick: (bucket: TransferBucket) => number) =>
    buckets.reduce((total, item) => total + pick(item), 0);
  const toExchange = sum(item => item.toExchange);
  const fromExchange = sum(item => item.fromExchange);
  const between = sum(item => item.between);
  const count = sum(item => item.count);
  const moved = toExchange + fromExchange + between;
  const heaviest = buckets.reduce<TransferBucket | undefined>((found, item) =>
    !found || Math.abs(item.toExchange - item.fromExchange)
      > Math.abs(found.toExchange - found.fromExchange) ? item : found, undefined);
  return {
    moved, toExchange, fromExchange, between, count,
    net: toExchange - fromExchange,
    print: count ? moved / count : 0,
    heaviest,
  };
}
