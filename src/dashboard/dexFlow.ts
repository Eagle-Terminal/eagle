/**
 * DEX Buy/Sell Volume: quanto dinheiro entrou comprando e quanto saiu vendendo o token
 * nas corretoras na própria rede, hora a hora. As barras sobem no que foi comprado e
 * descem no que foi vendido; o que sobra de um lado é o líquido do período.
 */
export type DexBucket = {
  at: string;
  buy: number;
  sell: number;
  /** O preço no fim do balde, quando o indexador manda; é o que o CVD põe atrás da linha. */
  price?: number;
};

export type DexWindow = { id: string; name: string; hours: number; bucket: number };

/** As janelas e o tamanho do balde de cada uma, em horas. */
export const DEX_WINDOWS: DexWindow[] = [
  { id: '24H', name: '24H', hours: 24, bucket: 1 },
  { id: '7D', name: '7D', hours: 168, bucket: 4 },
  { id: '30D', name: '30D', hours: 720, bucket: 24 },
];

export const DEX_TOKENS = [
  { symbol: 'WETH', name: 'Ethereum', daily: 1_240_000_000, price: 3_180 },
  { symbol: 'WBTC', name: 'Bitcoin', daily: 320_000_000, price: 96_400 },
  { symbol: 'SOL', name: 'Solana', daily: 540_000_000, price: 184 },
  { symbol: 'LINK', name: 'Chainlink', daily: 96_000_000, price: 21.4 },
  { symbol: 'UNI', name: 'Uniswap', daily: 78_000_000, price: 11.8 },
  { symbol: 'AAVE', name: 'Aave', daily: 54_000_000, price: 243 },
  { symbol: 'ARB', name: 'Arbitrum', daily: 61_000_000, price: 0.78 },
  { symbol: 'PEPE', name: 'Pepe', daily: 143_000_000, price: 0.0000123 },
];

export type DexFlowSettings = { token: string; window: string };
export const defaultDexFlow: DexFlowSettings = { token: 'WETH', window: '7D' };

export function validDexFlow(value: unknown): value is DexFlowSettings {
  const settings = value as DexFlowSettings;
  return !!value && typeof value === 'object'
    && typeof settings.token === 'string' && /^[A-Z0-9.\-]{1,12}$/.test(settings.token)
    && DEX_WINDOWS.some(window => window.id === settings.window);
}

export const MAX_DEX_BUCKETS = 2000;

export function validDexBuckets(value: unknown): value is DexBucket[] {
  return Array.isArray(value) && value.length <= MAX_DEX_BUCKETS
    && value.every(item => !!item && typeof item === 'object'
      && typeof item.at === 'string' && !Number.isNaN(Date.parse(item.at))
      && typeof item.buy === 'number' && Number.isFinite(item.buy) && item.buy >= 0
      && typeof item.sell === 'number' && Number.isFinite(item.sell) && item.sell >= 0
      && (item.price === undefined || typeof item.price === 'number' && Number.isFinite(item.price) && item.price > 0));
}

export const dexWindowOf = (id: string) => DEX_WINDOWS.find(window => window.id === id) ?? DEX_WINDOWS[0];

/** A selected window can exceed the history provided by a recent swaps feed. */
export function dexPeriodLabel(buckets: DexBucket[] | undefined, range: DexWindow, now: Date) {
  const firstHour = Math.floor(now.getTime() / 3600_000) - range.hours + 1;
  return buckets?.some(item => Date.parse(item.at) <= firstHour * 3600_000) ? range.name : 'sample';
}

/**
 * A janela escolhida, já juntada no balde dela: 24H hora a hora, 7D de quatro em quatro,
 * 30D dia a dia. Os baldes andam a partir do último dado, não da meia-noite, para a barra
 * da ponta ser sempre a hora que acabou de passar.
 */
export function dexWindowBuckets(buckets: DexBucket[], window: string, now?: Date): DexBucket[] {
  const range = dexWindowOf(window);
  return dexBucketsBy(buckets, range.bucket, range.hours, now);
}

/**
 * O mesmo agrupamento, mas dizendo o tamanho do balde e o tanto de horas na mão. Com
 * span 0 vem a série inteira no tamanho pedido, que é o que o volume relativo usa para
 * saber como costuma ser cada hora do dia.
 */
export function dexBucketsBy(buckets: DexBucket[], bucket: number, span: number, now?: Date): DexBucket[] {
  const range = { hours: span, bucket };
  const sorted = [...buckets].sort((first, second) => Date.parse(first.at) - Date.parse(second.at));
  const last = sorted.length ? Date.parse(sorted[sorted.length - 1].at) : 0;
  const end = now ? Math.max(last, now.getTime()) : last;
  if (!sorted.length) return [];
  const from = range.hours ? end - range.hours * 3600_000 : -Infinity;
  const size = range.bucket * 3600_000;
  const groups = new Map<number, DexBucket>();
  /* O balde começa no primeiro negócio e fecha no preço do último, como uma vela. */
  const closes = new Map<number, number>();
  for (const item of sorted) {
    const time = Date.parse(item.at);
    if (time <= from) continue;
    const slot = Math.floor((end - time) / size);
    const found = groups.get(slot);
    if (found) {
      found.buy += item.buy;
      found.sell += item.sell;
      if (time < Date.parse(found.at)) found.at = item.at;
      if (time >= (closes.get(slot) ?? 0)) {
        closes.set(slot, time);
        if (item.price !== undefined) found.price = item.price;
      }
    } else {
      groups.set(slot, { at: item.at, buy: item.buy, sell: item.sell, price: item.price });
      closes.set(slot, time);
    }
  }
  return [...groups.values()].sort((first, second) => Date.parse(first.at) - Date.parse(second.at));
}

export type DexTotals = {
  buy: number;
  sell: number;
  net: number;
  /** Quanto do volume foi compra, de 0 a 100. */
  share: number;
  /** O balde de maior líquido, para um lado ou para o outro. */
  heaviest?: DexBucket;
};

export function dexTotals(buckets: DexBucket[]): DexTotals {
  const buy = buckets.reduce((sum, item) => sum + item.buy, 0);
  const sell = buckets.reduce((sum, item) => sum + item.sell, 0);
  const heaviest = buckets.reduce<DexBucket | undefined>((found, item) =>
    !found || Math.abs(item.buy - item.sell) > Math.abs(found.buy - found.sell) ? item : found, undefined);
  return { buy, sell, net: buy - sell, share: buy + sell ? buy / (buy + sell) * 100 : 50, heaviest };
}
